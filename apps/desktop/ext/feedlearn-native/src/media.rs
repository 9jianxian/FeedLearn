use super::{page, pdf::Session, pictures::metadata};
use feedlearn_core::{
    Library,
    media::{Figure, PDF_ORIGINAL, Plan, Store, digest},
    pictures,
};
use serde_json::{Value, json};
use std::{
    collections::{BTreeSet, HashMap},
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
    thread::JoinHandle,
};

pub fn crop(src: &str) -> Option<(&str, u32, [f32; 4])> {
    let mut parts = src.strip_prefix("pdf:")?.split(':');
    let hash = parts.next()?;
    let page = parts.next()?.parse::<u32>().ok()?.checked_sub(1)?;
    let mut rect: [f32; 4] = serde_json::from_str(parts.next()?).ok()?;
    for v in &mut rect {
        *v = v.clamp(0., 1.);
    }
    rect[2] = rect[2].min(1. - rect[0]);
    rect[3] = rect[3].min(1. - rect[1]);
    (rect[2] > 0. && rect[3] > 0.).then_some((hash, page, rect))
}
pub fn render(src: &str, bytes: &[u8]) -> Result<Vec<u8>, String> {
    let (hash, index, rect) = crop(src).ok_or("插图信息无效")?;
    if hash != digest(bytes) {
        return Err("原件版本不符，请重新关联或更新笔记".into());
    }
    page::render(bytes, index, Some(rect)).map_err(|_| "无法显示插图，请查看原页".into())
}

type Copies = HashMap<String, String>;
type FolderCopies = HashMap<usize, Copies>;
#[derive(Default)]
struct Progress {
    done: AtomicUsize,
    total: AtomicUsize,
    bytes: AtomicUsize,
    failed: AtomicUsize,
}
struct Job {
    index: Option<usize>,
    src: String,
    relative: String,
}
impl Job {
    fn label(&self) -> String {
        let location = if let Some((_, page, rect)) = crop(&self.src) {
            format!(
                "PDF · p. {} · x {:.1}% y {:.1}%",
                page + 1,
                rect[0] * 100.,
                rect[1] * 100.
            )
        } else {
            self.src.split(['?', '#']).next().unwrap_or("").to_owned()
        };
        if self.relative.is_empty() {
            location
        } else {
            format!("{} · {location}", self.relative)
        }
    }
}
struct Finished {
    temp: tempfile::TempDir,
    copies: Copies,
    folders: FolderCopies,
    failures: Vec<Value>,
}
type Batch = JoinHandle<Result<Option<Finished>, String>>;
#[derive(Default)]
pub(super) struct Import {
    pub managed: Option<feedlearn_core::media::NoteImages>,
    pub original: Option<Original>,
    pub plan: Plan,
    pub folders: FolderCopies,
    progress: Arc<Progress>,
    staged: Option<tempfile::TempDir>,
    sources: BTreeSet<String>,
    pdf: bool,
    cancel: Arc<AtomicBool>,
    worker: Option<Batch>,
}
impl Drop for Import {
    fn drop(&mut self) {
        self.cancel.store(true, Ordering::Relaxed);
    }
}

pub enum Original {
    File(Arc<Vec<u8>>),
    Linked(std::path::PathBuf),
}

// Keep batch work separate from import previews. Every document is staged
// independently, using only its existing grant and locally available bytes.
pub(super) fn start_copy(
    app: &mut super::Notebook,
    name: String,
    request: String,
) -> Result<bool, String> {
    let (id, revision, root, relative): (i64, i64, String, String) =
        serde_json::from_str(&request).map_err(|_| "无效的笔记")?;
    app.folder_copies = Import::default();
    let db = app.db.as_ref().map_err(Clone::clone)?;
    let entry = db
        .note_origin(&name)
        .map_err(|e| e.to_string())?
        .ok_or("未找到笔记")?;
    if entry.id != id
        || entry.root.as_ref() != Some(&root)
        || entry.relative.as_ref() != Some(&relative)
    {
        return Err("资料已变化，请重新选择".into());
    }
    let mut job = Import::default();
    job.manage(db, id)?;
    let note = job.managed.as_ref().ok_or("未找到笔记")?;
    if !note.matches_document(id, revision) || note.name != name {
        return Err("资料已变化，请重新选择".into());
    }
    if note.entries.is_empty() || (job.pdf && note.originals.len() == note.entries.len()) {
        return Ok(false);
    }
    let path = super::folders::approved_path(app, &name).ok_or("请检查文件夹授权或原件")?;
    if job.pdf {
        #[cfg(target_os = "android")]
        let path = std::path::PathBuf::from(format!("saf:child:{}", path.display()));
        job.original = Some(Original::Linked(path));
    }
    job.start(db, &app.pdf, false)?;
    app.folder_copies = job;
    Ok(true)
}

pub(super) fn poll_copy(app: &mut super::Notebook) -> Result<Value, String> {
    let job = &mut app.folder_copies;
    let state = job.poll()?;
    if state["running"] == true {
        return Ok(Value::Null);
    }
    let job = std::mem::take(job);
    if state["missing"] != 0 {
        return Err("有插图无法读取，请检查原件或先缓存网络图片".into());
    }
    let db = app.db.as_mut().map_err(|e| e.clone())?;
    let note = job.managed.as_ref().ok_or("请重新选择笔记")?;
    job.publish(db)?;
    db.switch_note_images(note, true, &job.plan.copies)
        .map_err(|e| e.to_string())?;
    Ok(json!(true))
}

impl Import {
    pub fn manage(&mut self, db: &Library, id: i64) -> Result<Value, String> {
        *self = Self::default();
        let note = db.note_images(id).map_err(|e| e.to_string())?;
        self.sources.extend(
            note.entries
                .iter()
                .flat_map(|(_, keys)| keys.iter().cloned()),
        );
        let hosts: BTreeSet<_> = self
            .sources
            .iter()
            .filter_map(|s| {
                feedlearn_core::feeds::feed_url(s)
                    .ok()?
                    .host_str()
                    .map(str::to_owned)
            })
            .collect();
        self.pdf = note.name.to_ascii_lowercase().ends_with(".pdf");
        let info = json!({"pdf":self.pdf,"original":!note.entries.is_empty() && note.originals.len()==note.entries.len(),"partial":!note.originals.is_empty() && note.originals.len()!=note.entries.len(),"count":self.sources.len(),"hosts":hosts,"saved":note.saved.len(),"save":db.saves_images(&note.name).map_err(|e|e.to_string())?});
        self.managed = Some(note);
        Ok(info)
    }
    pub fn preview(&mut self, db: &Library, name: &str, pdf: &Session) -> Result<Value, String> {
        *self = Self::default();
        let name_lower = name.to_ascii_lowercase();
        if name_lower.ends_with(".pdf") {
            self.pdf = true;
            for pic in &pdf.regions {
                let src = format!("pdf:{}:{}:{}", pdf.fingerprint, pic.page, json!(pic.rect));
                self.sources.insert(src.clone());
                self.plan
                    .figures
                    .entry(pic.section)
                    .or_default()
                    .push(Figure {
                        anchor: pic.anchor,
                        src,
                        alt: format!("PDF · 第 {} 页", pic.page),
                    });
            }
        } else if name_lower.ends_with(".md") || name_lower.ends_with(".markdown") {
            self.sources.extend(db.draft_images());
        } else {
            return Ok(json!({"count":0}));
        }
        self.plan.configured = true;
        let hosts: BTreeSet<_> = self
            .sources
            .iter()
            .filter_map(|s| {
                feedlearn_core::feeds::feed_url(s)
                    .ok()?
                    .host_str()
                    .map(str::to_owned)
            })
            .collect();
        Ok(
            json!({"pdf":self.pdf,"size":pdf.bytes.len(),"count":self.sources.len(),"hosts":hosts,"save":db.saves_images(name).map_err(|e|e.to_string())?}),
        )
    }
    pub fn start(&mut self, db: &Library, pdf: &Session, remote: bool) -> Result<(), String> {
        if self.pdf {
            return self.stage_pdf(db, pdf);
        }
        let folder = self
            .managed
            .as_ref()
            .and_then(|m| m.entries.first())
            .map(|(id, _)| db.picture_root(*id))
            .transpose()
            .map_err(|e| e.to_string())?
            .flatten();
        self.spawn(db, folder, remote, None)
    }

    fn stage_pdf(&mut self, db: &Library, pdf: &Session) -> Result<(), String> {
        if self.worker.is_some() {
            return Err("图片正在保存".into());
        }
        let store = db.store().map_err(|e| e.to_string())?;
        let mut expected = BTreeSet::new();
        let mut checks = Vec::new();
        let original = if let Some(note) = &self.managed {
            // Folder imports store a digest even for a text-only PDF.
            // A page match alone cannot identify a revised whole document.
            if let Some((id, _)) = note.entries.first()
                && let Some(hash) = db.fingerprint(*id).map_err(|e| e.to_string())?
            {
                expected.insert(hash);
            }
            for (id, keys) in &note.entries {
                if let Some(hash) = note.originals.get(id) {
                    expected.insert(hash.clone());
                } else if keys.is_empty() && expected.is_empty() {
                    checks.push(db.pdf_card(*id).map_err(|e| e.to_string())?);
                }
                for key in keys {
                    expected.insert(crop(key).ok_or("插图信息无效")?.0.to_owned());
                }
            }
            self.original.take().ok_or("请重新选择 PDF")?
        } else {
            expected.insert(pdf.fingerprint.clone());
            Original::File(pdf.bytes.clone())
        };
        self.staged = None;
        self.progress = Default::default();
        self.progress.total.store(1, Ordering::Relaxed);
        let progress = self.progress.clone();
        let cancel = self.cancel.clone();
        self.worker = Some(
            std::thread::Builder::new()
                .name("pdf-copy".into())
                .stack_size(8 * 1024 * 1024)
                .spawn(move || {
                    let bytes = match original {
                        Original::File(bytes) => bytes,
                        Original::Linked(path) => Arc::new(super::page::read_local(&path)?),
                    };
                    const MISMATCH: &str = "原件版本不符，请重新关联或更新笔记";
                    if !bytes.starts_with(b"%PDF-") || bytes.len() > feedlearn_pdf::MAX_BYTES {
                        return Err(MISMATCH.into());
                    }
                    let hash = digest(&bytes);
                    if expected.iter().any(|v| *v != hash) {
                        return Err(MISMATCH.into());
                    }
                    if !checks.is_empty() {
                        let source = feedlearn_pdf::Source::load(&bytes)?;
                        for (trail, body) in checks {
                            if cancel.load(Ordering::Relaxed) {
                                return Ok(None);
                            }
                            let (a, b) = feedlearn_core::pdf::page_span(&trail).ok_or(MISMATCH)?;
                            if !source.contains_span(a, b, &body) {
                                return Err(MISMATCH.into());
                            }
                        }
                    }
                    if cancel.load(Ordering::Relaxed) {
                        return Ok(None);
                    }
                    let temp = tempfile::Builder::new()
                        .prefix(".pictures-")
                        .tempdir_in(&store.0)
                        .map_err(|e| e.to_string())?;
                    if store.read(&hash).is_err() {
                        Store(temp.path().to_owned())
                            .save(&bytes)
                            .map_err(|e| e.to_string())?;
                        progress.bytes.store(bytes.len(), Ordering::Relaxed);
                    }
                    progress.done.store(1, Ordering::Relaxed);
                    Ok(Some(Finished {
                        temp,
                        copies: HashMap::from([(PDF_ORIGINAL.into(), hash)]),
                        folders: HashMap::new(),
                        failures: vec![],
                    }))
                })
                .map_err(|e| e.to_string())?,
        );
        Ok(())
    }

    pub fn start_folder(
        &mut self,
        db: &Library,
        scan: &feedlearn_core::FolderScan,
        indices: Vec<usize>,
    ) -> Result<(), String> {
        *self = Self::default();
        self.spawn(db, None, false, Some((scan.clone(), indices)))
    }
    fn spawn(
        &mut self,
        db: &Library,
        folder: Option<(std::path::PathBuf, std::path::PathBuf)>,
        remote: bool,
        scan: Option<(feedlearn_core::FolderScan, Vec<usize>)>,
    ) -> Result<(), String> {
        if self.worker.is_some() {
            return Err("图片正在保存".into());
        }
        let store = db.store().map_err(|e| e.to_string())?;
        self.staged = None;
        self.progress = Default::default();
        let progress = self.progress.clone();
        let existing = self
            .managed
            .as_ref()
            .map(|m| m.saved.clone())
            .unwrap_or_default();
        let sources = self.sources.clone();
        let cancel = self.cancel.clone();
        self.worker = Some(
            std::thread::Builder::new()
                .name("picture-copies".into())
                .spawn(move || {
                    let mut jobs = Vec::new();
                    let mut folders = HashMap::new();
                    let mut root = folder.as_ref().map(|f| f.0.clone());
                    if let Some((scan, indices)) = scan {
                        root = Some(scan.root.clone().into());
                        for index in indices {
                            if cancel.load(Ordering::Relaxed) {
                                return Ok(None);
                            }
                            if folders.insert(index, HashMap::new()).is_some() {
                                return Err("文件选择无效".into());
                            }
                            for src in scan.image_sources(index).map_err(|e| e.to_string())? {
                                jobs.push(Job {
                                    index: Some(index),
                                    src,
                                    relative: scan.items[index].relative.clone(),
                                });
                            }
                        }
                    } else {
                        jobs.extend(sources.into_iter().map(|src| Job {
                            index: None,
                            src,
                            relative: String::new(),
                        }));
                    }
                    progress.total.store(jobs.len(), Ordering::Relaxed);
                    if root.is_none()
                        && jobs.iter().any(|j| {
                            !existing.contains_key(&j.src)
                                && feedlearn_core::feeds::feed_url(&j.src).is_err()
                        })
                    {
                        root = super::folders::pick_folder()?;
                        if root.is_none() {
                            return Ok(None);
                        }
                    }
                    let temp = tempfile::Builder::new()
                        .prefix(".pictures-")
                        .tempdir_in(&store.0)
                        .map_err(|e| e.to_string())?;
                    let staged = Store(temp.path().to_owned());
                    // All workers share a fresh store. Create its asset directory
                    // once so simultaneous first writes cannot race on mkdir.
                    std::fs::create_dir(staged.0.join("assets")).map_err(|e| e.to_string())?;
                    let next = AtomicUsize::new(0);
                    let results = std::sync::Mutex::new(Vec::new());
                    let reserved = AtomicUsize::new(0);
                    let work = || {
                        while !cancel.load(Ordering::Relaxed) {
                            let index = next.fetch_add(1, Ordering::Relaxed);
                            let Some(job) = jobs.get(index) else { break };
                            let src = &job.src;
                            let result = (|| -> Result<String, &'static str> {
                                if let Some(key) = existing.get(src)
                                    && store.read(key).is_ok()
                                {
                                    return Ok(key.clone());
                                }
                                let data = if feedlearn_core::feeds::feed_url(src).is_ok() {
                                    if let Some(data) = store.cached(src) {
                                        data
                                    } else if remote {
                                        download(src).map_err(|_| "download")?
                                    } else {
                                        return Err("offline");
                                    }
                                } else {
                                    let parent = if job.index.is_some() {
                                        std::path::Path::new(&job.relative).parent()
                                    } else {
                                        folder.as_ref().map(|f| f.1.as_path())
                                    }
                                    .unwrap_or(std::path::Path::new(""));
                                    pictures::local_bytes(
                                        root.as_ref().ok_or("local")?,
                                        parent,
                                        src,
                                    )
                                    .map_err(|_| "local")?
                                };
                                metadata(&data).map_err(|_| "format")?;
                                let len = data.len();
                                reserved
                                    .try_update(Ordering::Relaxed, Ordering::Relaxed, |n| {
                                        n.checked_add(len).filter(|v| *v <= 1024 * 1024 * 1024)
                                    })
                                    .map_err(|_| "limit")?;
                                let hash = staged.save(&data).map_err(|_| {
                                    reserved.fetch_sub(len, Ordering::Relaxed);
                                    "write"
                                })?;
                                progress.bytes.fetch_add(len, Ordering::Relaxed);
                                Ok(hash)
                            })();
                            if result.is_err() {
                                progress.failed.fetch_add(1, Ordering::Relaxed);
                            }
                            results.lock().unwrap().push((index, result));
                            progress.done.fetch_add(1, Ordering::Relaxed);
                        }
                    };
                    let workers = jobs.len().min(4);
                    std::thread::scope(|scope| -> Result<(), String> {
                        let mut threads = Vec::new();
                        for _ in 0..workers {
                            threads.push(
                                std::thread::Builder::new()
                                    .name("picture-worker".into())
                                    .spawn_scoped(scope, work)
                                    .map_err(|e| e.to_string())?,
                            );
                        }
                        for thread in threads {
                            thread.join().map_err(|_| "图片任务中断")?;
                        }
                        Ok(())
                    })?;
                    if cancel.load(Ordering::Relaxed) {
                        return Ok(None);
                    }
                    let mut copies = HashMap::new();
                    let mut failures = Vec::new();
                    let mut results = results.into_inner().unwrap();
                    results.sort_unstable_by_key(|r| r.0);
                    for (i, result) in results {
                        let job = &jobs[i];
                        match result {
                            Ok(key) => {
                                let map = job
                                    .index
                                    .and_then(|index| folders.get_mut(&index))
                                    .unwrap_or(&mut copies);
                                map.insert(job.src.clone(), key);
                            }
                            Err(reason) => failures
                                .push(json!({"number":i+1,"location":job.label(),"reason":reason})),
                        }
                    }
                    Ok(Some(Finished {
                        temp,
                        copies,
                        folders,
                        failures,
                    }))
                })
                .map_err(|e| e.to_string())?,
        );
        Ok(())
    }

    pub fn publish(&self, db: &Library) -> Result<(), String> {
        if let Some(temp) = &self.staged
            && self.plan.save
        {
            let staged = Store(temp.path().to_owned());
            let target = db.store().map_err(|e| e.to_string())?;
            for key in self
                .plan
                .copies
                .values()
                .chain(self.folders.values().flat_map(|f| f.values()))
                .collect::<BTreeSet<_>>()
            {
                target.publish(&staged, key).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }

    pub fn poll(&mut self) -> Result<Value, String> {
        if !self.worker.as_ref().ok_or("没有图片任务")?.is_finished() {
            return Ok(
                json!({"running":true,"done":self.progress.done.load(Ordering::Relaxed),
                "total":self.progress.total.load(Ordering::Relaxed),"bytes":self.progress.bytes.load(Ordering::Relaxed),
                "failed":self.progress.failed.load(Ordering::Relaxed)}),
            );
        }
        let Some(Finished {
            temp,
            copies,
            folders,
            failures,
        }) = self
            .worker
            .take()
            .unwrap()
            .join()
            .map_err(|_| "图片任务中断")??
        else {
            return Ok(json!(false));
        };
        self.folders = folders;
        self.staged = Some(temp);
        self.plan.copies = copies;
        self.plan.save = true;
        Ok(json!({"missing":failures.len(),"failures":failures}))
    }
}

pub fn download(src: &str) -> Result<Vec<u8>, String> {
    let bytes = feedlearn_http::picture(src)?;
    metadata(&bytes)?;
    Ok(bytes)
}

pub fn cached(store: &Store, src: &str) -> Option<Vec<u8>> {
    store.cached(src).filter(|data| metadata(data).is_ok())
}
