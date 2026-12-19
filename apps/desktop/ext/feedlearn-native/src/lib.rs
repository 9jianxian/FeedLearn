use feedlearn_core::{Action, Library};
use nsh_core::prelude::*;
use serde::Serialize;
use serde_json::json;
use std::{path::PathBuf, time::SystemTime};

#[native_module("feedlearn-native")]
fn native(registry: &mut Registry) {
    registry.class::<Notebook>();
}

/// One local FeedLearn database, owned by the current window.
#[class]
pub struct Notebook {
    db: Result<Library, String>,
    directory: PathBuf,
}

fn reply<T: Serialize>(result: Result<T, String>) -> String {
    match result {
        Ok(value) => json!({"value":value}),
        Err(error) => json!({"error":error}),
    }
    .to_string()
}

impl Notebook {
    fn read<T: Serialize>(&self, f: impl FnOnce(&Library) -> feedlearn_core::Result<T>) -> String {
        reply(
            self.db
                .as_ref()
                .map_err(Clone::clone)
                .and_then(|db| f(db).map_err(|e| e.to_string())),
        )
    }
}

#[class]
impl Notebook {
    /// Open the host's private data directory. Headless debug tests have no directory.
    pub fn new(dir: String) -> Self {
        let directory = PathBuf::from(&dir);
        let db = if dir.is_empty() && cfg!(debug_assertions) {
            Library::open(":memory:").map_err(|e| e.to_string())
        } else if dir.is_empty() {
            Err("当前环境未提供本地数据目录".to_owned())
        } else {
            std::fs::create_dir_all(&directory)
                .map_err(|e| e.to_string())
                .and_then(|_| {
                    Library::open(directory.join("feedlearn.db")).map_err(|e| e.to_string())
                })
        };
        Self { db, directory }
    }

    /// Read all active summaries and the resume position.
    pub fn shelf(&self) -> String {
        self.read(Library::shelf)
    }

    /// Read card metadata without the summaries of cards not yet opened.
    pub fn index(&self) -> String {
        self.read(Library::index)
    }

    /// Fetch the display summary for one active card.
    pub fn summary(&self, id: i32) -> String {
        self.read(|db| db.summary(id.into()))
    }

    /// Fetch the original body only for the selected card.
    pub fn detail(&self, id: i32) -> String {
        self.read(|db| db.detail(id.into()))
    }

    /// Validate a note and return its headings without writing to the library.
    pub fn preview(&self, name: String, text: String) -> String {
        self.read(|db| db.preview(&name, &text))
    }

    /// Import the previewed content if its source revision still matches.
    pub fn save(&mut self, name: String, text: String, revision: i32) -> String {
        reply(self.db.as_mut().map_err(|e| e.clone()).and_then(|db| {
            db.import(&name, &text, revision.into())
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

    /// Create a timestamped SQLite snapshot next to the active database.
    pub fn backup(&self) -> String {
        if self.directory.as_os_str().is_empty() {
            return reply::<String>(Err("无头测试环境不支持写入快照".into()));
        }
        let stamp = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let file = self.directory.join(format!("feedlearn-{stamp}.db"));
        self.read(|db| {
            db.backup(&file)?;
            Ok(file.display().to_string())
        })
    }
}
