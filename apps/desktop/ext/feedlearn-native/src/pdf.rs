use feedlearn_core::Library;
use feedlearn_core::pdf::PdfRules;
use feedlearn_pdf::{Extraction, Source};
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

#[derive(Default)]
pub(super) struct Session {
    pub bytes: Arc<Vec<u8>>,
    pub regions: Vec<feedlearn_pdf::Region>,
    pub fingerprint: String,
    job: Option<Job>,
    opened: Option<(String, Arc<Source>)>,
}
struct Output {
    chapters: Vec<(usize, usize, String)>,
    source: Arc<Source>,
    result: Result<Option<Extraction>, &'static str>,
}
struct Job {
    lopdf: bool,
    name: String,
    rules: PdfRules,
    initial: bool,
    state: Cancel,
    thread: JoinHandle<Result<Output, &'static str>>,
}

struct Cancel(Arc<Progress>);

impl Drop for Cancel {
    fn drop(&mut self) {
        self.0.cancelled.store(true, Ordering::Relaxed);
    }
}

impl Session {
    pub fn start(&mut self, name: String, bytes: Vec<u8>, rules: PdfRules) -> Result<(), String> {
        if self.job.is_some() {
            return Err("已有 PDF 正在解析".into());
        }
        self.opened = None;
        self.bytes = Arc::new(bytes);
        self.fingerprint = feedlearn_core::media::digest(&self.bytes);
        self.run(name, rules, Some(self.bytes.clone()), false)
    }

    pub fn configure(&mut self, rules: PdfRules, lopdf: bool) -> Result<(), String> {
        let (name, source) = self.opened.as_ref().ok_or("请重新选择 PDF")?;
        rules.selection(source.pages()).map_err(|e| e.to_string())?;
        self.run(name.clone(), rules, None, lopdf)
    }

    fn run(
        &mut self,
        name: String,
        rules: PdfRules,
        bytes: Option<Arc<Vec<u8>>>,
        lopdf: bool,
    ) -> Result<(), String> {
        let initial = bytes.is_some();
        let opened = self.opened.take();
        let state = Arc::new(Progress::default());
        let worker = state.clone();
        let options = rules.clone();
        let thread = std::thread::Builder::new()
            .name("pdf-import".into())
            .stack_size(8 * 1024 * 1024)
            .spawn(move || {
                let source = match (bytes, opened) {
                    (Some(bytes), _) => Arc::new(Source::load(&bytes)?),
                    (_, Some((_, source))) => source,
                    _ => return Err("请重新选择 PDF"),
                };
                let result = if initial && source.pages() > 1500 && options.pages.is_empty() {
                    Ok(None)
                } else {
                    source
                        .extract_using(&options, lopdf, &worker.cancelled, |done, total| {
                            worker.total.store(total, Ordering::Relaxed);
                            worker.done.store(done, Ordering::Release);
                        })
                        .map(Some)
                };
                let mut chapters = source.chapters();
                if let Ok(Some(data)) = &result {
                    chapters.retain(|(start, _, _)| data.contents.binary_search(start).is_err());
                    data.include_continuation_pages(&mut chapters);
                }
                Ok(Output {
                    source,
                    result,
                    chapters,
                })
            })
            .map_err(|_| "无法开始 PDF 解析")?;
        self.job = Some(Job {
            lopdf,
            name,
            rules,
            initial,
            state: Cancel(state),
            thread,
        });
        Ok(())
    }

    pub fn poll(&mut self, db: &Library) -> Result<Value, String> {
        let job = self.job.as_ref().ok_or("没有进行中的 PDF 导入")?;
        if !job.thread.is_finished() {
            let done = job.state.0.done.load(Ordering::Acquire);
            return Ok(json!({"done":done,"total":job.state.0.total.load(Ordering::Relaxed)}));
        }
        let job = self.job.take().unwrap();
        let output = job
            .thread
            .join()
            .map_err(|_| "PDF 解析意外结束，请检查文件")??;
        let pages = output.source.pages();
        let chapters = output.chapters;
        self.opened = Some((job.name.clone(), output.source));
        let mut info = json!({"pages":pages,"rules":job.rules,"chapters":chapters,"empty":[],"failed":[],"columns":[],"retained":0,"warning":""});
        self.regions.clear();
        info["lopdf"] = json!(job.lopdf);
        let preview = match output.result {
            Ok(Some(data)) => {
                let partial = data.incomplete();
                self.regions = data.regions;
                info["grouped"] =
                    json!(data.sections.iter().any(|s| s.trail.contains(" 页 · 章节")));
                info["empty"] = json!(data.empty);
                info["contents"] = json!(data.contents);
                info["failed"] = json!(data.failed);
                info["columns"] = json!(data.columns);
                match db.preview_pdf_range(&job.name, data.sections, partial, job.rules) {
                    Ok((preview, kept)) => {
                        info["retained"] = json!(kept);
                        Some(preview)
                    }
                    Err(e) => {
                        info["warning"] = json!(e.to_string());
                        None
                    }
                }
            }
            Ok(None) => None,
            Err(e) if job.initial && job.rules.pages.is_empty() && e.contains("OCR") => {
                return Err(e.into());
            }
            Err(e) => {
                info["warning"] = json!(e);
                None
            }
        };
        Ok(json!({"preview":preview,"pdf":info}))
    }
}
