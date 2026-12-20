use feedlearn_core::Library;
use feedlearn_pdf::Extraction;
use serde_json::{Value, json};
use std::{
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
    thread::JoinHandle,
};

#[derive(Default)]
struct Progress {
    total: AtomicUsize,
    done: AtomicUsize,
    cancelled: AtomicBool,
}

pub(super) struct Job {
    name: String,
    state: Cancel,
    thread: JoinHandle<Result<Extraction, &'static str>>,
}

struct Cancel(Arc<Progress>);

impl Drop for Cancel {
    fn drop(&mut self) {
        self.0.cancelled.store(true, Ordering::Relaxed);
    }
}

impl Job {
    pub(super) fn start(name: String, bytes: Vec<u8>) -> Result<Self, String> {
        let state = Arc::new(Progress::default());
        let worker = state.clone();
        let thread = std::thread::Builder::new()
            .name("pdf-import".into())
            .stack_size(8 * 1024 * 1024)
            .spawn(move || {
                feedlearn_pdf::extract(&bytes, &worker.cancelled, |done, total| {
                    worker.total.store(total, Ordering::Relaxed);
                    worker.done.store(done, Ordering::Release);
                })
            })
            .map_err(|_| "无法开始 PDF 解析")?;
        Ok(Self {
            name,
            state: Cancel(state),
            thread,
        })
    }
}

// The worker never owns a database. Removing the slot on cancel makes late
// results unreachable, including a completed but not yet polled extraction.
pub(super) fn poll(slot: &mut Option<Job>, db: &Library) -> Result<Value, String> {
    let job = slot.as_ref().ok_or("没有进行中的 PDF 导入")?;
    if !job.thread.is_finished() {
        let done = job.state.0.done.load(Ordering::Acquire);
        return Ok(json!({"done":done,"total":job.state.0.total.load(Ordering::Relaxed)}));
    }
    let job = slot.take().unwrap();
    let result = job
        .thread
        .join()
        .map_err(|_| "PDF 解析意外结束，请检查文件")??;
    let partial = result.incomplete();
    let preview = db
        .preview_pdf(&job.name, result.sections, partial)
        .map_err(|e| e.to_string())?;
    Ok(
        json!({"preview":preview,"pdf":{"pages":result.pages,"empty":result.empty,
        "failed":result.failed,"columns":result.columns}}),
    )
}
