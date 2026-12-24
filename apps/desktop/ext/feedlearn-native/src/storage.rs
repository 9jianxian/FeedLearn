use feedlearn_core::Library;
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
    thread::JoinHandle,
};
const LAST: &str = "feedlearn.library.last.v1";

// Never follow a junction into another tree during automatic discovery.
pub(super) fn local_entry(path: &Path, dir: bool) -> bool {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return false;
    };
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return false;
        }
    }
    if dir {
        meta.is_dir()
    } else {
        meta.is_file() && meta.len() > 0
    }
}

fn sibling_libraries(portable: &Path, recent: Option<PathBuf>) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    let accept = |root: &Path| {
        root != portable
            && root.is_absolute()
            && !root.to_string_lossy().starts_with(r"\\")
            && local_entry(root, true)
            && local_entry(&root.join("library"), true)
            && local_entry(&root.join("library/feedlearn.db"), false)
    };
    if let Some(root) = recent
        && accept(&root)
    {
        roots.push(root);
    }
    if let Some(parent) = portable.parent()
        && let Ok(entries) = fs::read_dir(parent)
    {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(v) = name
                .to_str()
                .and_then(|s| s.strip_prefix("FeedLearn-"))
                .and_then(|s| {
                    s.strip_suffix("-windows-compact")
                        .or_else(|| s.strip_suffix("-windows"))
                })
            else {
                continue;
            };
            if v.split('.').count() != 3 || !v.split('.').all(|s| s.parse::<u32>().is_ok()) {
                continue;
            }
            let root = entry.path();
            if accept(&root) && !roots.contains(&root) {
                roots.push(root);
            }
            if roots.len() >= 24 {
                break;
            }
        }
    }
    roots
}

#[cfg(test)]
#[test]
fn discover_only_previous_distributions_and_explicit_recent_library() {
    let dir = tempfile::tempdir().unwrap();
    let create = |name: &str| {
        let path = dir.path().join(name);
        fs::create_dir_all(path.join("library")).unwrap();
        fs::write(path.join("library/feedlearn.db"), b"placeholder").unwrap();
        path
    };
    let current = create("FeedLearn-0.10.0-windows-compact");
    let old = create("FeedLearn-0.9.11-windows");
    let recent = create("MyLibrary");
    create("FeedLearn-test-windows");
    assert_eq!(
        sibling_libraries(&current, Some(recent.clone())),
        vec![recent, old]
    );
}

pub(super) struct Profile {
    id: String,
    legacy: PathBuf,
}

impl Profile {
    fn candidates(&self) -> Vec<PathBuf> {
        if cfg!(debug_assertions) || self.id != "io.github.9jianxian.feedlearn" {
            return vec![];
        }
        let Ok(portable) = self.portable() else {
            return vec![];
        };
        let policy = super::policy::Policy::load(&self.legacy, &portable);
        let recent = policy
            .preference(LAST, None)
            .ok()
            .flatten()
            .map(PathBuf::from);
        sibling_libraries(&portable, recent)
    }
    pub fn from_host(legacy: &Path) -> Option<Self> {
        let id = legacy.file_name()?.to_str()?;
        if cfg!(windows)
            && legacy.is_absolute()
            && (id == "io.github.9jianxian.feedlearn"
                || id.starts_with("io.github.9jianxian.feedlearn.test"))
        {
            Some(Self {
                id: id.into(),
                legacy: legacy.into(),
            })
        } else {
            None
        }
    }

    fn portable(&self) -> Result<PathBuf, String> {
        let mut path = std::env::current_exe().map_err(|e| e.to_string())?;
        path.pop();
        Ok(path)
    }

    fn location(&self) -> Result<(PathBuf, bool), String> {
        if let Some(root) = preference::read(&self.id)? {
            return Ok((
                if root == Path::new(".") {
                    self.portable()?
                } else {
                    root
                },
                true,
            ));
        }
        std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .map(|base| (base.join(&self.id), false))
            .ok_or_else(|| "无法确定当前用户的 LOCALAPPDATA。".into())
    }

    fn resolve(&self, root: PathBuf, chosen: bool) -> Result<(PathBuf, bool), String> {
        if cfg!(debug_assertions) {
            return Ok((root, chosen));
        }
        let portable = self.portable()?;
        let beside = portable.join("library");
        let exists = beside.try_exists().map_err(|e| e.to_string())?;
        if chosen {
            if exists && root != portable && !preference::confirmed(&self.id)? {
                return Err(format!(
                    "发现两个知识库，请选择要打开的位置。\n程序目录　{}\n上次选择　{}",
                    beside.display(),
                    root.display()
                ));
            }
            return Ok((root, true));
        }
        if exists {
            return Ok((portable, true));
        }
        // Fresh read-only installations can use the user's profile. Never hide an
        // existing portable database or switch on a generic I/O failure.
        if let Err(error) = tempfile::NamedTempFile::new_in(&portable) {
            if error.kind() == std::io::ErrorKind::PermissionDenied {
                return Ok((root, false));
            }
            return Err(format!("无法检查程序目录写入权限 · {error}"));
        }
        if root
            .join("library")
            .try_exists()
            .map_err(|e| e.to_string())?
        {
            return Err(format!(
                "发现原有知识库。选择程序目录迁移副本，或打开上次位置继续使用。\n上次位置　{}\n程序目录　{}",
                root.join("library").display(),
                beside.display()
            ));
        }
        // Retain automatic migration of pre-0.5.2 closed databases.
        if !self.legacy.join("feedlearn.db").is_file() && !self.candidates().is_empty() {
            return Err("发现旧版知识库，请确认要继续使用的位置。".into());
        }
        Ok((portable, false))
    }
    pub fn open(&self) -> (PathBuf, Result<Library, String>) {
        let (root, chosen) = match self.location() {
            Ok(value) => value,
            Err(e) => return (PathBuf::new(), Err(e)),
        };
        let (root, chosen) = match self.resolve(root, chosen) {
            Ok(choice) => choice,
            Err(e) => return (PathBuf::new(), Err(e)),
        };
        let directory = root.join("library");
        let result = if chosen {
            Library::open_selected(&root)
        } else {
            Library::open_profile(&root, &self.legacy)
        };
        (
            directory.clone(),
            result.map_err(|e| {
                format!(
                    "{e}\n当前目录　{}\n旧版目录　{}",
                    directory.display(),
                    self.legacy.display()
                )
            }),
        )
    }
}

struct Choice {
    root: PathBuf,
    existing: bool,
}

#[derive(Default)]
pub(super) struct Recovery {
    candidates: Vec<PathBuf>,
    profile: Option<Profile>,
    picker: Option<JoinHandle<Result<Option<PathBuf>, String>>>,
    choice: Option<Choice>,
}

impl Recovery {
    pub fn remember(&self, policy: &super::policy::Policy, dir: &Path) {
        if self
            .profile
            .as_ref()
            .is_some_and(|p| p.id == "io.github.9jianxian.feedlearn")
            && !cfg!(debug_assertions)
            && let Some(root) = dir.parent().and_then(Path::to_str)
            && policy.preference(LAST, None).ok().flatten().as_deref() != Some(root)
        {
            let _ = policy.preference(LAST, Some(root));
        }
    }
    pub fn discover(&mut self, current: &Path) -> Vec<PathBuf> {
        self.candidates = self
            .profile
            .as_ref()
            .map(Profile::candidates)
            .unwrap_or_default();
        self.candidates
            .retain(|root| root.join("library") != current);
        self.candidates
            .iter()
            .map(|root| root.join("library"))
            .collect()
    }
    pub fn candidate(&mut self, index: usize) -> Result<Value, String> {
        let root = self.candidates.get(index).ok_or("请重新选择目录")?.clone();
        if !root.join("library/feedlearn.db").is_file() {
            return Err("知识库已不可用，请重新选择目录".into());
        }
        self.select(root)
    }
    pub fn is_profile(&self) -> bool {
        self.profile.is_some()
    }
    pub fn new(legacy: &Path) -> Self {
        Self {
            candidates: Vec::new(),
            profile: Profile::from_host(legacy),
            ..Self::default()
        }
    }

    pub fn choose(&mut self) -> Result<(), String> {
        if self.profile.is_none() || self.picker.is_some() {
            return Err("当前无法切换知识库目录".into());
        }
        self.choice = None;
        self.picker = Some(
            std::thread::Builder::new()
                .spawn(super::folders::pick_folder)
                .map_err(|e| e.to_string())?,
        );
        Ok(())
    }

    pub fn poll(&mut self) -> Result<Value, String> {
        let Some(handle) = &self.picker else {
            return Ok(json!(false));
        };
        if !handle.is_finished() {
            return Ok(Value::Null);
        }
        let Some(root) = self
            .picker
            .take()
            .unwrap()
            .join()
            .map_err(|_| "目录选择器已停止")??
        else {
            return Ok(json!(false));
        };
        self.select(root)
    }

    pub fn preset(&mut self, portable: bool) -> Result<Value, String> {
        let profile = self.profile.as_ref().ok_or("当前无法切换目录")?;
        let path = if portable {
            profile.portable()?
        } else {
            profile.location()?.0
        };
        self.select(path)
    }

    pub(super) fn select(&mut self, mut root: PathBuf) -> Result<Value, String> {
        if root.file_name().is_some_and(|s| s == "library") && root.join("feedlearn.db").is_file() {
            root.pop();
        }
        let path = root.join("library");
        let existing = path
            .try_exists()
            .map_err(|e| format!("无法检查所选目录 · {e}"))?;
        if existing && !path.join("feedlearn.db").is_file() {
            return Err(
                "所选目录已有 library 文件夹，但其中没有可用的知识库。请另选专用目录。".into(),
            );
        }
        let counts = if existing {
            Some(Library::profile_counts(&root).map_err(|e| e.to_string())?)
        } else {
            None
        };
        self.choice = Some(Choice { root, existing });
        Ok(json!({"path":path,"existing":existing,"counts":counts}))
    }

    pub fn confirm(&mut self, active: Option<&Library>) -> Result<(), String> {
        let profile = self.profile.as_ref().ok_or("当前无法切换目录")?;
        let choice = self.choice.take().ok_or("请重新选择目录")?;
        let root = &choice.root;
        let pref = if profile.portable()? == *root {
            Path::new(".")
        } else {
            root.as_path()
        };
        if let Some(active) = active {
            active
                .prepare_switch(root, choice.existing)
                .map_err(|e| format!("无法启用所选目录 · {e}"))?;
            return preference::save(&profile.id, pref);
        }
        let db = if choice.existing {
            Library::open_selected(root).and_then(|db| {
                db.verify_assets()?;
                Ok(db)
            })
        } else {
            let (current, chosen) = profile.location()?;
            Library::relocate(
                root,
                &current.join("library"),
                (!chosen).then_some(profile.legacy.as_path()),
            )
        }
        .map_err(|e| format!("无法启用所选目录 · {e}"))?;
        drop(db);
        preference::save(&profile.id, pref)
    }
}

mod preference {
    use super::*;
    use sha2::{Digest, Sha256};
    use std::{
        fs,
        io::{ErrorKind, Write},
    };

    // Keep portable settings beside the launcher. A separate filename for each
    // profile avoids inadvertently selecting another user's library on shared PCs.
    fn file(id: &str) -> Result<PathBuf, String> {
        let profile = std::env::var_os("USERPROFILE")
            .filter(|v| !v.is_empty())
            .ok_or("无法确定当前 Windows 用户目录")?;
        let mut hash = Sha256::new();
        hash.update(id.as_bytes());
        hash.update(profile.as_encoded_bytes());
        let tag = u64::from_be_bytes(hash.finalize()[..8].try_into().unwrap());
        let mut path = std::env::current_exe().map_err(|e| e.to_string())?;
        path.set_file_name(format!("FeedLearn-{tag:016x}.local"));
        Ok(path)
    }

    fn fallback(id: &str, file: &Path) -> Result<PathBuf, String> {
        let base = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .ok_or("无法确定用户设置目录")?;
        let hash = Sha256::digest(file.as_os_str().as_encoded_bytes());
        Ok(base.join(id).join(format!(
            "location-{:016x}.json",
            u64::from_be_bytes(hash[..8].try_into().unwrap())
        )))
    }
    fn active(id: &str) -> Result<PathBuf, String> {
        let path = file(id)?;
        let local = fallback(id, &path)?;
        Ok(if local.try_exists().map_err(|e| e.to_string())? {
            local
        } else {
            path
        })
    }
    pub(super) fn confirmed(id: &str) -> Result<bool, String> {
        let bytes = fs::read(active(id)?).map_err(|e| e.to_string())?;
        Ok(serde_json::from_slice::<Value>(&bytes).is_ok_and(|v| v.is_object()))
    }
    pub(super) fn read(id: &str) -> Result<Option<PathBuf>, String> {
        let file = active(id)?;
        let bytes = match fs::read(&file) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(format!("无法读取 {} · {e}", file.display())),
        };
        let value: Value = serde_json::from_slice(&bytes).map_err(|_| "位置配置无效")?;
        let root: PathBuf = serde_json::from_value(value.get("root").cloned().unwrap_or(value))
            .map_err(|_| format!("位置配置无效 · {}", file.display()))?;
        if root != Path::new(".") && !root.is_absolute() {
            return Err(format!("请检查知识库位置配置 · {}", file.display()));
        }
        Ok(Some(root))
    }

    pub(super) fn save(id: &str, root: &Path) -> Result<(), String> {
        let file = active(id)?;
        let write = |file: &Path| -> std::io::Result<()> {
            let mut temp = tempfile::NamedTempFile::new_in(file.parent().unwrap())?;
            temp.write_all(&serde_json::to_vec(&json!({"root":root}))?)?;
            temp.as_file().sync_all()?;
            temp.persist(file)?;
            Ok(())
        };
        let result = write(&file);
        if result
            .as_ref()
            .is_err_and(|e| e.kind() == ErrorKind::PermissionDenied)
        {
            let local = fallback(id, &self::file(id)?)?;
            fs::create_dir_all(local.parent().unwrap())
                .and_then(|_| write(&local))
                .map_err(|e| format!("无法保存个人知识库位置 · {e}"))?;
            return Ok(());
        }
        result.map_err(|e| {
            format!(
                "知识库副本已就绪，无法保存 {} · {e}。请将程序解压到可写目录，再选择已有副本。",
                file.display()
            )
        })
    }
}
