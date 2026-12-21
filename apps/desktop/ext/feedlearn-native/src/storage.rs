use feedlearn_core::Library;
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    thread::JoinHandle,
};

pub(super) struct Profile {
    id: String,
    legacy: PathBuf,
}

impl Profile {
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
    profile: Option<Profile>,
    picker: Option<JoinHandle<Result<Option<PathBuf>, String>>>,
    choice: Option<Choice>,
}

impl Recovery {
    pub fn new(legacy: &Path) -> Self {
        Self {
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

    fn select(&mut self, mut root: PathBuf) -> Result<Value, String> {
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
        self.choice = Some(Choice { root, existing });
        Ok(json!({"path":path,"existing":existing}))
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

    pub(super) fn confirmed(id: &str) -> Result<bool, String> {
        let bytes = fs::read(file(id)?).map_err(|e| e.to_string())?;
        Ok(serde_json::from_slice::<Value>(&bytes).is_ok_and(|v| v.is_object()))
    }
    pub(super) fn read(id: &str) -> Result<Option<PathBuf>, String> {
        let file = file(id)?;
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
        let file = file(id)?;
        let write = || -> std::io::Result<()> {
            let mut temp = tempfile::NamedTempFile::new_in(file.parent().unwrap())?;
            temp.write_all(&serde_json::to_vec(&json!({"root":root}))?)?;
            temp.as_file().sync_all()?;
            temp.persist(&file)?;
            Ok(())
        };
        write().map_err(|e| {
            format!(
                "知识库副本已就绪，无法保存 {} · {e}。请将程序解压到可写目录，再选择已有副本。",
                file.display()
            )
        })
    }
}
