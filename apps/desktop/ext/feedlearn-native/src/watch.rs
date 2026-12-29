//! Poll only roots explicitly opted in on this device. Never import from this worker.
use feedlearn_core::{FileChange, Library, media::digest};
use std::{
    collections::BTreeSet,
    path::Path,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread::JoinHandle,
};

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct Report {
    root: String,
    changes: usize,
    unavailable: bool,
}
pub fn allowed(db: &Library, permissions: &BTreeSet<String>) -> Result<Vec<String>, String> {
    Ok(db
        .folders()
        .map_err(|e| e.to_string())?
        .into_iter()
        .filter(|root| permissions.contains(&digest(root.as_bytes())))
        .collect())
}
fn inspect(reader: &Library, root: String, cancel: &AtomicBool) -> Report {
    #[cfg(target_os = "android")]
    if super::android::refresh(&root).is_err() {
        return Report {
            root,
            changes: 0,
            unavailable: true,
        };
    }
    let scan = reader.scan_documents(
        Path::new(&root),
        cancel,
        Some(super::folders::pdf_adapter()),
        |_, _| {},
    );
    let changes = scan
        .as_ref()
        .map(|s| {
            s.items
                .iter()
                .filter(|item| {
                    matches!(
                        item.change,
                        FileChange::Added
                            | FileChange::Changed
                            | FileChange::Moved
                            | FileChange::Missing
                    )
                })
                .count()
        })
        .unwrap_or(0);
    Report {
        root,
        changes,
        unavailable: scan.is_err(),
    }
}
pub struct Watch {
    cancel: Arc<AtomicBool>,
    worker: JoinHandle<Vec<Report>>,
}
impl Watch {
    pub fn start(db: &Library, permissions: &BTreeSet<String>) -> Result<Option<Self>, String> {
        if permissions.is_empty() {
            return Ok(None);
        }
        let roots = allowed(db, permissions)?;
        if roots.is_empty() {
            return Ok(None);
        }
        let reader = db.scan_reader().map_err(|e| e.to_string())?;
        let cancel = Arc::new(AtomicBool::new(false));
        let stop = cancel.clone();
        let worker = std::thread::Builder::new()
            .name("folder-watch".into())
            .spawn(move || {
                roots
                    .into_iter()
                    .take_while(|_| !stop.load(Ordering::Relaxed))
                    .map(|root| inspect(&reader, root, &stop))
                    .collect()
            })
            .map_err(|e| e.to_string())?;
        Ok(Some(Self { cancel, worker }))
    }
    pub fn poll(slot: &mut Option<Self>) -> Result<Option<Vec<Report>>, String> {
        if slot.as_ref().is_some_and(|v| !v.worker.is_finished()) {
            return Ok(None);
        }
        let Some(task) = slot.take() else {
            return Ok(Some(Vec::new()));
        };
        task.worker
            .join()
            .map(Some)
            .map_err(|_| "目录扫描意外停止".into())
    }
    pub fn cancel(&self) {
        self.cancel.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_authorized_roots_are_checked_and_never_imported() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join("check.md"), "# Original\nFirst").unwrap();
        let mut db = Library::open(":memory:").unwrap();
        let scan = db.scan_folder(root, &AtomicBool::new(false)).unwrap();
        db.apply_folder(
            &scan,
            &[feedlearn_core::FolderChoice {
                index: 0,
                link: false,
                decisions: vec![],
                retained: vec![],
            }],
        )
        .unwrap();
        let permissions = [digest(scan.root.as_bytes())].into();
        assert!(Watch::start(&db, &BTreeSet::new()).unwrap().is_none());
        assert_eq!(
            allowed(&db, &permissions).unwrap(),
            std::slice::from_ref(&scan.root)
        );
        let reader = db.scan_reader().unwrap();
        assert_eq!(
            inspect(&reader, scan.root.clone(), &AtomicBool::new(false)).changes,
            0
        );
        std::fs::write(root.join("check.md"), "# Changed\nSecond").unwrap();
        std::fs::write(root.join("another.md"), "# Different\nSecond").unwrap();
        let reports = Watch::start(&db, &permissions)
            .unwrap()
            .unwrap()
            .worker
            .join()
            .unwrap();
        assert_eq!(reports[0].changes, 2);
        assert!(
            db.shelf()
                .unwrap()
                .cards
                .iter()
                .any(|c| c.title == "Original")
        );
    }
}
