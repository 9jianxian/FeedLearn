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

impl Catalog {
    pub fn start(&mut self, db: &Library) -> Result<bool, String> {
        *self = Self::default();
        let reader = db.scan_reader().map_err(|e| e.to_string())?;
        let stop = self.stop.clone();
        self.pending = Some(
            thread::Builder::new()
                .name("image-catalog".into())
                .spawn(move || reader.cache_targets(&stop).map_err(|e| e.to_string()))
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
    pub fn run(&self, index: usize, store: Store, limit: u64) -> Result<Job, String> {
        let target = self.targets.get(index).ok_or("请重新选择缓存范围")?;
        let urls = target.urls.iter().cloned().collect::<Vec<_>>();
        let state = Arc::new(Mutex::new(Progress {
            total: urls.len(),
            ..Default::default()
        }));
        let shared = state.clone();
        let handle = thread::Builder::new()
            .name("image-cache".into())
            .spawn(move || {
                let queue = Mutex::new(urls.into_iter());
                thread::scope(|scope| {
                    for _ in 0..3 {
                        scope.spawn(|| {
                            loop {
                                let Some(src) = queue.lock().unwrap().next() else {
                                    break;
                                };
                                if shared.lock().unwrap().cancelled {
                                    break;
                                }
                                let hit = media::cached(&store, &src).is_some();
                                let data = (!hit).then(|| media::download(&src));
                                let mut p = shared.lock().unwrap();
                                if p.cancelled {
                                    break;
                                }
                                // Serialize commits and trimming so a cancelled task cannot refill a cleared cache.
                                match data {
                                    None => p.reused += 1,
                                    Some(Ok(bytes))
                                        if store.cache(&src, &bytes, limit).is_ok()
                                            && store.has_cache(&src) => {}
                                    _ => {
                                        p.failed += 1;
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
