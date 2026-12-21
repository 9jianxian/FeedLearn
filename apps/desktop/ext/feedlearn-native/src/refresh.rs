use feedlearn_core::{
    Library,
    feeds::{Request, Response},
};
use serde::Serialize;
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
    mpsc::{self, Receiver, TryRecvError},
};

type Download = (Request, Result<Response, String>);

pub(super) struct Refresh {
    cancel: Arc<AtomicBool>,
    results: Receiver<Download>,
    progress: Progress,
}

#[derive(Serialize, Clone, Copy)]
pub(super) struct Progress {
    pub total: usize,
    pub completed: usize,
    pub added: usize,
    pub failed: usize,
}

impl Refresh {
    pub fn start(
        jobs: Vec<Request>,
        images: std::collections::HashSet<i64>,
        store: Option<feedlearn_core::media::Store>,
        limit: u64,
    ) -> Result<Self, String> {
        let total = jobs.len();
        if total == 0 {
            return Err("请先添加或恢复订阅".into());
        }
        let (send, results) = mpsc::sync_channel(1);
        let cancel = Arc::new(AtomicBool::new(false));
        let flag = cancel.clone();
        std::thread::Builder::new()
            .name("feed-refresh".into())
            .spawn(move || {
                for job in jobs {
                    if flag.load(Ordering::Relaxed) {
                        break;
                    }
                    let result = feedlearn_http::fetch(&job);
                    if images.contains(&job.id)
                        && let Some(store) = &store
                        && let Ok(Response::Fresh { feed, .. }) = &result
                    {
                        let mut seen = std::collections::HashSet::new();
                        for src in feed
                            .items
                            .iter()
                            .flat_map(|i| &i.figures)
                            .map(|f| &f.src)
                            .take(64)
                        {
                            if flag.load(Ordering::Relaxed) {
                                return;
                            }
                            if !seen.insert(src) || store.has_cache(src) {
                                continue;
                            }
                            if let Ok(data) = super::media::download(src) {
                                if flag.load(Ordering::Relaxed) {
                                    return;
                                }
                                let _ = store.cache(src, &data, limit);
                            }
                        }
                    }
                    if send.send((job, result)).is_err() {
                        break;
                    }
                }
            })
            .map_err(|_| "无法启动订阅刷新")?;
        Ok(Self {
            cancel,
            results,
            progress: Progress {
                total,
                completed: 0,
                added: 0,
                failed: 0,
            },
        })
    }

    pub fn poll(&mut self, db: &mut Library) -> Result<Progress, String> {
        match self.results.try_recv() {
            Ok((req, result)) => {
                let failed = result.is_err();
                let added = db.apply_refresh(&req, result).map_err(|e| e.to_string())?;
                self.progress.completed += 1;
                self.progress.failed += usize::from(failed);
                self.progress.added += added;
            }
            Err(TryRecvError::Empty) => {}
            Err(TryRecvError::Disconnected) => return Err("订阅刷新已中断".into()),
        }
        Ok(self.progress)
    }
}
impl Drop for Refresh {
    fn drop(&mut self) {
        self.cancel.store(true, Ordering::Relaxed);
    }
}
