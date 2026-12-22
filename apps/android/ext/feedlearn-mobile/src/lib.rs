//! Mobile adapter. Core owns every table, migration, split and state transition.
use feedlearn_core::{Action, Error, Library};
use nsh_core::prelude::*;
use serde::Serialize;
use serde_json::json;
use std::{path::Path, time::SystemTime};

#[native_module("feedlearn-mobile")]
fn native(registry: &mut Registry) {
    registry.class::<MobileLibrary>();
}

fn open(root: &Path) -> feedlearn_core::Result<Library> {
    if root.as_os_str().is_empty() && cfg!(all(debug_assertions, not(target_os = "android"))) {
        return Library::open(":memory:");
    }
    if !root.is_absolute() {
        return Err(Error::Folder);
    }
    let dir = root.join("library");
    std::fs::create_dir_all(&dir)?;
    Library::open(dir.join("feedlearn.db"))
}

/// Library in the application's private directory.
#[class]
pub struct MobileLibrary {
    db: Result<Library, String>,
    draft: Option<(String, String, i64)>,
}

impl MobileLibrary {
    fn run<T: Serialize>(
        &mut self,
        f: impl FnOnce(&mut Library) -> feedlearn_core::Result<T>,
    ) -> String {
        match self
            .db
            .as_mut()
            .map_err(|e| e.clone())
            .and_then(|db| f(db).map_err(|e| e.to_string()))
        {
            Ok(value) => json!({"value": value}),
            Err(error) => json!({"error": error}),
        }
        .to_string()
    }
}

#[class]
impl MobileLibrary {
    /// Open the database below the host data directory.
    pub fn new(root: String) -> Self {
        Self {
            db: open(Path::new(&root)).map_err(|e| e.to_string()),
            draft: None,
        }
    }

    /// Shared compact document and card index.
    pub fn index(&mut self) -> String {
        self.run(|db| db.index())
    }

    /// Load one summary or full text by card ID.
    pub fn body(&mut self, id: i32, full: bool) -> String {
        self.run(|db| {
            if full {
                db.detail(id.into())
            } else {
                db.summary(id.into())
            }
        })
    }

    /// Persist a shared reading action.
    pub fn mark(&mut self, id: i32, action: String, enabled: bool) -> String {
        self.run(|db| {
            let action: Action =
                serde_json::from_value(json!(action)).map_err(|_| Error::InvalidDecision)?;
            db.mark(id.into(), action, enabled)
        })
    }

    /// Parse a selected UTF-8 document without writing it.
    pub fn preview(&mut self, name: String, text: String) -> String {
        self.cancel();
        let mut pending = None;
        let result = self.run(|db| {
            let preview = db.preview(&name, &text)?;
            if preview.counts.conflicts == 0 && preview.counts.to_archive == 0 {
                pending = Some((name, text, preview.revision));
            }
            Ok(json!({"titles":preview.titles,"counts":preview.counts}))
        });
        self.draft = pending;
        result
    }

    /// Revoke the pending import.
    pub fn cancel(&mut self) {
        self.draft = None;
        if let Ok(db) = &self.db {
            db.discard_preview();
        }
    }

    /// Commit only the last safe preview.
    pub fn confirm(&mut self) -> String {
        let draft = self.draft.take();
        self.run(|db| {
            let (name, text, revision) = draft.ok_or(Error::Stale)?;
            db.import(&name, &text, revision)
        })
    }

    /// Load the current review queue.
    pub fn review(&mut self) -> String {
        let now = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default();
        self.run(|db| db.review_order(now.as_secs() as i64, now.as_nanos() as u64, "all"))
    }

    /// Record a recall rating for the local calendar day.
    pub fn rate(&mut self, id: i32, rating: i32, day: String) -> String {
        let now = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default();
        self.run(|db| {
            db.record_review(
                id.into(),
                u8::try_from(rating).unwrap_or(u8::MAX),
                &day,
                now.as_secs() as i64,
            )
        })
    }
}

#[cfg(test)]
mod tests;
