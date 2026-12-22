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
