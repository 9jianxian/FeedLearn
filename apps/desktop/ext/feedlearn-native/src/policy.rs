//! Per-device permissions live outside the portable folder.
use feedlearn_core::media::digest;
use std::{
    collections::BTreeSet,
    path::{Path, PathBuf},
};
#[derive(serde::Serialize, serde::Deserialize)]
pub struct Policy {
    pub auto: bool,
    #[serde(default)]
    pub load_images: bool,
    pub hosts: BTreeSet<String>,
    pub limit: u32,
    #[serde(skip)]
    file: Option<PathBuf>,
}
impl Policy {
    pub fn load(host: &Path, dir: &Path) -> Self {
        // Never read low-integrity permissions from a normal or elevated process.
        #[cfg(windows)]
        let low = super::device::policy_root(host);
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
                hosts: Default::default(),
                limit: 256,
                file: None,
            });
        value.file = file;
        value
    }
    pub fn persist(&self) -> Result<(), String> {
        let Some(file) = self.file.as_ref() else {
            return Ok(());
        };
        let write = || -> std::io::Result<()> {
            use std::io::Write;
            let parent = file.parent().unwrap();
            std::fs::create_dir_all(parent)?;
            let mut tmp = tempfile::NamedTempFile::new_in(parent)?;
            tmp.write_all(&serde_json::to_vec(self)?)?;
            tmp.persist(file)?;
            Ok(())
        };
        write().map_err(|e| e.to_string())
    }
    pub fn bytes(&self) -> u64 {
        self.limit as u64 * 1024 * 1024
    }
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
        let path = policy.file.clone().unwrap();
        assert!(!path.exists());
        eprintln!(
            "test policy folder: {:?}",
            path.parent().unwrap().parent().unwrap().file_name()
        );
        policy.persist().unwrap();
        let reopened = Policy::load(&host, library.path());
        assert!(reopened.load_images);
        assert!(!Policy::load(&host, &library.path().join("other")).load_images);
        std::fs::remove_file(&path).unwrap();
        std::fs::remove_dir(path.parent().unwrap()).unwrap();
    }
}
