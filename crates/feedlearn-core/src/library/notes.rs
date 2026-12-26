//! Imported notes only. Removing a library entry never accesses the source file.
use super::{Error, Library, Result};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct NoteInfo {
    pub id: i64,
    pub revision: i64,
    pub name: String,
    pub root: Option<String>,
    pub relative: Option<String>,
    pub active: u32,
    pub archived: u32,
    pub favorites: u32,
}

fn inventory(db: &Connection) -> Result<Vec<NoteInfo>> {
    let mut stmt = db.prepare(
        "SELECT d.id,d.revision,d.name,r.path,f.relative,
            count(c.id) FILTER (WHERE c.archived=0),
            count(c.id) FILTER (WHERE c.archived=1),
            count(c.id) FILTER (WHERE s.favorite=1)
         FROM document d
         LEFT JOIN folder_source f ON f.document_id=d.id
         LEFT JOIN folder_root r ON r.id=f.root_id
         LEFT JOIN card c ON c.document_id=d.id
         LEFT JOIN card_state s ON s.card_id=c.id
         WHERE d.sample=0 AND NOT EXISTS(SELECT 1 FROM rss_source WHERE document_id=d.id)
         GROUP BY d.id ORDER BY d.id DESC",
    )?;
    Ok(stmt
        .query_map([], |r| {
            Ok(NoteInfo {
                id: r.get(0)?,
                revision: r.get(1)?,
                name: r.get(2)?,
                root: r.get(3)?,
                relative: r.get(4)?,
                active: r.get(5)?,
                archived: r.get(6)?,
                favorites: r.get(7)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?)
}

pub struct NoteOrigin {
    pub id: i64,
    pub root: Option<String>,
    pub relative: Option<String>,
}

impl Library {
    /// Resolve one local document without aggregating the whole inventory.
    pub fn note_origin(&self, name: &str) -> Result<Option<NoteOrigin>> {
        Ok(self
            .0
            .query_row(
                "SELECT d.id,r.path,f.relative FROM document d
             LEFT JOIN folder_source f ON f.document_id=d.id
             LEFT JOIN folder_root r ON r.id=f.root_id
             WHERE d.name=? AND d.sample=0 AND NOT EXISTS
             (SELECT 1 FROM rss_source WHERE document_id=d.id)",
                [name],
                |row| {
                    Ok(NoteOrigin {
                        id: row.get(0)?,
                        root: row.get(1)?,
                        relative: row.get(2)?,
                    })
                },
            )
            .optional()?)
    }
    pub fn notes(&self) -> Result<Vec<NoteInfo>> {
        inventory(&self.0)
    }

    /// Revalidate the entire confirmation before deleting any rows.
    pub fn remove_notes(&mut self, selection: &[NoteInfo]) -> Result<()> {
        if selection.is_empty() {
            return Err(Error::InvalidDecision);
        }
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut live: HashMap<_, _> = inventory(&tx)?.into_iter().map(|n| (n.id, n)).collect();
        for note in selection {
            if live.remove(&note.id).as_ref() != Some(note) {
                return Err(Error::Stale);
            }
        }
        // Keep the statement size constant even when selecting thousands of notes.
        tx.execute_batch(
            "CREATE TEMP TABLE removing_notes(id INTEGER PRIMARY KEY,root_id INTEGER);",
        )?;
        {
            let mut add=tx.prepare("INSERT INTO removing_notes VALUES(?1,(SELECT root_id FROM folder_source WHERE document_id=?1))")?;
            for note in selection {
                add.execute([note.id])?;
            }
        }
        tx.execute_batch(
            "DELETE FROM resume WHERE card_id IN (SELECT id FROM card WHERE document_id IN (SELECT id FROM removing_notes));
             DELETE FROM card_state WHERE card_id IN (SELECT id FROM card WHERE document_id IN (SELECT id FROM removing_notes));
             DELETE FROM card WHERE document_id IN (SELECT id FROM removing_notes);
             DELETE FROM folder_source WHERE document_id IN (SELECT id FROM removing_notes);
             DELETE FROM folder_root WHERE id IN (SELECT root_id FROM removing_notes)
                AND NOT EXISTS (SELECT 1 FROM folder_source WHERE root_id=folder_root.id);
             DELETE FROM document WHERE id IN (SELECT id FROM removing_notes);
             DROP TABLE removing_notes;")?;
        tx.commit()?;
        self.discard_preview();
        Ok(())
    }
}

impl Library {
    pub fn first_active(&self, document: i64) -> Result<Option<i64>> {
        Ok(self
            .0
            .query_row(
                "SELECT id FROM card WHERE document_id=? AND archived=0 ORDER BY position LIMIT 1",
                [document],
                |r| r.get(0),
            )
            .optional()?)
    }
    /// Compare actual sections, independent of the current import preference.
    pub fn matches_text(&self, document: i64, name: &str, text: &str) -> Result<bool> {
        let cards = super::old_cards(&self.0, document)?;
        for level in 0..=6 {
            let parts = crate::parse::with_level(name, text, level)?;
            let mut active = cards.iter().filter(|c| !c.archived);
            if parts.iter().all(|s| {
                active
                    .next()
                    .is_some_and(|c| c.title == s.title && c.body == s.body && c.trail == s.trail)
            }) && active.next().is_none()
            {
                return Ok(true);
            }
            if name.to_ascii_lowercase().ends_with(".txt") {
                break;
            }
        }
        Ok(false)
    }
}
