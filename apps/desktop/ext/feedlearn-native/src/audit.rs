//! Explicit, device-local checks. Never use an unapproved restored path or launch a picker.
use feedlearn_core::{Library, NoteEntry};
use serde_json::{Value, json};
use std::{
    path::{Component, Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};

pub(super) struct Job {
    cancel: Arc<AtomicBool>,
    work: Option<std::thread::JoinHandle<Result<Vec<Value>, String>>>,
}
impl Drop for Job {
    fn drop(&mut self) {
        self.cancel.store(true, Ordering::Release)
    }
}
pub(super) fn poll(job: &mut Option<Job>) -> Result<Option<Vec<Value>>, String> {
    if !job
        .as_ref()
        .and_then(|j| j.work.as_ref())
        .ok_or("检查已结束")?
        .is_finished()
    {
        return Ok(None);
    }
    job.take()
        .unwrap()
        .work
        .take()
        .unwrap()
        .join()
        .map_err(|_| "检查失败")?
        .map(Some)
}

struct Device {
    dir: PathBuf,
    #[cfg(not(target_os = "android"))]
    policy: super::policy::Policy,
    #[cfg(target_os = "android")]
    roots: std::collections::HashMap<String, bool>,
    #[cfg(target_os = "android")]
    single: bool,
}

impl Device {
    fn locate(&mut self, n: &NoteEntry) -> Result<PathBuf, &'static str> {
        #[cfg(windows)]
        {
            let key = format!("{}:{}", n.id, n.name);
            if let Some(path) = super::source_index::lookup(&self.dir, &key)
                .or_else(|| self.policy.originals.get(&key).cloned())
                && (n.root.is_none() || path.is_file())
            {
                return Ok(path);
            }
        }
        if let (Some(root), Some(rel)) = (&n.root, &n.relative) {
            if !Path::new(rel)
                .components()
                .all(|p| matches!(p, Component::Normal(_)))
            {
                return Err("unlinked");
            }
            #[cfg(target_os = "android")]
            if self.single {
                // Inspect only the selected child. A full mirror belongs to
                // a directory scan, not to opening an individual source.
                if !super::android::tree_granted(root) {
                    return Err("denied");
                }
                let token = format!("saf:child:{}", Path::new(root).join(rel).display());
                super::android::document_status(&token)?;
                return Ok(token.into());
            }
            #[cfg(target_os = "android")]
            if !*self
                .roots
                .entry(root.clone())
                .or_insert_with(|| super::android::refresh(root).is_ok())
            {
                return Err("denied");
            }
            #[cfg(not(target_os = "android"))]
            if !self.policy.note_roots.contains(root) && !self.policy.watched.contains(root) {
                return Err("unlinked");
            }
            #[cfg(target_os = "android")]
            if rel.to_ascii_lowercase().ends_with(".pdf") {
                let token = format!("saf:tree:{}", Path::new(root).join(rel).display());
                super::android::document_status(&token)?;
                return Ok(token.into());
            }
            return Ok(Path::new(root).join(rel));
        }
        #[cfg(target_os = "android")]
        {
            let key = super::android::slot(&self.dir, n.id, &n.name);
            super::android::document_status(&key)?;
            Ok(key.into())
        }
        #[cfg(not(target_os = "android"))]
        Err("unlinked")
    }
}

fn bytes(path: &Path, _name: &str, pdf: bool) -> Result<Vec<u8>, &'static str> {
    #[cfg(target_os = "android")]
    if super::android::is_document(path) {
        return super::android::document_bytes(path.to_str().unwrap_or_default(), pdf)
            .map_err(|_| "denied");
    }
    #[cfg(windows)]
    {
        let exists = if pdf {
            super::page::local_present(path)
        } else {
            super::local_note::validate(path, _name)
        };
        if !exists.map_err(|_| "denied")? {
            // A disconnected drive is not evidence that an individual note moved.
            use std::path::{Component, Prefix};
            if let Some(Component::Prefix(prefix)) = path.components().next()
                && matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_))
                && path.is_absolute()
                && path.ancestors().last().is_some_and(|root| !root.exists())
            {
                return Err("offline");
            }
            return Err("missing");
        }
    }
    use std::io::Read;
    let mut data = Vec::new();
    let limit = if pdf {
        feedlearn_pdf::MAX_BYTES
    } else {
        5 * 1024 * 1024
    };
    std::fs::File::open(path)
        .and_then(|f| f.take(limit as u64 + 1).read_to_end(&mut data))
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "missing"
            } else {
                "denied"
            }
        })?;
    if data.len() > limit {
        return Err("changed");
    }
    Ok(data)
}

fn inspect(
    db: &Library,
    n: &NoteEntry,
    path: &Path,
    first: Option<i64>,
    pdf: bool,
) -> Result<bool, &'static str> {
    let name = n
        .relative
        .as_deref()
        .unwrap_or(&n.name)
        .rsplit('/')
        .next()
        .unwrap_or_default();
    let data = bytes(path, name, pdf)?;
    if pdf {
        let id = first.ok_or("changed")?;
        if let Some(hash) = db.fingerprint(id).map_err(|_| "denied")? {
            return Ok(hash == feedlearn_core::media::digest(&data));
        }
        let (trail, body) = db.pdf_card(id).map_err(|_| "changed")?;
        let (a, b) = feedlearn_core::pdf::page_span(&trail).ok_or("changed")?;
        return Ok(feedlearn_pdf::Source::load(&data).is_ok_and(|s| s.contains_span(a, b, &body)));
    }
    db.matches_text(
        n.id,
        name,
        std::str::from_utf8(&data).map_err(|_| "changed")?,
    )
    .map_err(|_| "changed")
}

pub(super) fn start(app: &super::Notebook, id: i32) -> Result<Job, String> {
    let db = app
        .db
        .as_ref()
        .map_err(Clone::clone)?
        .scan_reader()
        .map_err(|e| e.to_string())?;
    let mut device = Device {
        dir: app.directory.clone(),
        #[cfg(not(target_os = "android"))]
        policy: app.policy.clone(),
        #[cfg(target_os = "android")]
        roots: Default::default(),
        #[cfg(target_os = "android")]
        single: id != 0,
    };
    let cancel = Arc::new(AtomicBool::new(false));
    let stop = cancel.clone();
    let work=std::thread::Builder::new().name("original-check".into()).stack_size(8*1024*1024).spawn(move||{
        let mut result=Vec::new();
        for n in db.note_catalog().map_err(|e|e.to_string())?{
            if stop.load(Ordering::Acquire){break}
            if id!=0 && n.id!=id as i64{continue}
            let first=db.first_active(n.id).map_err(|e|e.to_string())?;
            let pdf=n.name.to_ascii_lowercase().ends_with(".pdf");
            let copy=if pdf{first.is_some_and(|v|db.copied(v,feedlearn_core::media::PDF_ORIGINAL).ok().flatten().is_some())}else{db.saves_images(&n.name).unwrap_or(false)};
            let path=device.locate(&n);
            let state=match path.as_deref().map_err(|e|*e).and_then(|p|inspect(&db,&n,p,first,pdf)){
                Ok(true)=>"ok",Ok(false)=>"changed",Err(reason)=>reason
            };
            let location=if cfg!(windows){path.ok()}else{None};
            result.push(json!({"id":n.id,"revision":n.revision,"state":state,"location":location,"copy":copy}));
        }
        Ok(result)
    }).map_err(|_|"无法启动原件检查")?;
    Ok(Job {
        cancel,
        work: Some(work),
    })
}

#[cfg(all(windows, test))]
#[test]
fn manual_original_check_is_read_only_and_never_prompts() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("note.md");
    let mut app = super::Notebook::new(dir.path().to_string_lossy().into_owned());
    let text = "# A\none\n# B\ntwo";
    app.db.as_mut().unwrap().import("note.md", text, 0).unwrap();
    let check = |app: &super::Notebook| {
        let mut worker = start(app, 0).unwrap();
        worker.work.take().unwrap().join().unwrap().unwrap()[0]["state"].clone()
    };
    assert_eq!(check(&app), "unlinked");
    let n = app.db.as_ref().unwrap().notes().unwrap().remove(0);
    std::fs::write(&path, text).unwrap();
    super::source_index::save(&app.directory, &format!("{}:{}", n.id, n.name), &path).unwrap();
    assert_eq!(check(&app), "ok");
    std::fs::write(&path, "# A\nedit").unwrap();
    assert_eq!(check(&app), "changed");
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "# A\nedit");
    std::fs::remove_file(&path).unwrap();
    assert_eq!(check(&app), "missing");
    assert_eq!(app.db.as_ref().unwrap().notes().unwrap(), vec![n]);
}
