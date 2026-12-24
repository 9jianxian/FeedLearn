//! Per-device permissions live outside the portable folder.
use feedlearn_core::media::digest;
use std::{
    collections::BTreeSet,
    path::{Path, PathBuf},
};
#[derive(Clone, serde::Serialize, serde::Deserialize)]
pub struct Policy {
    pub auto: bool,
    #[serde(default)]
    pub load_images: bool,
    #[serde(default)]
    pub preview_images: Option<bool>,
    pub hosts: BTreeSet<String>,
    #[serde(default)]
    pub watched: BTreeSet<String>,
    #[serde(default)]
    pub note_roots: BTreeSet<String>,
    #[serde(default)]
    pub originals: std::collections::BTreeMap<String, PathBuf>,
    pub limit: u32,
    #[serde(skip)]
    file: Option<PathBuf>,
    #[cfg(windows)]
    #[serde(skip)]
    alternate: Option<PathBuf>,
}
impl Policy {
    pub fn load(host: &Path, dir: &Path) -> Self {
        // Never read low-integrity permissions from a normal or elevated process.
        #[cfg(windows)]
        let low = super::device::policy_root(host);
        #[cfg(windows)]
        let alternate = super::storage::Profile::from_host(host).and_then(|_| {
            if low.is_some() {
                Some(host.to_owned())
            } else {
                super::device::low_root(host)
            }
        });
        #[cfg(windows)]
        let host = low.as_deref().unwrap_or(host);
        let file = host.is_absolute().then(|| {
            host.join(format!(
                "network-{}.json",
                &digest(dir.as_os_str().as_encoded_bytes())[..16]
            ))
        });
        let mut value: Self = file
            .as_ref()
            .and_then(|p| std::fs::read(p).ok())
            .and_then(|v| serde_json::from_slice(&v).ok())
            .unwrap_or(Self {
                auto: false,
                load_images: false,
                preview_images: None,
                hosts: Default::default(),
                watched: Default::default(),
                note_roots: Default::default(),
                originals: Default::default(),
                limit: 256,
                file: None,
                #[cfg(windows)]
                alternate: None,
            });
        #[cfg(windows)]
        {
            value.alternate = alternate.and_then(|dir| Some(dir.join(file.as_ref()?.file_name()?)));
        }
        value.file = file;
        value
    }
    /// Only a path hint for a document explicitly opened by the user.
    /// Never import network, folder-watch or other permissions across profiles.
    #[cfg(windows)]
    pub fn legacy_original(&self, key: &str) -> Option<PathBuf> {
        #[derive(serde::Deserialize)]
        struct Paths {
            originals: std::collections::BTreeMap<String, PathBuf>,
        }
        let path = self.alternate.as_ref()?;
        if !super::storage::local_entry(path, false)
            || path.metadata().ok()?.len() > 8 * 1024 * 1024
        {
            return None;
        }
        serde_json::from_slice::<Paths>(&std::fs::read(path).ok()?)
            .ok()?
            .originals
            .remove(key)
    }

    pub fn change(&mut self, apply: impl FnOnce(&mut Self)) -> Result<(), String> {
        let mut next = self.clone();
        apply(&mut next);
        next.persist()?;
        *self = next;
        Ok(())
    }
    pub fn preference(&self, key: &str, value: Option<&str>) -> Result<Option<String>, String> {
        if !key.starts_with("feedlearn.") || key.len() > 32768 {
            return Err("无效的设置项".into());
        }
        let file = self
            .file
            .as_ref()
            .ok_or("无法确定本机设置目录")?
            .with_file_name(format!("pref-{}.json", digest(key.as_bytes())));
        if let Some(data) = value {
            if data.len() > 8 * 1024 * 1024 {
                return Err("设置文件过大".into());
            }
            atomic_save(&file, data.as_bytes()).map_err(|e| e.to_string())?;
            return Ok(None);
        }
        match std::fs::read_to_string(file) {
            Ok(v) => Ok(Some(v)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }
    pub fn persist(&self) -> Result<(), String> {
        let Some(file) = self.file.as_ref() else {
            return Ok(());
        };
        atomic_save(file, &serde_json::to_vec(self).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())
    }
    pub fn bytes(&self) -> u64 {
        if self.limit == 0 {
            u64::MAX
        } else {
            self.limit as u64 * 1024 * 1024
        }
    }
}

#[cfg(test)]
#[test]
fn failed_permission_write_does_not_enable_downloads() {
    let dir = tempfile::tempdir().unwrap();
    let mut policy = Policy::load(dir.path(), dir.path());
    let blocked = dir.path().join("blocked");
    std::fs::write(&blocked, b"file").unwrap();
    policy.file = Some(blocked.join("policy.json"));
    assert!(policy.change(|p| p.load_images = true).is_err());
    assert!(!policy.load_images);
    policy.file = Some(dir.path().join("ok.json"));
    let key = "feedlearn.desktop.v1";
    policy.preference(key, Some("dark")).unwrap();
    assert_eq!(
        policy.preference(key, None).unwrap().as_deref(),
        Some("dark")
    );
}

fn atomic_save(file: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let parent = file.parent().unwrap();
    std::fs::create_dir_all(parent)?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent)?;
    tmp.write_all(bytes)?;
    tmp.persist(file)?;
    Ok(())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    #[test]
    fn isolated_device_permission_survives_restart() {
        let library = tempfile::tempdir().unwrap();
        let id = format!(
            "io.github.9jianxian.feedlearn.test-{}",
            library.path().file_name().unwrap().to_string_lossy()
        );
        let host = PathBuf::from(std::env::var_os("APPDATA").unwrap()).join(id);
        let mut policy = Policy::load(&host, library.path());
        assert!(!policy.load_images);
        policy.load_images = true;
        policy.preview_images = Some(false);
        let path = policy.file.clone().unwrap();
        assert!(!path.exists());
        eprintln!(
            "test policy folder: {:?}",
            path.parent().unwrap().parent().unwrap().file_name()
        );
        policy.persist().unwrap();
        let reopened = Policy::load(&host, library.path());
        assert!(reopened.load_images);
        assert_eq!(reopened.preview_images, Some(false));
        assert!(!Policy::load(&host, &library.path().join("other")).load_images);
        std::fs::remove_file(&path).unwrap();
        std::fs::remove_dir(path.parent().unwrap()).unwrap();
    }
}
