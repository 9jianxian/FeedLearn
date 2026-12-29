//! Enumerate on a read-only connection. Only the target index crosses the UI boundary.
use super::media;
use feedlearn_core::{
    Library,
    media::{CacheTarget, Store},
};
use std::{
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    thread::{self, JoinHandle},
};

#[derive(Default)]
pub struct Catalog {
    stop: Arc<AtomicBool>,
    pending: Option<JoinHandle<Result<Vec<CacheTarget>, String>>>,
    targets: Vec<CacheTarget>,
}

#[cfg(test)]
#[test]
fn custom_cache_budget_and_unlimited_survive_reopen_without_clearing() {
    let dir = tempfile::tempdir().unwrap();
    let open = || super::Notebook::new(dir.path().to_string_lossy().into_owned());
    let mut app = open();
    let store = app.db.as_ref().unwrap().store().unwrap();
    store.save(b"permanent").unwrap();
    store.cache("old", &[1; 10], 256).unwrap();
    app.image_usage(0);
    assert!(store.has_cache("old"));
    drop(app);
    let mut app = open();
    assert_eq!(app.policy.bytes(), u64::MAX);
    store
        .cache("new", &vec![2; 1048576], app.policy.bytes())
        .unwrap();
    app.image_usage(137);
    assert_eq!(app.policy.limit, 137);
    drop(app);
    let mut app = open();
    assert_eq!(app.policy.bytes(), 137 * 1048576);
    app.image_usage(1);
    let [saved, cached] = store.usage().unwrap();
    assert_eq!(saved, 9);
    assert!(cached > 0 && cached <= 1048576);
    app.image_usage(0);
    assert_eq!(store.usage().unwrap(), [saved, cached]);
    app.clear_image_cache();
    assert_eq!(store.usage().unwrap(), [saved, 0]);
    assert_eq!(app.policy.limit, 0);
}

#[cfg(test)]
#[test]
fn offline_audit_distinguishes_missing_and_purges_only_invalid_cache() {
    let dir = tempfile::tempdir().unwrap();
    let store = Store(dir.path().to_owned());
    let key = store.save(b"permanent").unwrap();
    let bad = "https://example.org/bad.jpg?private=yes";
    store.cache(bad, b"broken", 1024).unwrap();
    let mut catalog = Catalog::default();
    catalog.targets.push(CacheTarget {
        kind: "all",
        label: String::new(),
        count: 2,
        urls: [Arc::from(bad), Arc::from("https://example.org/missing")].into(),
    });
    let mut audit = catalog.run(0, store.clone(), 1024, "audit", None).unwrap();
    audit.handle.take().unwrap().join().unwrap();
    let p = audit.poll().unwrap();
    assert_eq!((p.done, p.failed, p.missing), (2, 1, 1));
    assert_eq!(p.examples, ["https://example.org/bad.jpg"]);
    assert!(store.has_cache(bad));
    let mut purge = catalog
        .run(0, store.clone(), 1024, "purge", Some(&audit))
        .unwrap();
    purge.handle.take().unwrap().join().unwrap();
    let p = purge.poll().unwrap();
    assert_eq!((p.done, p.removed), (1, 1));
    assert!(!store.has_cache(bad));
    assert_eq!(store.read(&key).unwrap(), b"permanent");
}

impl Catalog {
    pub fn start(&mut self, db: &Library) -> Result<bool, String> {
        self.scan(db, None)
    }
    pub fn scan(&mut self, db: &Library, folder: Option<(String, String)>) -> Result<bool, String> {
        *self = Self::default();
        let reader = db.scan_reader().map_err(|e| e.to_string())?;
        let stop = self.stop.clone();
        self.pending = Some(
            thread::Builder::new()
                .name("image-catalog".into())
                .spawn(move || {
                    match folder {
                        Some((root, prefix)) => reader.folder_cache_targets(&stop, &root, &prefix),
                        None => reader.cache_targets(&stop),
                    }
                    .map_err(|e| e.to_string())
                })
                .map_err(|e| e.to_string())?,
        );
        Ok(true)
    }
    pub fn poll(&mut self) -> Result<Option<&[CacheTarget]>, String> {
        if self.pending.as_ref().is_some_and(|h| !h.is_finished()) {
            return Ok(None);
        }
        if let Some(h) = self.pending.take() {
            self.targets = h.join().map_err(|_| "图片扫描中断")??;
        }
        Ok(Some(&self.targets))
    }
    pub fn run(
        &self,
        index: usize,
        store: Store,
        limit: u64,
        mode: &str,
        previous: Option<&Job>,
    ) -> Result<Job, String> {
        let target = self.targets.get(index).ok_or("请重新选择缓存范围")?;
        let audit = mode == "audit";
        let mode_retry = mode == "retry";
        let purge = mode == "purge";
        let urls = match mode {
            "audit" | "download" => target.urls.iter().cloned().collect::<Vec<_>>(),
            "retry" | "purge" => {
                let job = previous.ok_or("请重新选择缓存范围")?;
                let failed = job.failed.lock().map_err(|_| "图片缓存中断")?;
                failed
                    .iter()
                    .filter(|s| target.urls.contains(*s))
                    .cloned()
                    .collect()
            }
            _ => return Err("请重新选择缓存范围".into()),
        };
        if urls.is_empty() {
            return Err("请重新选择缓存范围".into());
        }
        let failed = Arc::new(Mutex::new(Vec::new()));
        let failures = failed.clone();
        let state = Arc::new(Mutex::new(Progress {
            total: urls.len(),
            audit,
            purge,
            ..Default::default()
        }));
        let shared = state.clone();
        let handle = thread::Builder::new()
            .name("image-cache".into())
            .spawn(move || {
                let queue = Mutex::new(urls.into_iter());
                thread::scope(|scope| {
                    for _ in 0..if audit || purge { 1 } else { 3 } {
                        scope.spawn(|| {
                            loop {
                                let Some(src) = queue.lock().unwrap().next() else {
                                    break;
                                };
                                if shared.lock().unwrap().cancelled {
                                    break;
                                }
                                let missing = (audit || purge) && !store.has_cache(&src);
                                let hit = if audit || purge || mode_retry {
                                    !missing
                                        && store
                                            .inspect_cache(&src)
                                            .is_some_and(|bytes| super::pictures::decodable(&bytes))
                                } else {
                                    media::cached(&store, &src).is_some()
                                };
                                let data = (!hit && !audit && !purge).then(|| {
                                    media::download(&src).and_then(|bytes| {
                                        if super::pictures::decodable(&bytes) {
                                            Ok(bytes)
                                        } else {
                                            Err("图片解码失败".into())
                                        }
                                    })
                                });
                                let mut p = shared.lock().unwrap();
                                if p.cancelled {
                                    break;
                                }
                                // Serialize commits and trimming so a cancelled task cannot refill a cleared cache.
                                match data {
                                    None if missing => p.missing += 1,
                                    None if hit => p.reused += 1,
                                    None if purge && store.forget_cache(&src).is_ok() => {
                                        p.removed += 1
                                    }
                                    Some(Ok(bytes))
                                        if store.cache(&src, &bytes, limit).is_ok()
                                            && store.has_cache(&src) => {}
                                    _ => {
                                        p.failed += 1;
                                        failures.lock().unwrap().push(src.clone());
                                        if p.examples.len() < 10 {
                                            p.examples.push(
                                                src.split(['?', '#'])
                                                    .next()
                                                    .unwrap_or("")
                                                    .chars()
                                                    .take(160)
                                                    .collect(),
                                            );
                                        }
                                    }
                                }
                                p.done += 1;
                            }
                        });
                    }
                });
            })
            .map_err(|e| e.to_string())?;
        Ok(Job {
            state,
            failed,
            handle: Some(handle),
        })
    }
}

impl Drop for Catalog {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

#[derive(Default, Clone, serde::Serialize)]
pub struct Progress {
    audit: bool,
    purge: bool,
    missing: usize,
    removed: usize,
    total: usize,
    done: usize,
    reused: usize,
    failed: usize,
    examples: Vec<String>,
    cancelled: bool,
    finished: bool,
}
pub struct Job {
    state: Arc<Mutex<Progress>>,
    failed: Arc<Mutex<Vec<Arc<str>>>>,
    handle: Option<JoinHandle<()>>,
}
impl Job {
    pub fn poll(&mut self) -> Result<Progress, String> {
        if self.handle.as_ref().is_some_and(|h| h.is_finished()) {
            self.handle
                .take()
                .unwrap()
                .join()
                .map_err(|_| "图片缓存中断")?;
        }
        let mut p = self.state.lock().map_err(|_| "图片缓存中断")?.clone();
        p.finished = self.handle.is_none() || p.cancelled;
        Ok(p)
    }
    pub fn cancel(&self) {
        if let Ok(mut p) = self.state.lock() {
            p.cancelled = true;
        }
    }
}
impl Drop for Job {
    fn drop(&mut self) {
        self.cancel();
    }
}
