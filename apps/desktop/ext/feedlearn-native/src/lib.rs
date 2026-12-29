#[cfg(target_os = "android")]
mod android;
mod audit;
mod cache;
#[cfg(test)]
mod cross_platform;
mod dav;
#[cfg(windows)]
mod device;
mod folders;
#[cfg(windows)]
mod local_note;
mod logs;
mod maintenance;
mod media;
mod page;
mod pdf;
mod pictures;
mod policy;
mod refresh;
mod search;
#[cfg(windows)]
mod source_index;
mod storage;
mod updates;
mod watch;
#[cfg(windows)]
mod web;
use feedlearn_core::{Action, Decision, Library};
use nsh_core::prelude::*;
use serde::Serialize;
use serde_json::json;
use std::{path::PathBuf, time::SystemTime};

#[native_module("feedlearn-native")]
fn native(registry: &mut Registry) {
    registry.class::<Notebook>();
}

type OriginalRead = std::thread::JoinHandle<Result<serde_json::Value, String>>;

/// One local FeedLearn database, owned by the current window.
#[class]
pub struct Notebook {
    db: Result<Library, String>,
    _lock: Option<std::fs::File>,
    policy: policy::Policy,
    catalog: cache::Catalog,
    image_job: Option<cache::Job>,
    media: media::Import,
    folder_copies: media::Import,
    recent: std::sync::Arc<Vec<u8>>,
    directory: PathBuf,
    recovery: storage::Recovery,
    folder: folders::Worker,
    watcher: Option<watch::Watch>,
    #[cfg(windows)]
    launching: Option<local_note::Launch>,
    #[cfg(windows)]
    sources: local_note::Sources,
    #[cfg(target_os = "android")]
    sources: android::Sources,
    pdf: pdf::Session,
    page: Option<page::Render>,
    book: Option<page::Book>,
    audit: Option<audit::Job>,
    image: Vec<u8>,
    pictures: pictures::Pictures,
    book_pictures: pictures::Pictures,
    original_job: Option<(i64, OriginalRead)>,
    book_diagram: Option<std::thread::JoinHandle<Option<feedlearn_diagrams::Diagram>>>,
    saving_picture: Option<std::thread::JoinHandle<Result<bool, String>>>,
    diagram: Option<std::thread::JoinHandle<Option<feedlearn_diagrams::Diagram>>>,
    search: Option<search::Search>,
    archive_search: Option<search::Archived>,
    refresh: Option<refresh::Refresh>,
    download: Option<tempfile::TempDir>,
    dav: Option<dav::Job>,
}

fn reply<T: Serialize>(result: Result<T, String>) -> String {
    match result {
        Ok(value) => json!({"value":value}),
        Err(error) => json!({"error":error}),
    }
    .to_string()
}

fn decisions(json: &str) -> Result<Vec<Decision>, String> {
    serde_json::from_str(if json.trim().is_empty() { "[]" } else { json })
        .map_err(|_| "更新选择数据无效，请重新预览".to_owned())
}

impl Notebook {
    fn output(&self, extension: &str) -> Result<PathBuf, String> {
        if self.directory.as_os_str().is_empty() {
            return Err("当前环境没有可写的应用数据目录".into());
        }
        let stamp = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        Ok(self
            .directory
            .join(format!("feedlearn-{stamp}.{extension}")))
    }

    fn read<T: Serialize>(&self, f: impl FnOnce(&Library) -> feedlearn_core::Result<T>) -> String {
        reply(
            self.db
                .as_ref()
                .map_err(Clone::clone)
                .and_then(|db| f(db).map_err(|e| e.to_string())),
        )
    }
}

fn open_directory(legacy: PathBuf) -> (PathBuf, Result<Library, String>) {
    if legacy.as_os_str().is_empty() && cfg!(debug_assertions) {
        return (legacy, Library::open(":memory:").map_err(|e| e.to_string()));
    }
    if !legacy.is_absolute() {
        return (legacy, Err("无法确定当前用户的应用数据目录".into()));
    }
    if let Some(profile) = storage::Profile::from_host(&legacy) {
        return profile.open();
    }
    if let Err(e) = std::fs::create_dir_all(&legacy) {
        return (legacy, Err(e.to_string()));
    }
    // Resolve only the host's private Android directory, as Library::store
    // does. Keep user-selected paths subject to the core's link checks.
    #[cfg(target_os = "android")]
    let legacy = match legacy.canonicalize() {
        Ok(root) => root,
        Err(e) => return (legacy, Err(e.to_string())),
    };
    let db = Library::open(legacy.join("feedlearn.db")).map_err(|e| e.to_string());
    (legacy, db)
}

#[class]
impl Notebook {
    /// Open the host's private data directory. Headless debug tests have no directory.
    pub fn new(dir: String) -> Self {
        let legacy = PathBuf::from(dir);
        let (directory, mut db) = open_directory(legacy.clone());
        let mut lock = None;
        if db.is_ok()
            && !directory.as_os_str().is_empty()
            && storage::Profile::from_host(&legacy).is_some()
        {
            match std::fs::File::options()
                .write(true)
                .create(true)
                .truncate(false)
                .open(directory.join(".feedlearn.lock"))
                .ok()
                .filter(|f| f.try_lock().is_ok())
            {
                Some(file) => lock = Some(file),
                None => db = Err("知识库正被使用或无法加锁，请先退出其他窗口".into()),
            }
        }
        // Keep the original Android policy key across upgrades.
        let policy_dir = if cfg!(target_os = "android") {
            &legacy
        } else {
            &directory
        };
        let policy = policy::Policy::load(&legacy, policy_dir);
        let recovery = storage::Recovery::new(&legacy);
        if db.is_ok() {
            recovery.remember(&policy, &directory);
        }
        Self {
            db,
            policy,
            catalog: Default::default(),
            image_job: None,
            _lock: lock,
            media: Default::default(),
            folder_copies: Default::default(),
            recent: Default::default(),
            directory,
            recovery,
            folder: Default::default(),
            watcher: None,
            #[cfg(windows)]
            launching: None,
            #[cfg(any(windows, target_os = "android"))]
            sources: Default::default(),
            pdf: Default::default(),
            page: None,
            book: None,
            audit: None,
            image: vec![],
            pictures: Default::default(),
            book_pictures: Default::default(),
            original_job: None,
            book_diagram: None,
            saving_picture: None,
            diagram: None,
            search: None,
            archive_search: None,
            refresh: None,
            download: None,
            dav: None,
        }
    }

    /// Offer existing versioned siblings and the last known local library.
    pub fn nearby_libraries(&mut self) -> String {
        reply(Ok(self.recovery.discover(&self.directory)))
    }
    /// Inspect a discovered library by index before confirmation.
    pub fn inspect_library(&mut self, index: u32) -> String {
        reply(self.recovery.candidate(index as usize))
    }
    /// Choose a destination for an active library or startup recovery.
    pub fn choose_storage(&mut self) -> String {
        reply(self.recovery.choose())
    }

    /// Preview switching to the application or previous directory.
    pub fn storage_preset(&mut self, portable: bool) -> String {
        reply(self.recovery.preset(portable))
    }

    /// null while choosing, false when cancelled, or the destination to confirm.
    pub fn storage_choice(&mut self) -> String {
        reply(self.recovery.poll())
    }

    /// Accept only the last folder supplied by the Windows picker.
    pub fn confirm_storage(&mut self) -> String {
        if self.refresh.is_some() || self.dav.is_some() {
            return reply::<()>(Err("请等待刷新和备份完成".into()));
        }
        reply(self.recovery.confirm(self.db.as_ref().ok()))
    }

    /// Read one page of history, repeated misses or duplicate candidates.
    pub fn insights(&self, kind: String, page: i32) -> String {
        self.read(|db| db.insights(&kind, page))
    }
    /// Verified pre-removal snapshots retained for thirty days.
    pub fn trash_points(&self) -> String {
        reply(maintenance::trash(&self.directory))
    }
    /// Discard only the specific pre-removal snapshots confirmed in the UI.
    pub fn discard_trash(&self, ids: String) -> String {
        if self.refresh.is_some() || self.dav.is_some() {
            return reply::<()>(Err("请等待刷新和备份完成".into()));
        }
        reply(maintenance::discard_trash(&self.directory, &ids))
    }
    /// Byte estimates by local storage category.
    pub fn disk_usage(&self) -> String {
        serde_json::to_string(&maintenance::usage(&self.directory)).unwrap_or_default()
    }

    /// Actual destination of backups and exports.
    pub fn storage_path(&self) -> String {
        self.directory.to_string_lossy().into_owned()
    }

    /// List imported notes, their origins and the counts shown before removal.
    pub fn notes(&self) -> String {
        self.read(Library::notes)
    }

    /// Check one document or the entire local inventory with a read-only database handle.
    pub fn start_audit(&mut self, id: i32) -> String {
        self.audit = None;
        reply(audit::start(self, id).map(|job| self.audit = Some(job)))
    }
    /// Return results only when the check has finished.
    pub fn poll_audit(&mut self) -> String {
        reply(audit::poll(&mut self.audit))
    }
    /// Stop checking after the current file.
    pub fn cancel_audit(&mut self) {
        self.audit = None;
    }
    /// The UI can only request an existing document, never supply a shell path.
    pub fn open_note(&mut self, name: String, locate: bool) -> String {
        #[cfg(windows)]
        return reply(local_note::start(self, name, locate, false));
        #[cfg(not(windows))]
        {
            let _ = (name, locate);
            reply(Ok(false))
        }
    }
    /// Import and launch grants are device-only. Never accept paths from a backup.
    pub fn note_source(&mut self, action: String, input: String, text: String) -> String {
        if action == "folderCache" {
            return reply(
                self.db
                    .as_ref()
                    .map_err(Clone::clone)
                    .and_then(|db| self.catalog.scan(db, Some((input, text)))),
            );
        }
        if action == "folderCopy" {
            return reply(media::start_copy(self, input, text));
        }
        if action == "pollFolderCopy" {
            return reply(media::poll_copy(self));
        }
        if action == "finishFolderCopies" {
            self.folder_copies = Default::default();
            if let Ok(db) = &self.db {
                let _ = db.collect_assets();
            }
            return reply(Ok(true));
        }
        if action == "noteCatalog" {
            return self.read(Library::note_catalog);
        }
        if action == "noteSelection" {
            return self.read(|db| {
                let ids: Vec<i64> = serde_json::from_str(&input)
                    .map_err(|_| feedlearn_core::Error::InvalidDecision)?;
                db.note_selection(&ids)
            });
        }
        if action == "noteInfo" {
            return reply((|| -> Result<_, String> {
                let id = input.parse::<i64>().map_err(|_| "资料无效")?;
                self.db
                    .as_ref()
                    .map_err(Clone::clone)?
                    .note_info(id)
                    .map_err(|e| e.to_string())
            })());
        }
        if action == "originalView" {
            return reply((|| -> Result<serde_json::Value, String> {
                let id = input.parse::<i64>().map_err(|_| "卡片无效")?;
                let db = self.db.as_ref().map_err(Clone::clone)?;
                let name = db.source_name(id).map_err(|e| e.to_string())?;
                if name != text
                    || !["md", "markdown", "txt"].contains(
                        &name
                            .rsplit('.')
                            .next()
                            .unwrap_or("")
                            .to_ascii_lowercase()
                            .as_str(),
                    )
                {
                    return Err("原件无效".into());
                }
                let reader = db.scan_reader().map_err(|e| e.to_string())?;
                #[cfg(windows)]
                let path = local_note::text_path(self, &name)
                    .or_else(|| folders::approved_path(self, &name));
                #[cfg(target_os = "android")]
                let token = android::text_token(self, &name);
                let task = std::thread::Builder::new()
                    .name("original-read".into())
                    .spawn(move || {
                        #[cfg(windows)]
                        let data = path.and_then(local_note::approved_text);
                        #[cfg(target_os = "android")]
                        let data = token.and_then(|k| android::document_bytes(&k, false).ok());
                        #[cfg(not(any(windows, target_os = "android")))]
                        let data: Option<Vec<u8>> = None;
                        let live = data.and_then(|v| String::from_utf8(v).ok()).filter(|s| {
                            s.len() <= feedlearn_core::MAX_TEXT_BYTES && !s.contains('\0')
                        });
                        let value = reader
                            .document_view(id, live.as_deref())
                            .map_err(|e| e.to_string())?;
                        Ok(if value.is_null() { json!(false) } else { value })
                    })
                    .map_err(|e| e.to_string())?;
                self.original_job = Some((id, task));
                Ok(serde_json::Value::Null)
            })());
        }
        if action == "pollOriginal" {
            let Some((id, task)) = &self.original_job else {
                return reply(Ok(false));
            };
            if input != id.to_string() {
                return reply(Ok(false));
            }
            if !task.is_finished() {
                return reply(Ok(serde_json::Value::Null));
            }
            return reply(
                self.original_job
                    .take()
                    .unwrap()
                    .1
                    .join()
                    .unwrap_or_else(|_| Err("读取原件失败".into())),
            );
        }
        if action == "folderPdf" {
            return reply((|| -> Result<bool, String> {
                let reader = self
                    .db
                    .as_ref()
                    .map_err(Clone::clone)?
                    .scan_reader()
                    .map_err(|e| e.to_string())?;
                self.folder.configure(
                    reader,
                    input.parse().map_err(|_| "文件无效")?,
                    serde_json::from_str(&text).map_err(|_| "请检查页码和字数")?,
                )
            })());
        }
        if action == "sourceDiagram" {
            return reply((|| -> Result<(), String> {
                self.book_diagram = Some(
                    std::thread::Builder::new()
                        .stack_size(8 * 1024 * 1024)
                        .spawn(move || feedlearn_diagrams::render(&text))
                        .map_err(|e| e.to_string())?,
                );
                Ok(())
            })());
        }
        if action == "sourcePicture" {
            return reply((|| -> Result<(), String> {
                let id = input.parse().map_err(|_| "卡片无效")?;
                let (src, online, choose): (String, bool, bool) =
                    serde_json::from_str(&text).map_err(|_| "插图无效")?;
                let db = self.db.as_ref().map_err(Clone::clone)?;
                let root = db
                    .picture_root(id)
                    .map_err(|e| e.to_string())?
                    .filter(|(folder, _)| {
                        let path = folder.to_string_lossy();
                        #[cfg(target_os = "android")]
                        return android::tree_granted(&path);
                        #[cfg(not(target_os = "android"))]
                        return self.policy.note_roots.contains(path.as_ref())
                            || self.policy.watched.contains(path.as_ref());
                    });
                self.book_pictures.source(
                    db,
                    pictures::SourceRequest {
                        id,
                        src,
                        online,
                        limit: self.policy.bytes(),
                        root,
                        choose,
                    },
                )
            })());
        }
        if action == "bookPicture" {
            return reply((|| -> Result<(), String> {
                let (index, link, offline): (usize, Option<String>, bool) =
                    serde_json::from_str(&text).map_err(|_| "插图无效")?;
                let db = self.db.as_ref().map_err(Clone::clone)?;
                self.book_pictures.start(
                    db,
                    pictures::Request {
                        id: input.parse().map_err(|_| "卡片无效")?,
                        index,
                        pdf: self.recent.clone(),
                        limit: self.policy.bytes(),
                        choose: false,
                        link,
                        offline,
                    },
                )
            })());
        }
        if (action == "pdfPath" || action == "pdfRemember")
            && input.contains('/')
            && input.to_ascii_lowercase().ends_with(".pdf")
        {
            let path = folders::approved_path(self, &input);
            #[cfg(target_os = "android")]
            let path = path
                .map(|p| format!("saf:tree:{}", p.display()))
                .filter(|token| android::known(token).unwrap_or(false));
            #[cfg(not(target_os = "android"))]
            let path = path.map(|p| p.to_string_lossy().into_owned());
            if action == "pdfPath" {
                #[cfg(windows)]
                let explicit = local_note::source(self, &action, input, text).ok();
                #[cfg(target_os = "android")]
                let explicit = android::source(self, &action, input, text).ok();
                #[cfg(not(any(windows, target_os = "android")))]
                let explicit: Option<serde_json::Value> = None;
                return reply(Ok(explicit
                    .filter(|v| v.is_string())
                    .unwrap_or_else(|| json!(path))));
            }
            if path.as_deref() == Some(text.as_str()) {
                return reply(Ok(true));
            }
        }
        #[cfg(windows)]
        return reply(local_note::source(self, &action, input, text));
        #[cfg(target_os = "android")]
        return reply(android::source(self, &action, input, text));
        #[cfg(not(any(windows, target_os = "android")))]
        {
            let _ = (action, input, text);
            reply(Ok(false))
        }
    }
    /// Transfer only the bytes of the last user-selected import.
    pub fn take_document(&mut self) -> Vec<u8> {
        #[cfg(windows)]
        return std::mem::take(&mut self.sources.bytes);
        #[cfg(target_os = "android")]
        return self.sources.take();
        #[cfg(not(any(windows, target_os = "android")))]
        Vec::new()
    }
    /// Collect the explicit local note launch.
    pub fn poll_note(&mut self) -> String {
        #[cfg(windows)]
        return reply(local_note::poll(self));
        #[cfg(not(windows))]
        reply(Ok(false))
    }

    /// Restricted installations cannot write the framework's roaming store.
    pub fn restricted_storage(&self) -> bool {
        #[cfg(windows)]
        {
            self.recovery.is_profile() && device::low_integrity()
        }
        #[cfg(not(windows))]
        {
            false
        }
    }
    /// Read or atomically replace an app preference in the current device profile.
    pub fn device_setting(&self, key: String, write: bool, value: String) -> String {
        reply(
            self.policy
                .preference(&key, write.then_some(value.as_str())),
        )
    }
    /// Use Windows URI activation for a low-integrity desktop profile.
    /// Other hosts (including in-memory tests) use the framework's URL handler.
    pub async fn activate_web_link(this: Instance<Self>, url: String) -> Option<bool> {
        #[cfg(windows)]
        if this.with(|db| db._lock.is_some()) && device::low_integrity() {
            return Some(
                blocking(move || web::launch(url).unwrap_or(false))
                    .await
                    .unwrap_or(false),
            );
        }
        #[cfg(not(windows))]
        let _ = (this, url);
        None
    }

    /// Check our own notification icon before taking away the taskbar fallback.
    pub fn tray_available(&self) -> bool {
        #[cfg(not(windows))]
        {
            false
        }
        #[cfg(windows)]
        {
            use windows::{
                Win32::{
                    Foundation::{HWND, LPARAM},
                    UI::{
                        Shell::{NIM_MODIFY, NOTIFYICONDATAW, Shell_NotifyIconW},
                        WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId},
                    },
                },
                core::BOOL,
            };
            unsafe extern "system" fn check(hwnd: HWND, param: LPARAM) -> BOOL {
                let mut pid = 0;
                // NSH 0.10.1 registers UID 1 against its top-level window.
                unsafe {
                    GetWindowThreadProcessId(hwnd, Some(&mut pid));
                }
                if pid == std::process::id() {
                    // A no-field update checks registration even in the overflow
                    // flyout, where querying a screen rectangle can fail.
                    let icon = NOTIFYICONDATAW {
                        cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
                        hWnd: hwnd,
                        uID: 1,
                        ..Default::default()
                    };
                    if unsafe { Shell_NotifyIconW(NIM_MODIFY, &icon) }.as_bool() {
                        // EnumWindows calls synchronously while found is live.
                        unsafe {
                            *(param.0 as *mut bool) = true;
                        }
                        return BOOL(0);
                    }
                }
                BOOL(1)
            }
            let mut found = false;
            unsafe {
                let _ = EnumWindows(Some(check), LPARAM((&raw mut found) as isize));
            }
            found
        }
    }

    /// Remove the confirmed imports from the library only.
    pub fn remove_notes(&mut self, selection: String) -> String {
        self.cancel_cache();
        reply((|| -> Result<(), String> {
            let notes: Vec<feedlearn_core::NoteInfo> = serde_json::from_str(&selection)
                .map_err(|_| feedlearn_core::Error::InvalidDecision.to_string())?;
            if !self.directory.as_os_str().is_empty() {
                let current = self
                    .db
                    .as_ref()
                    .map_err(Clone::clone)?
                    .note_selection(&notes.iter().map(|n| n.id).collect::<Vec<_>>())
                    .map_err(|e| e.to_string())?;
                let by_id = current
                    .iter()
                    .map(|n| (n.id, n))
                    .collect::<std::collections::HashMap<_, _>>();
                if notes.is_empty() || notes.iter().any(|n| by_id.get(&n.id).copied() != Some(n)) {
                    return Err("资料已变化，请重新选择".into());
                }
                maintenance::run(&self.directory, "trash", "")?;
            }
            self.db
                .as_mut()
                .map_err(|e| e.clone())?
                .remove_notes(&notes)
                .map_err(|e| e.to_string())?;
            #[cfg(windows)]
            local_note::forget(self, &notes);
            #[cfg(target_os = "android")]
            android::forget(self, &notes);
            if let Ok(db) = &self.db {
                if let Ok(remaining) = db.folders() {
                    let roots: std::collections::BTreeSet<_> = notes
                        .iter()
                        .filter_map(|n| n.root.as_ref())
                        .filter(|root| !remaining.contains(root))
                        .collect();
                    if !roots.is_empty() {
                        self.watcher = None;
                        let _ = self.policy.change(|policy| {
                            for root in roots {
                                policy
                                    .watched
                                    .remove(&feedlearn_core::media::digest(root.as_bytes()));
                                policy.note_roots.remove(root);
                            }
                        });
                    }
                }
                let _ = db.collect_assets();
                let _ = db.collect_cache();
            }
            self.folder.clear();
            self.search = None;
            self.archive_search = None;
            Ok(())
        })())
    }

    /// List local subscriptions without making requests.
    pub fn subscriptions(&self) -> String {
        self.read(Library::subscriptions)
    }

    /// Add one URL locally. A fetch requires a separate explicit request.
    pub fn subscribe(&mut self, url: String) -> String {
        reply(
            self.db
                .as_mut()
                .map_err(|e| e.clone())
                .and_then(|db| db.subscribe(&url).map_err(|e| e.to_string())),
        )
    }

    /// Store field mapping for only the selected feed. JSON null restores automatic parsing.
    pub fn set_feed_rules(&mut self, id: i32, rules: String) -> String {
        let result = (|| -> Result<(), String> {
            let fields: Option<feedlearn_core::feeds::ParseRules> = serde_json::from_str(&rules)
                .map_err(|_| feedlearn_core::Error::FeedRules.to_string())?;
            self.db
                .as_mut()
                .map_err(|e| e.clone())?
                .set_feed_rules(id.into(), fields.as_ref())
                .map_err(|e| e.to_string())
        })();
        reply(result)
    }

    /// Stop or restore future refreshes while retaining offline content.
    pub fn set_subscription(&mut self, id: i32, enabled: bool) -> String {
        reply(self.db.as_mut().map_err(|e| e.clone()).and_then(|db| {
            db.set_subscription(id.into(), enabled)
                .map_err(|e| e.to_string())
        }))
    }

    /// Return minutes between checks. Zero means manual refresh only.
    pub fn refresh_interval(&self) -> String {
        if self.policy.auto {
            self.read(Library::refresh_interval)
        } else {
            reply(Ok(0))
        }
    }

    /// Persist the chosen automatic check interval.
    pub fn set_refresh_interval(&mut self, minutes: u32) -> String {
        if let Err(e) = self.policy.change(|p| p.auto = minutes > 0) {
            return reply::<()>(Err(e));
        }
        reply(
            self.db
                .as_mut()
                .map_err(|e| e.clone())
                .and_then(|db| db.set_refresh_interval(minutes).map_err(|e| e.to_string())),
        )
    }

    /// Number of marked articles affected by removal.
    pub fn kept_articles(&self, id: i32) -> String {
        self.read(|db| db.kept_articles(id.into()))
    }
    /// Store explicitly supplied plain text without a file permission.
    pub fn collect_text(&mut self, text: String) -> String {
        reply(
            self.db
                .as_mut()
                .map_err(|e| e.clone())
                .and_then(|db| db.collect_text(&text).map_err(|e| e.to_string())),
        )
    }
    /// Most recent committed notes, excluding metadata-only updates.
    pub fn import_changes(&self) -> String {
        self.read(Library::import_changes)
    }
    /// Remove a feed, optionally moving the marked articles into local storage.
    pub fn unsubscribe(&mut self, id: i32, keep: bool) -> String {
        self.cancel_cache();
        if self.refresh.is_some() {
            return reply::<()>(Err("请先停止刷新".into()));
        }
        reply(self.db.as_mut().map_err(|e| e.clone()).and_then(|db| {
            let key = db.feed_token(id.into()).map_err(|e| e.to_string())?;
            db.remove_subscription(id.into(), keep)
                .map_err(|e| e.to_string())?;
            if self.policy.hosts.remove(&key) {
                let _ = self.policy.persist();
            }
            let _ = db.collect_cache();
            let _ = db.collect_assets();
            Ok(())
        }))
    }

    /// Positive id for one source, zero for all, -1 for scheduled checks only.
    pub fn start_refresh(&mut self, id: i32) -> String {
        reply((|| -> Result<bool, String> {
            if self.refresh.is_some() {
                return Err("刷新任务正在运行".into());
            }
            let db = self.db.as_ref().map_err(Clone::clone)?;
            let mut jobs = if id == -1 {
                db.due_requests()
            } else {
                db.refresh_requests((id != 0).then_some(id.into()))
            }
            .map_err(|e| e.to_string())?;
            // Explicitly refreshing one source also reparses unchanged HTML after upgrades.
            if id > 0 {
                for job in &mut jobs {
                    job.etag = None;
                    job.modified = None;
                }
            }
            if jobs.is_empty() && id == -1 {
                return Ok(false);
            }
            let images = jobs
                .iter()
                .filter(|r| {
                    db.feed_token(r.id)
                        .is_ok_and(|k| self.policy.hosts.contains(&k))
                })
                .map(|r| r.id)
                .collect();
            self.refresh = Some(refresh::Refresh::start(
                jobs,
                images,
                db.store().ok(),
                self.policy.bytes(),
            )?);
            Ok(true)
        })())
    }

    /// Commit at most one completed download and return aggregate progress.
    pub fn poll_refresh(&mut self) -> String {
        let result = (|| {
            let db = self.db.as_mut().map_err(|e| e.clone())?;
            self.refresh.as_mut().ok_or("刷新任务不存在")?.poll(db)
        })();
        if !matches!(&result,Ok(p) if p.completed<p.total) {
            self.refresh = None;
        }
        reply(result)
    }

    /// Do not commit outstanding downloads or request further sources.
    pub fn stop_refresh(&mut self) {
        self.refresh = None;
    }

    /// Freeze an ordered sequence of visible card IDs for this session.
    pub fn stream_ids(&self, mixed: bool) -> String {
        self.read(|db| db.stream_ids(mixed))
    }

    /// Article slots per ten cards in mixed reading.
    pub fn article_quota(&self) -> String {
        self.read(Library::article_quota)
    }
    /// Save the article quota for future mixed sessions.
    pub fn set_article_quota(&self, count: i32) -> String {
        self.read(|db| {
            db.set_article_quota(count.try_into().map_err(|_| feedlearn_core::Error::Quota)?)
        })
    }

    /// Avoid loading full text on ordinary cards.
    pub fn has_figures(&self, id: i32) -> bool {
        self.db
            .as_ref()
            .is_ok_and(|db| db.has_figures(id.into()).unwrap_or(false))
    }
    /// Serialize layout jobs. A later card waits for the previous worker to drain.
    pub fn start_diagram(&mut self, code: String) -> bool {
        if self.diagram.as_ref().is_some_and(|job| !job.is_finished()) {
            return false;
        }
        self.diagram = std::thread::Builder::new()
            .name("diagram".into())
            .stack_size(8 * 1024 * 1024)
            .spawn(move || feedlearn_diagrams::render(&code))
            .ok();
        true
    }

    /// Return null while rendering, false for unsupported input or worker failure.
    pub fn poll_diagram(&mut self) -> String {
        if self.diagram.as_ref().is_some_and(|job| !job.is_finished()) {
            return reply(Ok(serde_json::Value::Null));
        }
        let diagram = self
            .diagram
            .take()
            .and_then(|job| job.join().ok().flatten());
        reply(Ok(diagram.map_or(json!(false), |d| json!(d))))
    }

    /// Serialized offline media for the continuous viewport, independent of the active card.
    pub fn book_media(&mut self, id: i32, index: u32) -> String {
        reply(self.db.as_ref().map_err(Clone::clone).and_then(|db| {
            let blocks = db.media_blocks(id.into()).map_err(|e| e.to_string())?;
            if let Some(feedlearn_core::pictures::Block::Diagram { mermaid }) =
                blocks.get(index as usize)
            {
                let code = mermaid.clone();
                self.book_diagram = Some(
                    std::thread::Builder::new()
                        .stack_size(8 * 1024 * 1024)
                        .spawn(move || feedlearn_diagrams::render(&code))
                        .map_err(|_| "无法渲染图表")?,
                );
                return Ok(());
            }
            self.book_pictures.start(
                db,
                pictures::Request {
                    id: id.into(),
                    index: index as usize,
                    pdf: self.recent.clone(),
                    limit: self.policy.bytes(),
                    choose: false,
                    link: None,
                    offline: true,
                },
            )
        }))
    }
    /// Return metadata for an offline image, or an inline diagram.
    pub fn poll_book_media(&mut self) -> String {
        if let Some(work) = self.book_diagram.as_ref() {
            if !work.is_finished() {
                return reply(Ok(serde_json::Value::Null));
            }
            let value = self
                .book_diagram
                .take()
                .and_then(|j| j.join().ok().flatten());
            return reply(Ok(value.map_or(json!(false), |d| json!(d))));
        }
        reply(self.book_pictures.poll())
    }
    /// Consume the current illustration.
    pub fn take_book_media(&mut self) -> Vec<u8> {
        self.book_pictures.take()
    }
    /// Drop the viewport media queue.
    pub fn close_book_media(&mut self) {
        self.book_pictures.cancel();
        self.book_diagram = None;
    }
    /// Compare a pending draft with other active note bodies, without granting access.
    pub fn equivalent_sources(&self) -> String {
        self.read(Library::equivalent_sources)
    }
    /// Only annotation IDs needed for update preview counts.
    pub fn annotated_ids(&self, name: String) -> String {
        self.read(|db| db.annotated_ids(&name))
    }
    /// Split Markdown into static text, alerts, diagrams and authorized image spans.
    pub fn picture_blocks(&self, id: i32, article_preview: bool) -> String {
        self.read(|db| {
            let store = db.store().ok();
            let mut parts = db.media_blocks(id.into())?;
            if article_preview {
                // Retain the original indices for the image authorization checks.
                parts.truncate(3);
                let mut remaining = 800;
                let mut count = 0;
                for part in &mut parts {
                    if let feedlearn_core::pictures::Block::Text { text } = part {
                        if let Some((end, _)) = text.char_indices().nth(remaining) {
                            text.truncate(end);
                        }
                        remaining -= text.chars().count();
                    }
                    count += 1;
                    if remaining == 0 {
                        break;
                    }
                }
                parts.truncate(count);
            }
            let mut blocks = json!(parts);
            for b in blocks.as_array_mut().unwrap() {
                if let Some(src) = b["src"].as_str().map(str::to_owned) {
                    b["saved"] = json!(
                        db.copied(id.into(), &src)?.is_some()
                            || (media::crop(&src).is_some()
                                && db
                                    .copied(id.into(), feedlearn_core::media::PDF_ORIGINAL)?
                                    .is_some())
                    );
                    b["cached"] = json!(
                        b["host"].is_string() && store.as_ref().is_some_and(|s| s.has_cache(&src))
                    );
                    b["pdf"] = json!(media::crop(&src).is_some());
                }
            }
            Ok(blocks)
        })
    }
    /// Check actual cache residency after a download or eviction.
    pub fn is_cached(&self, id: i32, index: u32) -> bool {
        let Ok(db) = &self.db else { return false };
        let Ok(blocks) = db.media_blocks(id.into()) else {
            return false;
        };
        matches!(blocks.get(index as usize),Some(feedlearn_core::pictures::Block::Picture{src,..}) if db.store().is_ok_and(|s|s.has_cache(src)))
    }
    /// Resolve a card image locally unless the reader explicitly permits a download.
    pub fn load_picture(
        &mut self,
        id: i32,
        index: u32,
        choose: bool,
        link: String,
        offline: bool,
    ) -> String {
        reply(self.db.as_ref().map_err(Clone::clone).and_then(|db| {
            self.pictures.start(
                db,
                pictures::Request {
                    id: id.into(),
                    index: index as usize,
                    pdf: self.recent.clone(),
                    limit: self.policy.bytes(),
                    choose,
                    link: (!link.is_empty()).then_some(link),
                    offline,
                },
            )
        }))
    }
    /// Keep a validated cached image with its card.
    pub fn pin_picture(&self, id: i32, index: u32) -> String {
        self.read(|db| {
            let Some(feedlearn_core::pictures::Block::Picture { src, .. }) =
                db.media_blocks(id.into())?.into_iter().nth(index as usize)
            else {
                return Err(feedlearn_core::Error::Stale);
            };
            let data = if self.pictures.current.as_ref() == Some(&(i64::from(id), src.clone()))
                && !self.pictures.last.is_empty()
            {
                self.pictures.last.clone()
            } else {
                media::cached(&db.store()?, &src).ok_or(feedlearn_core::Error::Stale)?
            };
            db.pin(id.into(), &src, &data)
        })
    }
    /// Snapshot active image references for one managed note.
    pub fn note_images(&mut self, id: i32) -> String {
        reply(
            self.db
                .as_ref()
                .map_err(Clone::clone)
                .and_then(|db| self.media.manage(db, id.into())),
        )
    }
    /// Supply a user-selected PDF to check against the saved fingerprint.
    pub fn image_original(&mut self, bytes: Vec<u8>) {
        if self.media.managed.is_some() {
            self.media.original = Some(media::Original::File(std::sync::Arc::new(bytes)));
        }
    }
    /// A device-only path, validated by the same reader as the original page.
    pub fn image_linked(&mut self, path: String) -> bool {
        if self.media.managed.is_none() || page::check_local(std::path::Path::new(&path)).is_err() {
            return false;
        }
        self.media.original = Some(media::Original::Linked(path.into()));
        true
    }
    /// Update image associations only if the active note is still unchanged.
    pub fn commit_images(&mut self) -> String {
        reply((|| -> Result<(), String> {
            let db = self.db.as_mut().map_err(|e| e.clone())?;
            let note = self.media.managed.as_ref().ok_or("请重新选择笔记")?;
            self.media.publish(db)?;
            db.switch_note_images(note, self.media.plan.save, &self.media.plan.copies)
                .map_err(|e| e.to_string())?;
            self.media = Default::default();
            let _ = db.collect_assets();
            Ok(())
        })())
    }
    /// List image sources for the current draft without network access.
    pub fn media_preview(&mut self, name: String) -> String {
        reply(
            self.db
                .as_ref()
                .map_err(Clone::clone)
                .and_then(|db| self.media.preview(db, &name, &self.pdf)),
        )
    }
    /// Stage authorized image copies in the background.
    pub fn prepare_images(&mut self, remote: bool) -> String {
        reply(
            self.db
                .as_ref()
                .map_err(Clone::clone)
                .and_then(|db| self.media.start(db, &self.pdf, remote)),
        )
    }
    /// Start copying the images for the selected scanned files.
    pub fn prepare_folder_images(&mut self, indices: String) -> String {
        reply((|| -> Result<(), String> {
            let db = self.db.as_ref().map_err(Clone::clone)?;
            let scan = self.folder.ready.as_ref().ok_or("请重新扫描")?;
            let selected = serde_json::from_str(&indices).map_err(|_| "文件选择无效")?;
            self.media.start_folder(db, scan, selected)
        })())
    }
    /// Return progress while staging, then individual failures.
    pub fn poll_images(&mut self) -> String {
        reply(self.media.poll())
    }
    /// Keep references only on the next import.
    pub fn link_images(&mut self) {
        self.media.plan.save = false;
        self.media.plan.copies.clear();
    }
    /// Read or change the per-device feed image preference.
    pub fn cache_policy(&mut self, id: i32, change: i32) -> String {
        reply((|| -> Result<bool, String> {
            let key = self
                .db
                .as_ref()
                .map_err(Clone::clone)?
                .feed_token(id.into())
                .map_err(|e| e.to_string())?;
            if change >= 0 {
                self.policy.change(|p| {
                    if change == 1 {
                        p.hosts.insert(key.clone());
                    } else {
                        p.hosts.remove(&key);
                    }
                })?;
            }
            Ok(self.policy.hosts.contains(&key))
        })())
    }
    /// Local consent. Full text -1/0/1, card previews -2/2/3 (read/off/on).
    /// Existing automatic mode covers both surfaces until independently configured.
    pub fn auto_images(&mut self, change: i32) -> String {
        if matches!(change, -2 | 2 | 3) {
            if change != -2
                && let Err(e) = self.policy.change(|p| p.preview_images = Some(change == 3))
            {
                return reply::<bool>(Err(e));
            }
            return reply(Ok(self
                .policy
                .preview_images
                .unwrap_or(self.policy.load_images)));
        }
        if matches!(change, 0 | 1)
            && let Err(e) = self.policy.change(|p| {
                p.preview_images.get_or_insert(p.load_images);
                p.load_images = change == 1;
            })
        {
            return reply::<bool>(Err(e));
        }
        reply(Ok(self.policy.load_images))
    }
    /// Enumerate active articles, notes and folders on a read-only connection.
    pub fn scan_cache(&mut self) -> String {
        reply(
            self.db
                .as_ref()
                .map_err(Clone::clone)
                .and_then(|db| self.catalog.start(db)),
        )
    }
    /// Return scope labels and unique image counts, or null while scanning.
    pub fn cache_targets(&mut self) -> String {
        reply(self.catalog.poll())
    }
    /// Release the catalog without interrupting a running download.
    pub fn release_targets(&mut self) {
        self.catalog = Default::default();
    }
    /// Cache the selected scope from the current catalog.
    pub fn start_cache(&mut self, index: u32, mode: String) -> String {
        reply((|| -> Result<bool, String> {
            if let Some(job) = &self.image_job {
                job.cancel();
            }
            let store = self
                .db
                .as_ref()
                .map_err(Clone::clone)?
                .store()
                .map_err(|e| e.to_string())?;
            self.image_job = Some(self.catalog.run(
                index as usize,
                store,
                self.policy.bytes(),
                &mode,
                self.image_job.as_ref(),
            )?);
            Ok(true)
        })())
    }
    /// Progress and up to ten failed locations with query parameters removed.
    pub fn poll_cache(&mut self) -> String {
        reply(
            self.image_job
                .as_mut()
                .ok_or_else(|| "图片缓存已停止".to_owned())
                .and_then(cache::Job::poll),
        )
    }
    /// Stop queueing downloads and discard unfinished results.
    pub fn cancel_cache(&self) {
        if let Some(job) = &self.image_job {
            job.cancel();
        }
    }
    /// Clear downloaded images without changing the budget or offline copies.
    pub fn clear_image_cache(&self) -> String {
        self.cancel_cache();
        self.read(|db| db.store()?.trim(0))
    }
    /// -1 reads the current budget. Zero means unlimited, positive values are MiB.
    pub fn image_usage(&mut self, limit: i32) -> String {
        if limit >= 0 {
            self.cancel_cache();
        }
        reply((|| -> Result<_, String> {
            let db = self.db.as_ref().map_err(Clone::clone)?;
            let store = db.store().map_err(|e| e.to_string())?;
            if limit >= 0 {
                self.policy.change(|p| p.limit = limit as u32)?;
                store.trim(self.policy.bytes()).map_err(|e| e.to_string())?;
            }
            let [saved, cached] = store.usage().map_err(|e| e.to_string())?;
            Ok(json!({"saved":saved,"cached":cached,"limit":self.policy.limit}))
        })())
    }
    /// Retrieve validated image dimensions when the worker completes.
    pub fn poll_picture(&mut self) -> String {
        reply(self.pictures.poll())
    }
    /// Consume the image bytes once.
    pub fn take_picture(&mut self) -> Vec<u8> {
        self.pictures.take()
    }
    /// Discard an outstanding load and its result.
    pub fn cancel_picture(&mut self) {
        self.pictures.cancel()
    }

    /// System notifications receive public task categories and numeric progress only.
    pub fn phone_tasks(&self, payload: String) -> bool {
        #[cfg(target_os = "android")]
        {
            let value = if payload.is_empty() {
                json!({"op":"taskTap"})
            } else {
                let Ok(mut data) = serde_json::from_str::<serde_json::Value>(&payload) else {
                    return false;
                };
                if !data.is_object() {
                    return false;
                }
                data["op"] = json!("progress");
                data
            };
            android::call(value, &[]).is_ok_and(|bytes| bytes.first() == Some(&1))
        }
        #[cfg(not(target_os = "android"))]
        {
            let _ = payload;
            false
        }
    }

    /// Only a system picker can choose the destination. Never accept a path from markup.
    pub fn save_picture(&mut self, bytes: Vec<u8>) -> String {
        if self.saving_picture.is_some() {
            return reply::<()>(Err("正在保存图片".into()));
        }
        self.saving_picture = Some(std::thread::spawn(move || pictures::save(&bytes)));
        reply(Ok(()))
    }
    /// None while the picker is open, false if cancelled.
    pub fn poll_saved_picture(&mut self) -> String {
        if self
            .saving_picture
            .as_ref()
            .is_some_and(|job| !job.is_finished())
        {
            return reply(Ok(serde_json::Value::Null));
        }
        reply(
            self.saving_picture
                .take()
                .and_then(|job| job.join().ok())
                .unwrap_or_else(|| Err("未能保存图片".into())),
        )
    }

    /// Validate a manually chosen replacement image before displaying it.
    pub fn inspect_picture(&self, bytes: Vec<u8>) -> String {
        reply(pictures::metadata(&bytes))
    }

    /// Check whether the active card references an immutable library PDF.
    pub fn has_pdf_copy(&self, id: i32) -> bool {
        self.db.as_ref().is_ok_and(|db| {
            db.copied(id.into(), feedlearn_core::media::PDF_ORIGINAL)
                .is_ok_and(|v| v.is_some())
        })
    }

    /// Read the library snapshot on a worker without sending PDF bytes to the UI.
    pub fn stored_page(&mut self, id: i32, offset: i32, phrase: String) -> String {
        self.cancel_page();
        reply((|| -> Result<(), String> {
            let db = self.db.as_ref().map_err(Clone::clone)?;
            let (trail, _) = db.pdf_card(id.into()).map_err(|e| e.to_string())?;
            let hash = db
                .copied(id.into(), feedlearn_core::media::PDF_ORIGINAL)
                .map_err(|e| e.to_string())?
                .ok_or("未找到 PDF 副本")?;
            let store = db.store().map_err(|e| e.to_string())?;
            self.page = Some(page::stored(store, hash, trail, offset, phrase)?);
            Ok(())
        })())
    }

    /// Verify a source PDF against the selected card and render its original page.
    pub fn start_page(&mut self, id: i32, bytes: Vec<u8>, offset: i32, phrase: String) -> String {
        self.cancel_page();
        reply((|| -> Result<(), String> {
            let db = self.db.as_ref().map_err(Clone::clone)?;
            let (trail, body) = db.pdf_card(id.into()).map_err(|e| e.to_string())?;
            self.page = Some(page::start(
                bytes,
                None,
                trail,
                body,
                offset,
                db.fingerprint(id.into()).map_err(|e| e.to_string())?,
                phrase,
            )?);
            Ok(())
        })())
    }
    /// Verify a device-only PDF association. An empty path explicitly opens the native picker.
    pub fn linked_page(&mut self, id: i32, path: String, offset: i32, phrase: String) -> String {
        self.cancel_page();
        reply((|| -> Result<(), String> {
            let name = self
                .db
                .as_ref()
                .map_err(Clone::clone)?
                .source_name(id.into())
                .map_err(|e| e.to_string())?;
            let trusted = !path.is_empty()
                && serde_json::from_str::<serde_json::Value>(&self.note_source(
                    "pdfPath".into(),
                    name,
                    String::new(),
                ))
                .ok()
                .is_some_and(|v| v["value"].as_str() == Some(path.as_str()));
            let db = self.db.as_ref().map_err(Clone::clone)?;
            let (trail, body) = db.pdf_card(id.into()).map_err(|e| e.to_string())?;
            self.page = Some(page::start(
                vec![],
                Some((path, trusted)),
                trail,
                body,
                offset,
                db.fingerprint(id.into()).map_err(|e| e.to_string())?,
                phrase,
            )?);
            Ok(())
        })())
    }

    /// Report whether the page image is ready to collect.
    pub fn poll_page(&mut self) -> String {
        reply((|| -> Result<serde_json::Value, String> {
            if !self.page.as_ref().ok_or("原页预览已关闭")?.is_finished() {
                return Ok(serde_json::Value::Null);
            }
            let (image, link, book) = self
                .page
                .take()
                .unwrap()
                .join()
                .map_err(|_| "无法显示原页")??;
            if image.is_empty() {
                return Ok(json!(false));
            }
            #[cfg(windows)]
            {
                self.sources.verified_pdf = link.as_ref().map(PathBuf::from);
            }
            #[cfg(target_os = "android")]
            {
                self.sources.verified = android::Grant(link.clone().unwrap_or_default());
            }
            self.image = image;
            let result = json!({"path":link,"changed":book.as_ref().is_some_and(|b|b.changed),"pages":book.as_ref().map(|b|b.pages),"page":book.as_ref().map(|b|b.page),"chapters":book.as_ref().map(|b|b.chapters.as_ref())});
            self.book = book;
            Ok(result)
        })())
    }
    /// Consume the rendered PNG for the current preview.
    pub fn take_page(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.image)
    }
    /// Render a physical page of the verified document.
    pub fn book_page(&mut self, number: i32) -> String {
        reply((|| -> Result<(), String> {
            if self.page.is_some() {
                return Err("正在读取页面".into());
            }
            self.page = Some(page::leaf(
                self.book.clone().ok_or("原页预览已关闭")?,
                number,
            )?);
            Ok(())
        })())
    }
    /// Release a prefetch without evicting the open book.
    pub fn cancel_leaf(&mut self) {
        self.page = None;
        self.image.clear();
    }
    /// Drop any pending or rendered page.
    pub fn cancel_page(&mut self) {
        self.book = None;
        #[cfg(target_os = "android")]
        {
            self.sources.verified = android::Grant::default();
        }
        #[cfg(windows)]
        {
            self.sources.verified_pdf = None;
        }
        self.page = None;
        self.image.clear()
    }

    /// Return the stored web link only on explicit detail navigation.
    pub fn article_link(&self, id: i32) -> String {
        self.read(|db| db.article_link(id.into()))
    }

    /// Start a new literal search, replacing any prior worker.
    pub fn begin_search(&mut self, query: String, scope: String) -> String {
        self.search = None;
        reply(
            self.db
                .as_ref()
                .map_err(Clone::clone)
                .and_then(|db| db.scan_reader().map_err(|e| e.to_string()))
                .and_then(|reader| search::Search::start(reader, query, scope))
                .map(|worker| {
                    self.search = Some(worker);
                    true
                }),
        )
    }

    /// Request a zero-based page in the current result set.
    pub fn search_page(&self, page: i32) -> String {
        reply(
            self.search
                .as_ref()
                .ok_or_else(|| "请重新搜索".to_owned())
                .and_then(|worker| worker.request(page as usize)),
        )
    }

    /// Return a page or null while the worker is busy.
    pub fn poll_search(&self) -> String {
        reply(
            self.search
                .as_ref()
                .ok_or_else(|| "请重新搜索".to_owned())
                .and_then(search::Search::poll),
        )
    }

    /// Interrupt the active search and discard its results.
    pub fn cancel_search(&mut self) {
        self.search = None;
    }

    /// Build a new weighted review session with display reasons.
    pub fn recommendations(&self, scope: String) -> String {
        let now = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default();
        self.read(|db| db.review_order(now.as_secs() as i64, now.as_nanos() as u64, &scope))
    }

    /// Estimate the next three review intervals in seconds without changing the library.
    pub fn review_delays(&self, card: i32) -> String {
        let now = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64;
        self.read(|db| db.review_delays(card.into(), now))
    }

    /// Revert the last grade in this open library, including its daily counters.
    pub fn undo_review(&mut self, card: i32) -> String {
        reply(
            self.db
                .as_mut()
                .map_err(|e| e.clone())
                .and_then(|db| db.undo_review(card.into()).map_err(|e| e.to_string())),
        )
    }

    /// Store a recall decision and return the delay until the next review.
    pub fn rate_card(&mut self, card: i32, rating: i32, day: String) -> String {
        let now = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64;
        reply(self.db.as_mut().map_err(|e| e.clone()).and_then(|db| {
            db.record_review(
                i64::from(card),
                u8::try_from(rating).unwrap_or(u8::MAX),
                &day,
                now,
            )
            .map_err(|e| e.to_string())
        }))
    }

    /// Aggregate statistics without transmitting annotations or document text.
    pub fn dashboard(&self, day: String) -> String {
        let now = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64;
        self.read(|db| db.dashboard(&day, now))
    }

    /// List available colored tags without loading all annotations.
    pub fn card_tags(&self) -> String {
        self.read(|db| db.tags())
    }

    /// Return related card IDs for tags, old backlinks and bounded local searches.
    pub fn related_cards(&self, card: i32, terms: String) -> String {
        self.read(|db| {
            let terms: Vec<String> =
                serde_json::from_str(&terms).map_err(|_| feedlearn_core::Error::InvalidDecision)?;
            db.related_cards(i64::from(card), &terms)
        })
    }

    /// Read label assignments and optionally the IDs of marked cards, without any note text.
    pub fn management_index(&self, include_marked: bool) -> String {
        self.read(|db| db.management_index(include_marked))
    }

    /// List only the currently favorited card IDs that have written notes.
    pub fn favorites_with_memos(&self) -> String {
        self.read(Library::favorites_with_memos)
    }

    /// Read excerpts and labels without aggregating reading history.
    pub fn excerpt_index(&self) -> String {
        self.read(Library::excerpt_index)
    }

    /// Read card annotations and tags, or the complete study index if card is zero.
    pub fn study_index(&self, day: String, card: i32) -> String {
        self.read(|db| db.study_index(&day, i64::from(card)))
    }
    /// Apply one validated study operation in a transaction.
    pub fn study_change(&mut self, command: String) -> String {
        reply(self.db.as_mut().map_err(|e| e.clone()).and_then(|db| {
            let change = serde_json::from_str(&command).map_err(|_| "无效的学习操作".to_owned())?;
            db.study_change(change).map_err(|e| e.to_string())
        }))
    }

    /// List device-authorized roots still linked in this library.
    pub fn watched_roots(&self) -> String {
        reply(
            self.db
                .as_ref()
                .map_err(Clone::clone)
                .and_then(|db| watch::allowed(db, &self.policy.watched)),
        )
    }
    /// Toggle background read-only checks for an existing imported root.
    pub fn watch_root(&mut self, root: String, enabled: bool) -> String {
        reply((|| -> Result<(), String> {
            let db = self.db.as_ref().map_err(Clone::clone)?;
            if !db.folders().map_err(|e| e.to_string())?.contains(&root) {
                return Err("请重新扫描".into());
            }
            let key = feedlearn_core::media::digest(root.as_bytes());
            self.policy.change(|p| {
                if enabled {
                    p.watched.insert(key);
                } else {
                    p.watched.remove(&key);
                }
            })?;
            self.cancel_watch();
            Ok(())
        })())
    }
    /// Scan the authorized set in the background without staging an import.
    pub fn start_watch(&mut self) -> String {
        self.cancel_watch();
        reply(
            self.db
                .as_ref()
                .map_err(Clone::clone)
                .and_then(|db| watch::Watch::start(db, &self.policy.watched))
                .map(|job| {
                    self.watcher = job;
                    self.watcher.is_some()
                }),
        )
    }
    /// Retrieve changed counts once the worker completes.
    pub fn poll_watch(&mut self) -> String {
        reply(watch::Watch::poll(&mut self.watcher))
    }
    /// Stop a pending check before a manual scan or library change.
    pub fn cancel_watch(&mut self) {
        if let Some(job) = self.watcher.take() {
            job.cancel();
        }
    }
    /// List previously confirmed folder roots.
    pub fn folders(&self) -> String {
        self.read(Library::folders)
    }

    /// Only the native picker can supply the new root for a repair.
    pub fn relocate_folder(&mut self, old: String) -> String {
        reply((|| -> Result<bool, String> {
            let db = self.db.as_ref().map_err(Clone::clone)?;
            if !db.folders().map_err(|e| e.to_string())?.contains(&old) {
                return Err("请重新选择已导入的文件夹".into());
            }
            self.folder.start(
                db.scan_reader().map_err(|e| e.to_string())?,
                String::new(),
                Some(old),
            )
        })())
    }

    /// Scan an absolute path, or open the native directory picker for an empty path.
    pub fn scan_folder(&mut self, path: String) -> String {
        reply(
            self.db
                .as_ref()
                .map_err(Clone::clone)
                .and_then(|db| db.scan_reader().map_err(|e| e.to_string()))
                .and_then(|reader| self.folder.start(reader, path, None)),
        )
    }

    /// Return null while discovering, counts while inspecting, false on cancel or the preview.
    pub fn poll_folder(&mut self) -> String {
        self.folder.poll()
    }

    /// Cancel a scan or discard a completed preview.
    pub fn cancel_folder(&mut self) {
        // A background scan can coexist with another document's media preview.
        // Folder image preparation is only possible once the scan is ready.
        if self.folder.ready.is_some() {
            self.media = Default::default();
        }
        self.folder.clear();
    }

    /// Open a changed document through the existing conflict review UI.
    pub fn folder_draft(&self, index: i32) -> String {
        self.read(|db| {
            db.folder_draft(
                self.folder
                    .ready
                    .as_ref()
                    .ok_or(feedlearn_core::Error::Stale)?,
                index as usize,
            )
        })
    }

    /// Only selections are accepted from the UI, never paths or source identities.
    pub fn apply_folder(&mut self, choices: String) -> String {
        let result = (|| -> Result<i64, String> {
            let selected: Vec<feedlearn_core::FolderChoice> =
                serde_json::from_str(&choices).map_err(|_| "文件选择无效")?;
            let scan = self.folder.ready.as_ref().ok_or("请重新扫描")?;
            let saves: std::collections::HashSet<_> =
                serde_json::from_str::<Vec<serde_json::Value>>(&choices)
                    .map_err(|_| "文件选择无效")?
                    .iter()
                    .zip(&selected)
                    .filter(|(v, _)| v["save"] == true)
                    .map(|(_, v)| v.index)
                    .collect();
            if saves.is_empty() {
                self.media = Default::default();
            }
            let db = self.db.as_mut().map_err(|e| e.clone())?;
            self.media.publish(db)?;
            let id = db
                .apply_prepared_folder(scan, &selected, &saves, &self.media.folders)
                .map_err(|e| e.to_string())?;
            #[cfg(windows)]
            if !self.policy.note_roots.contains(&scan.root) {
                let _ = self.policy.change(|p| {
                    p.note_roots.insert(scan.root.clone());
                });
            }
            self.media = Default::default();
            self.folder.clear();
            if let Ok(db) = &self.db {
                let _ = db.collect_assets();
            }
            Ok(id)
        })();
        reply(result)
    }

    /// Read collection dates for saved and later cards.
    pub fn flag_dates(&self) -> String {
        self.read(Library::flag_dates)
    }
    /// Read the portable bookshelf layout.
    pub fn shelf_layout(&self) -> String {
        self.read(Library::shelf_layout)
    }
    /// Save the portable bookshelf layout.
    pub fn save_layout(&mut self, value: String) -> String {
        reply(
            self.db
                .as_mut()
                .map_err(|e| e.clone())
                .and_then(|db| db.save_layout(&value).map_err(|e| e.to_string())),
        )
    }
    /// Read the last shared full-text position.
    pub fn progress_for(&self, id: i32) -> String {
        self.read(|db| db.progress_for(id.into()))
    }
    /// Store the current page and scroll offset in a single transaction.
    pub fn save_progress(&mut self, id: i32, hash: i32, pct: i32, page: i32) -> String {
        reply(self.db.as_mut().map_err(|e| e.clone()).and_then(|db| {
            db.save_progress(id.into(), hash, pct, page)
                .map_err(|e| e.to_string())
        }))
    }
    /// Read the last scroll anchor for the current document.
    pub fn anchor(&self) -> String {
        self.read(Library::anchor)
    }
    /// Publish an explicitly enabled reading position.
    pub fn save_anchor(&mut self, id: i32, hash: i32, percent: i32) -> String {
        reply(self.db.as_mut().map_err(|e| e.clone()).and_then(|db| {
            db.save_anchor(id.into(), hash, percent)
                .map_err(|e| e.to_string())
        }))
    }

    /// Read card metadata without the summaries of cards not yet opened.
    pub fn index(&self) -> String {
        self.read(Library::index)
    }

    /// Get transient local hints for the shuffle queue.
    pub fn reading_hints(&self, after: i32, limit: i32) -> String {
        self.read(|db| db.reading_hints(after.into(), limit))
    }
    /// Read document metadata and manual checks without recording a visit.
    pub fn note_context(&self, id: i32) -> String {
        self.read(|db| db.note_context(id.into()))
    }

    /// Query only a previously authorized source, on demand.
    pub fn source_modified(&self, name: String) -> String {
        #[cfg(windows)]
        let time = local_note::modified(self, &name);
        #[cfg(not(windows))]
        let time = {
            let _ = name;
            None::<u64>
        };
        reply(Ok(time))
    }

    /// Mark a selected passage or clear its pending verification.
    pub fn check_passage(
        &self,
        id: i32,
        revision: i32,
        block: String,
        offset: i32,
        quote: String,
        remove: bool,
    ) -> String {
        self.read(|db| {
            db.check_passage(
                id.into(),
                revision.into(),
                &block,
                offset.into(),
                &quote,
                remove,
            )
        })
    }

    /// Fetch the display summary for one active card.
    pub fn summary(&self, id: i32) -> String {
        self.read(|db| db.summary(id.into()))
    }

    /// Fetch the original body only for the selected card.
    pub fn detail(&self, id: i32) -> String {
        self.read(|db| db.detail(id.into()))
    }

    /// Start extracting a user-picked binary PDF off the window thread.
    pub fn start_pdf(&mut self, name: String, bytes: Vec<u8>) -> String {
        reply((|| -> Result<(), String> {
            self.discard_preview();
            let rules = self
                .db
                .as_ref()
                .map_err(Clone::clone)?
                .pdf_rules(&name)
                .map_err(|e| e.to_string())?;
            self.pdf.start(name, bytes, rules)
        })())
    }

    /// Rebuild a preview with new page and splitting options.
    pub fn configure_pdf(&mut self, rules: String) -> String {
        reply((|| -> Result<(), String> {
            let options = serde_json::from_str(&rules).map_err(|_| "切分设置无效")?;
            self.pdf.configure(options)?;
            if let Ok(db) = &self.db {
                db.discard_preview()
            }
            Ok(())
        })())
    }

    /// Progress or a read-only import preview plus page diagnostics.
    pub fn poll_pdf(&mut self) -> String {
        reply(
            self.db
                .as_ref()
                .map_err(Clone::clone)
                .and_then(|db| self.pdf.poll(db)),
        )
    }

    /// Discard the worker without accepting a late preview.
    pub fn cancel_pdf(&mut self) {
        self.pdf = Default::default();
    }

    /// Zero selects automatic title detection, otherwise split from H1 through H6.
    pub fn markdown_level(&mut self, level: u32) -> String {
        let level = u8::try_from(level).unwrap_or(u8::MAX);
        reply(
            self.db
                .as_mut()
                .map_err(|e| e.clone())
                .and_then(|db| db.set_markdown_level(level).map_err(|e| e.to_string())),
        )
    }

    /// Validate a note and return its headings without writing to the library.
    pub fn preview(&self, name: String, text: String) -> String {
        self.read(|db| db.preview(&name, &text))
    }

    /// Stage a non-empty selection for an independent first import.
    pub fn preview_subset(&self, name: String, text: String, omit: String) -> String {
        let Ok(indices) = serde_json::from_str::<Vec<usize>>(&omit) else {
            return reply::<bool>(Err("章节选择无效".into()));
        };
        self.read(|db| db.preview_subset(&name, &text, &indices))
    }
    /// Recompute the side-effect free update plan with explicit conflict choices.
    pub fn review(&self, name: String, text: String, choices: String) -> String {
        let choices = match decisions(&choices) {
            Ok(choices) => choices,
            Err(error) => return reply::<feedlearn_core::Preview>(Err(error)),
        };
        self.read(|db| db.review(&name, &text, &choices))
    }

    /// Load old/new bodies only for the one expanded difference.
    pub fn review_detail(&self, name: String, text: String, index: i32, choices: String) -> String {
        if index < 0 {
            return reply::<feedlearn_core::ReviewDetail>(Err(
                "更新选择数据无效，请重新预览".to_owned()
            ));
        }
        let choices = match decisions(&choices) {
            Ok(choices) => choices,
            Err(error) => return reply::<feedlearn_core::ReviewDetail>(Err(error)),
        };
        self.read(|db| db.review_detail(&name, &text, index as usize, &choices))
    }

    /// Return one old body scoped to this document and revision.
    pub fn review_body(&self, name: String, revision: i32, id: i32) -> String {
        self.read(|db| db.review_body(&name, revision.into(), id.into()))
    }

    /// Drop the input cache on cancel or window dismissal.
    pub fn discard_preview(&mut self) {
        self.media = Default::default();
        self.cancel_pdf();
        if let Ok(db) = &self.db {
            db.discard_preview();
        }
    }

    /// Commit decisions and keep the specified unmatched cards active.
    pub fn save_selected(
        &mut self,
        name: String,
        text: String,
        revision: i32,
        choices: String,
        retained: String,
    ) -> String {
        reply(decisions(&choices).and_then(|choices| {
            let retained = serde_json::from_str::<Vec<i64>>(&retained)
                .map_err(|_| "更新选择数据无效，请重新预览".to_owned())?;
            let db = self.db.as_mut().map_err(|e| e.clone())?;
            self.media.publish(db).inspect_err(|_| {
                let _ = db.collect_assets();
            })?;
            #[cfg(any(windows, target_os = "android"))]
            let modified = self.sources.selected_modified(&name);
            #[cfg(not(any(windows, target_os = "android")))]
            let modified = None;
            let current = db
                .import_source(
                    &name,
                    &text,
                    revision.into(),
                    &choices,
                    &retained,
                    (&self.media.plan, modified),
                )
                .map_err(|e| {
                    let _ = db.collect_assets();
                    e.to_string()
                })?;
            if name.to_ascii_lowercase().ends_with(".pdf") {
                self.recent = self.pdf.bytes.clone();
            }
            if self.media.plan.configured {
                let _ = db.collect_assets();
            }
            self.media = Default::default();
            Ok(current)
        }))
    }

    /// Restore the selected archive ids together, or roll back the entire batch.
    pub fn restore_many(&mut self, ids: String) -> String {
        reply(
            serde_json::from_str::<Vec<i64>>(&ids)
                .map_err(|_| "更新选择数据无效，请重新预览".to_owned())
                .and_then(|ids| {
                    self.db
                        .as_mut()
                        .map_err(|e| e.clone())?
                        .restore_many(&ids)
                        .map_err(|e| e.to_string())
                }),
        )
    }

    /// Return at most five source counts unless the source picker is open.
    pub fn archive_sources(&self, all: bool) -> String {
        self.read(|db| db.archive_sources(all))
    }

    /// Count archived versions for a single named source.
    pub fn archive_count_in(&self, source: String) -> String {
        self.read(|db| db.archive_count_in(&source))
    }

    /// Load the requested zero-based page of 50 archived card headers.
    pub fn archive_page(&self, source: String, page: i32) -> String {
        self.read(|db| db.archive_page(&source, page.max(0) as usize))
    }

    /// Read up to 50 archived headers in the order of the supplied search hits.
    pub fn archive_rows(&self, ids: String) -> String {
        self.read(|db| {
            let ids: Vec<i64> =
                serde_json::from_str(&ids).map_err(|_| feedlearn_core::Error::InvalidDecision)?;
            db.archive_rows(&ids)
        })
    }

    /// Select all archived IDs for the current source, including off-page results.
    pub fn archive_ids(&self, source: String) -> String {
        self.read(|db| db.archive_ids(&source, ""))
    }

    /// Replace the current background excerpt search. Empty text cancels it.
    pub fn search_archives(&mut self, source: String, query: String) -> String {
        self.archive_search = None;
        if query.trim().is_empty() {
            return reply(Ok(true));
        }
        reply(
            self.db
                .as_ref()
                .map_err(Clone::clone)
                .and_then(|db| db.scan_reader().map_err(|e| e.to_string()))
                .and_then(|reader| search::Archived::start(reader, source, query))
                .map(|job| {
                    self.archive_search = Some(job);
                    true
                }),
        )
    }

    /// Return matching archived IDs or null while the background search runs.
    pub fn poll_archives(&mut self) -> String {
        let result = self
            .archive_search
            .as_ref()
            .ok_or_else(|| "请重新搜索".to_owned())
            .and_then(search::Archived::poll);
        if !matches!(result, Ok(None)) {
            self.archive_search = None;
        }
        reply(result)
    }

    /// Return the number of archived cards, including hidden-by-archive history.
    pub fn archive_count(&self) -> String {
        self.read(Library::archive_count)
    }

    /// Fetch the original body only for the selected archived card.
    pub fn archive_detail(&self, id: i32) -> String {
        self.read(|db| db.archive_detail(id.into()))
    }

    /// Append one archived card to its source if its title is no longer active.
    pub fn restore(&mut self, id: i32) -> String {
        reply(
            self.db
                .as_mut()
                .map_err(|e| e.clone())
                .and_then(|db| db.restore(id.into()).map_err(|e| e.to_string())),
        )
    }

    /// Apply or undo a flag change. The reply counts affected favorite folders.
    pub fn edit_flag(&mut self, id: i32, key: String, value: bool, undo: bool) -> String {
        reply(self.db.as_mut().map_err(|e| e.clone()).and_then(|db| {
            let action: Action = serde_json::from_value(json!(key)).map_err(|e| e.to_string())?;
            db.edit_flag(id.into(), action, value, undo)
                .map_err(|e| e.to_string())
        }))
    }
    /// Persist one flag or the resume position.
    pub fn mark(&mut self, id: i32, key: String, value: bool) -> String {
        reply(self.db.as_mut().map_err(|e| e.clone()).and_then(|db| {
            let action: Action = serde_json::from_value(json!(key)).map_err(|e| e.to_string())?;
            db.mark(id.into(), action, value).map_err(|e| e.to_string())
        }))
    }

    /// Manage one explicitly saved connection. No saved password crosses into JS.
    pub fn dav_account(&self, action: String, connection: String) -> String {
        reply(dav::account(
            &self.directory,
            &action,
            &zeroize::Zeroizing::new(connection),
        ))
    }

    /// Share the same staging, preview and confirmation path as WebDAV.
    pub fn phone_archive(&mut self, restore: bool) -> String {
        #[cfg(target_os = "android")]
        return reply((|| -> Result<(), String> {
            if self.dav.is_some() || self.refresh.is_some() || self.download.is_some() {
                return Err("请等待当前操作结束".into());
            }
            self.db.as_ref().map_err(Clone::clone)?;
            self.dav = Some(android::archive(self.directory.clone(), restore)?);
            Ok(())
        })());
        #[cfg(not(target_os = "android"))]
        {
            let _ = restore;
            reply::<()>(Err("请在安卓设备上使用系统文档选择器".into()))
        }
    }

    /// Append or browse strictly dated log files under the active library.
    pub fn daily_log(&self, op: String, today: String, day: String, value: String) -> String {
        reply(logs::run(&self.directory, &op, &today, &day, &value))
    }
    /// List verified local backup timestamps even if opening the library failed.
    pub fn restore_points(&self) -> String {
        reply(maintenance::points(&self.directory))
    }
    /// Distribution channel is independent of the selected data directory.
    pub fn update_channel(&self) -> String {
        updates::name().into()
    }

    /// Open the same library directory that output() uses for manual backups.
    pub fn show_backup_folder(&self) -> String {
        #[cfg(windows)]
        {
            reply(updates::open_folder(&self.directory))
        }
        #[cfg(not(windows))]
        {
            reply::<()>(Err("请在系统文件管理器中查看备份".into()))
        }
    }

    /// Show the last verified portable download in its chosen folder.
    pub fn show_update_folder(&self) -> String {
        #[cfg(windows)]
        {
            reply(updates::reveal())
        }
        #[cfg(not(windows))]
        {
            reply::<()>(Err("请使用系统安装器".into()))
        }
    }
    /// Download percentage, prior to installer verification.
    pub fn download_percent(&self) -> i32 {
        updates::percent()
    }

    /// Schedule local recovery, log export or a user-requested update.
    pub fn start_maintenance(&mut self, action: String, value: String) -> String {
        reply((|| -> Result<(), String> {
            if self.dav.is_some() || self.download.is_some() || self.refresh.is_some() {
                return Err("请等待当前任务完成".into());
            }
            if action == "installUpdate" {
                updates::reset();
            }
            if action == "backup" || action == "backupVault" {
                self.db.as_ref().map_err(Clone::clone)?;
            }
            let root = self.directory.clone();
            self.dav = Some(
                std::thread::Builder::new()
                    .name("maintenance".into())
                    .spawn(move || maintenance::run(&root, &action, &value))
                    .map_err(|e| e.to_string())?,
            );
            Ok(())
        })())
    }
    /// Build and verify the complete archive in a worker, including committed WAL changes.
    pub fn start_dav(&mut self, action: String, connection: String, version: String) -> String {
        let connection = zeroize::Zeroizing::new(connection);
        reply((|| {
            if self.dav.is_some() || self.refresh.is_some() || self.download.is_some() {
                return Err("请等待当前操作结束".into());
            }
            self.db.as_ref().map_err(Clone::clone)?;
            self.dav = Some(dav::start(
                self.directory.clone(),
                action,
                &connection,
                version,
            )?);
            Ok(())
        })())
    }
    /// Return completed WebDAV work, retaining a verified download for user confirmation.
    pub fn poll_dav(&mut self) -> String {
        reply((|| {
            if !self
                .dav
                .as_ref()
                .ok_or("没有待处理的 WebDAV 操作")?
                .is_finished()
            {
                return Ok(serde_json::Value::Null);
            }
            match self
                .dav
                .take()
                .unwrap()
                .join()
                .map_err(|_| "WebDAV 操作意外结束")??
            {
                dav::Completed::Message(value) => Ok(value),
                dav::Completed::Sync(dir, counts, received, state) => {
                    let local = self
                        .db
                        .as_ref()
                        .map_err(Clone::clone)?
                        .notes()
                        .map_err(|e| e.to_string())?;
                    let other = Library::open_selected(dir.path())
                        .and_then(|db| db.notes())
                        .map_err(|e| e.to_string())?;
                    let by_name: std::collections::HashMap<_, _> =
                        local.iter().map(|n| (&n.name, n)).collect();
                    let mut diff = [0usize; 3];
                    let mut affected = Vec::new();
                    for n in &other {
                        if let Some(old) = by_name.get(&n.name) {
                            if (old.active, old.revision, old.favorites)
                                != (n.active, n.revision, n.favorites)
                            {
                                diff[2] += 1;
                                if affected.len() < 8 {
                                    affected.push((2, &n.name));
                                }
                            }
                        } else {
                            diff[1] += 1;
                            if affected.len() < 8 {
                                affected.push((1, &n.name));
                            }
                        }
                    }
                    diff[0] = local.len() + diff[1] - other.len();
                    if diff[0] > 0 && affected.len() < 8 {
                        let remote: std::collections::HashSet<_> =
                            other.iter().map(|n| &n.name).collect();
                        affected.extend(
                            local
                                .iter()
                                .filter(|n| !remote.contains(&n.name))
                                .take(8 - affected.len())
                                .map(|n| (0, &n.name)),
                        );
                    }
                    self.download = Some(dir);
                    Ok(
                        json!({"preview":counts,"received":received,"deltaState":state,"diff":diff,"affected":affected}),
                    )
                }
                dav::Completed::Repaired(dir, counts, stamp) => {
                    self.download = Some(dir);
                    Ok(json!({"preview":counts,"repaired":stamp}))
                }
                dav::Completed::Preview(dir, counts) => {
                    self.download = Some(dir);
                    Ok(json!({"preview":counts}))
                }
            }
        })())
    }
    /// List missing managed notes eligible for recovery.
    pub fn missing_notes(&self) -> String {
        reply((|| -> Result<_, String> {
            let dir = self.download.as_ref().ok_or("请先预览备份")?;
            let existing = self
                .db
                .as_ref()
                .map_err(Clone::clone)?
                .note_catalog()
                .map_err(|e| e.to_string())?
                .into_iter()
                .map(|n| n.name.to_ascii_lowercase())
                .collect::<std::collections::HashSet<_>>();
            let mut notes = Library::open_selected(dir.path())
                .and_then(|db| db.notes())
                .map_err(|e| e.to_string())?;
            notes.retain(|n| !existing.contains(&n.name.to_ascii_lowercase()));
            Ok(notes)
        })())
    }
    /// Restore a managed note from its saved contents.
    pub fn recover_note(&mut self, id: i32) -> String {
        reply((|| -> Result<(), String> {
            if self.dav.is_some() || self.refresh.is_some() {
                return Err("请等待当前操作结束".into());
            }
            let dir = self.download.as_ref().ok_or("请先预览备份")?;
            let source = Library::open_selected(dir.path()).map_err(|e| e.to_string())?;
            self.db
                .as_mut()
                .map_err(|e| e.clone())?
                .restore_missing(&source, id.into())
                .map_err(|e| e.to_string())
        })())
    }
    /// Drop only the private download staging area.
    pub fn discard_download(&mut self) {
        self.download = None;
    }
    /// Preserve the active library. Publish only a prevalidated, new directory.
    pub fn accept_download(&mut self, activate: bool) -> String {
        reply((|| -> Result<String, String> {
            if self.dav.is_some() || self.refresh.is_some() {
                return Err("请等待当前操作结束".into());
            }
            let dir = self.download.as_ref().ok_or("请重新下载")?;
            let name = self.output("restored")?;
            let parent = self.directory.parent().ok_or("无法确定恢复目录")?;
            let base = if parent.extension().is_some_and(|ext| ext == "restored") {
                parent.parent().unwrap_or(parent)
            } else {
                parent
            };
            let path = base.join(name.file_name().ok_or("无效的恢复目录")?);
            if path.exists() {
                return Err("目录已存在，请重试".into());
            }
            std::fs::rename(dir.path(), &path).map_err(|e| e.to_string())?;
            let _ = self.download.take().unwrap().keep();
            if activate {
                self.recovery
                    .select(path.clone())
                    .and_then(|_| self.recovery.confirm(self.db.as_ref().ok()))
                    .map_err(|e| format!("已另存到 {}，切换失败 · {e}", path.display()))?;
            }
            Ok(path.display().to_string())
        })())
    }

    /// Publish an independent folder containing the verified database and assets.
    pub fn complete_backup(&self) -> String {
        let file = match self.output("complete") {
            Ok(f) => f,
            Err(e) => return reply::<String>(Err(e)),
        };
        self.read(|db| {
            db.complete_backup(&file)?;
            Ok(file.display().to_string())
        })
    }
    /// Create a timestamped SQLite snapshot next to the active database.
    pub fn backup(&self) -> String {
        let file = match self.output("db") {
            Ok(file) => file,
            Err(e) => return reply::<String>(Err(e)),
        };
        self.read(|db| {
            db.backup(&file)?;
            Ok(file.display().to_string())
        })
    }
}
