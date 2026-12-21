use super::{page, pdf::Session, pictures::metadata};
use feedlearn_core::{
    Library,
    media::{Figure, Plan, Store, digest},
    pictures,
};
use serde_json::{Value, json};
use std::{
    collections::{BTreeSet, HashMap},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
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

type Batch = JoinHandle<Result<Option<(tempfile::TempDir, HashMap<String, String>)>, String>>;
#[derive(Default)]
pub(super) struct Import {
    pub managed: Option<feedlearn_core::media::NoteImages>,
    pub original: Option<Arc<Vec<u8>>>,
    pub plan: Plan,
    staged: Option<tempfile::TempDir>,
    sources: BTreeSet<String>,
    cancel: Arc<AtomicBool>,
    worker: Option<Batch>,
}
impl Drop for Import {
    fn drop(&mut self) {
        self.cancel.store(true, Ordering::Relaxed);
    }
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
        let info = json!({"count":self.sources.len(),"hosts":hosts,"saved":note.saved.len(),"save":db.saves_images(&note.name).map_err(|e|e.to_string())?});
        self.managed = Some(note);
        Ok(info)
    }
    pub fn preview(&mut self, db: &Library, name: &str, pdf: &Session) -> Result<Value, String> {
        *self = Self::default();
        let name_lower = name.to_ascii_lowercase();
        if name_lower.ends_with(".pdf") {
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
            json!({"count":self.sources.len(),"hosts":hosts,"save":db.saves_images(name).map_err(|e|e.to_string())?}),
        )
    }
    pub fn start(&mut self, db: &Library, pdf: &Session, remote: bool) -> Result<(), String> {
        if self.worker.is_some() {
            return Err("图片正在保存".into());
        }
        let store = db.store().map_err(|e| e.to_string())?;
        self.staged = None;
        let bytes = self.original.take().unwrap_or_else(|| pdf.bytes.clone());
        let folder = self
            .managed
            .as_ref()
            .and_then(|m| m.entries.first())
            .map(|(id, _)| db.picture_root(*id))
            .transpose()
            .map_err(|e| e.to_string())?
            .flatten();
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
                    let temp = tempfile::Builder::new()
                        .prefix(".pictures-")
                        .tempdir_in(&store.0)
                        .map_err(|e| e.to_string())?;
                    let staged = Store(temp.path().to_owned());
                    let mut copies = HashMap::new();
                    let mut total = 0usize;
                    let mut keep = |src: &str, data: Vec<u8>| -> Result<(), String> {
                        metadata(&data)?;
                        total += data.len();
                        if total > 1024 * 1024 * 1024 {
                            return Err("本次图片超过 1 GiB，请缩小导入范围".into());
                        }
                        copies.insert(
                            src.to_string(),
                            staged.save(&data).map_err(|e| e.to_string())?,
                        );
                        Ok(())
                    };
                    if sources.iter().any(|s| s.starts_with("pdf:")) {
                        let hash = digest(&bytes);
                        if sources.iter().any(|s| crop(s).is_none_or(|v| v.0 != hash)) {
                            return Err("原件版本不符，请重新关联或更新笔记".into());
                        }
                        #[cfg(windows)]
                        {
                            let mut problem = None;
                            page::render_many(&bytes, |doc| {
                                for src in &sources {
                                    if cancel.load(Ordering::Relaxed) {
                                        break;
                                    }
                                    let Some((_, n, rect)) = crop(src) else {
                                        continue;
                                    };
                                    if let Ok(data) = page::render_page(doc, n, Some(rect))
                                        && metadata(&data).is_ok()
                                        && let Err(e) = keep(src, data)
                                    {
                                        problem = Some(e);
                                        break;
                                    }
                                }
                                Ok(())
                            })
                            .map_err(|_| "无法呈现 PDF 插图")?;
                            if let Some(err) = problem {
                                return Err(err);
                            }
                        }
                    } else {
                        let mut root = folder.as_ref().map(|f| f.0.clone());
                        for src in &sources {
                            if cancel.load(Ordering::Relaxed) {
                                return Ok(None);
                            }
                            if let Some(hash) = existing.get(src)
                                && let Ok(data) = store.read(hash)
                            {
                                keep(src, data)?;
                            } else if feedlearn_core::feeds::feed_url(src).is_ok() {
                                let data = store
                                    .cached(src)
                                    .or_else(|| remote.then(|| download(src)).and_then(Result::ok));
                                if let Some(data) = data
                                    && metadata(&data).is_ok()
                                {
                                    keep(src, data)?;
                                }
                            } else {
                                if root.is_none() {
                                    root = super::folders::pick_folder()?;
                                    if root.is_none() {
                                        return Ok(None);
                                    }
                                }
                                if let Ok(data) = pictures::local_bytes(
                                    root.as_ref().unwrap(),
                                    folder
                                        .as_ref()
                                        .map_or(std::path::Path::new(""), |f| f.1.as_path()),
                                    src,
                                ) && metadata(&data).is_ok()
                                {
                                    keep(src, data)?;
                                }
                            }
                        }
                    }
                    Ok(Some((temp, copies)))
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
            for key in self.plan.copies.values().collect::<BTreeSet<_>>() {
                target.publish(&staged, key).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }

    pub fn poll(&mut self) -> Result<Value, String> {
        if !self.worker.as_ref().ok_or("没有图片任务")?.is_finished() {
            return Ok(Value::Null);
        }
        let Some((temp, copies)) = self
            .worker
            .take()
            .unwrap()
            .join()
            .map_err(|_| "图片任务中断")??
        else {
            return Ok(json!(false));
        };
        let missing = self.sources.len() - copies.len();
        self.staged = Some(temp);
        self.plan.copies = copies;
        self.plan.save = true;
        Ok(json!({"missing":missing}))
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
