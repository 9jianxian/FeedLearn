use feedlearn_core::{FolderScan, Library};
use std::{
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicUsize, Ordering},
        mpsc::{self, Receiver, TryRecvError},
    },
};

pub(super) fn approved_path(app: &super::Notebook, name: &str) -> Option<PathBuf> {
    let note = app.db.as_ref().ok()?.note_origin(name).ok()??;
    let root = note.root?;
    let relative = note.relative?;
    if !std::path::Path::new(&relative)
        .components()
        .all(|c| matches!(c, std::path::Component::Normal(_)))
    {
        return None;
    }
    #[cfg(not(target_os = "android"))]
    if !app.policy.note_roots.contains(&root) && !app.policy.watched.contains(&root) {
        return None;
    }
    #[cfg(target_os = "android")]
    if !super::android::tree_granted(&root) {
        return None;
    }
    let path = std::path::Path::new(&root).join(relative);
    if !path.is_file() {
        return None;
    }
    for parent in path.ancestors() {
        let meta = std::fs::symlink_metadata(parent).ok()?;
        if meta.is_symlink() {
            return None;
        }
        #[cfg(windows)]
        if std::os::windows::fs::MetadataExt::file_attributes(&meta) & 0x400 != 0 {
            return None;
        }
    }
    Some(path)
}

pub(super) fn pdf_adapter() -> feedlearn_core::PdfAdapter {
    feedlearn_core::PdfAdapter {
        read: |path| {
            #[cfg(target_os = "android")]
            let token = format!(
                "saf:tree:{}",
                path.to_str().ok_or(feedlearn_core::Error::Folder)?
            );
            #[cfg(target_os = "android")]
            let path = std::path::Path::new(&token);
            super::page::read_local(path).map_err(feedlearn_core::Error::FolderPdf)
        },
        extract: |bytes, rules, flag| {
            use feedlearn_core::{
                Error, FolderPdf,
                media::{Figure, digest},
            };
            let error = |message: &'static str| Error::FolderPdf(message.into());
            let data = feedlearn_pdf::Source::load(bytes)
                .map_err(error)?
                .extract(rules, flag, |_, _| {})
                .map_err(error)?;
            let partial = data.incomplete();
            let mut figures = std::collections::HashMap::<usize, Vec<Figure>>::new();
            let hash = digest(bytes);
            for pic in data.regions {
                figures.entry(pic.section).or_default().push(Figure {
                    anchor: pic.anchor,
                    src: format!("pdf:{}:{}:{}", hash, pic.page, serde_json::json!(pic.rect)),
                    alt: format!("PDF · 第 {} 页", pic.page),
                });
            }
            Ok(FolderPdf {
                sections: data.sections,
                figures,
                partial,
                empty: data.empty,
                failed: data.failed,
                pages: data.pages,
            })
        },
    }
}

type ScanResult = Result<Option<FolderScan>, String>;

#[derive(Default)]
struct Progress {
    completed: AtomicUsize,
    total: AtomicUsize,
}

#[derive(Default)]
pub(super) struct Worker {
    progress: Arc<Progress>,
    running: Option<(Arc<AtomicBool>, Receiver<ScanResult>)>,
    pub ready: Option<FolderScan>,
}

impl Worker {
    pub fn clear(&mut self) {
        if let Some((cancel, _)) = self.running.take() {
            cancel.store(true, Ordering::Relaxed);
        }
        self.ready = None;
    }

    pub fn start(
        &mut self,
        reader: Library,
        path: String,
        repair: Option<String>,
    ) -> Result<bool, String> {
        self.clear();
        let cancel = Arc::new(AtomicBool::new(false));
        let flag = cancel.clone();
        // Detached cancelled workers can only update their own counters.
        self.progress = Arc::default();
        let progress = self.progress.clone();
        let (send, receive) = mpsc::channel();
        std::thread::Builder::new()
            .name("folder-scan".into())
            .stack_size(8 * 1024 * 1024)
            .spawn(move || {
                let result = (|| {
                    let root = if path.is_empty() {
                        pick_folder()?
                    } else {
                        #[cfg(target_os = "android")]
                        super::android::refresh(&path)?;
                        Some(PathBuf::from(path))
                    };
                    root.map(|root| {
                        if repair.as_deref().is_some_and(|s| *s == root) {
                            return Err("请选择搬迁后的新文件夹，原目录可直接重新扫描".into());
                        }
                        let scan = reader
                            .scan_documents(
                                &root,
                                &flag,
                                Some(pdf_adapter()),
                                |completed, total| {
                                    progress.total.store(total, Ordering::Relaxed);
                                    progress.completed.store(completed, Ordering::Release);
                                },
                            )
                            .map_err(|e| e.to_string())?;
                        if let Some(old) = repair {
                            reader
                                .preview_relocation(&old, scan, &flag)
                                .map_err(|e| e.to_string())
                        } else {
                            Ok(scan)
                        }
                    })
                    .transpose()
                })();
                let _ = send.send(result);
            })
            .map_err(|e| e.to_string())?;
        self.running = Some((cancel, receive));
        Ok(true)
    }

    pub fn configure(
        &mut self,
        reader: Library,
        index: usize,
        rules: feedlearn_core::pdf::PdfRules,
    ) -> Result<bool, String> {
        let mut scan = self.ready.as_ref().ok_or("请重新扫描")?.clone();
        if self.running.is_some() {
            return Err("请等待当前扫描结束".into());
        }
        let cancel = Arc::new(AtomicBool::new(false));
        let flag = cancel.clone();
        let (send, receive) = mpsc::channel();
        self.progress = Arc::default();
        std::thread::Builder::new()
            .stack_size(8 * 1024 * 1024)
            .name("folder-pdf".into())
            .spawn(move || {
                let result = reader
                    .configure_folder_pdf(&mut scan, index, rules, &flag)
                    .map(|_| Some(scan))
                    .map_err(|e| e.to_string());
                let _ = send.send(result);
            })
            .map_err(|_| "无法开始解析")?;
        self.running = Some((cancel, receive));
        Ok(true)
    }

    pub fn poll(&mut self) -> String {
        let Some((_, receiver)) = &self.running else {
            return super::reply::<bool>(Ok(false));
        };
        let result = match receiver.try_recv() {
            Err(TryRecvError::Empty) => {
                let completed = self.progress.completed.load(Ordering::Acquire);
                let total = self.progress.total.load(Ordering::Relaxed);
                if total == 0 {
                    return super::reply::<Option<bool>>(Ok(None));
                }
                return super::reply(Ok(serde_json::json!({"completed":completed,"total":total})));
            }
            Err(TryRecvError::Disconnected) => Err("目录扫描意外停止".into()),
            Ok(result) => result,
        };
        self.running = None;
        match result {
            Ok(Some(scan)) => {
                self.ready = Some(scan);
                super::reply(Ok(self.ready.as_ref()))
            }
            Ok(None) => super::reply(Ok(false)),
            Err(e) => super::reply::<bool>(Err(e)),
        }
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        self.clear();
    }
}

pub(super) fn pick_folder() -> Result<Option<PathBuf>, String> {
    pick_path(true)
}

#[cfg(windows)]
pub(super) fn pick_path(folder: bool) -> Result<Option<PathBuf>, String> {
    pick_document(folder, None)
}

#[cfg(windows)]
pub(super) fn pick_document(folder: bool, note: Option<&str>) -> Result<Option<PathBuf>, String> {
    use windows::Win32::{System::Com::*, UI::Shell::*};
    // A fresh STA owns the dialog. Release all COM objects and the shell string
    // on that thread, including the cancellation path.
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED)
            .ok()
            .map_err(|e| e.to_string())?;
        let picked = (|| -> windows::core::Result<PathBuf> {
            let dialog: IFileOpenDialog =
                CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
            let mode = if folder {
                FOS_PICKFOLDERS
            } else {
                use windows::core::w;
                if note == Some("") {
                    dialog.SetTitle(w!("导入笔记或 PDF"))?;
                    dialog.SetFileTypes(&[Common::COMDLG_FILTERSPEC {
                        pszName: w!("Markdown / TXT / PDF"),
                        pszSpec: w!("*.md;*.markdown;*.txt;*.pdf"),
                    }])?;
                } else if let Some(name) = note {
                    use windows::core::HSTRING;
                    dialog
                        .SetTitle(&HSTRING::from(format!("选择要关联并打开的原笔记 · {name}")))?;
                    dialog.SetFileTypes(&[Common::COMDLG_FILTERSPEC {
                        pszName: w!("Markdown / TXT"),
                        pszSpec: w!("*.md;*.markdown;*.txt"),
                    }])?;
                } else {
                    dialog.SetFileTypes(&[Common::COMDLG_FILTERSPEC {
                        pszName: w!("PDF"),
                        pszSpec: w!("*.pdf"),
                    }])?;
                }
                FOS_FILEMUSTEXIST
            };
            dialog.SetOptions(
                dialog.GetOptions()? | mode | FOS_FORCEFILESYSTEM | FOS_DONTADDTORECENT,
            )?;
            dialog.Show(None)?;
            let raw = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
            let path = raw.to_string();
            CoTaskMemFree(Some(raw.as_ptr().cast()));
            Ok(PathBuf::from(path?))
        })();
        CoUninitialize();
        match picked {
            Ok(p) => Ok(Some(p)),
            Err(e) if e.code().0 as u32 == 0x800704C7 => Ok(None),
            Err(e) => Err(format!("无法打开目录选择器，可输入完整路径 · {e}")),
        }
    }
}

#[cfg(target_os = "android")]
pub(super) fn pick_path(folder: bool) -> Result<Option<PathBuf>, String> {
    super::android::pick(folder)
}
#[cfg(not(any(windows, target_os = "android")))]
pub(super) fn pick_path(_folder: bool) -> Result<Option<PathBuf>, String> {
    Err("请直接输入完整路径".into())
}
