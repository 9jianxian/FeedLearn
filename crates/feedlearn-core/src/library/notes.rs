//! Imported notes only. Removing a library entry never accesses the source file.
use super::{Error, Library, Result};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// A source row. Browsing and checking origins need no card aggregates.
#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct NoteEntry {
    pub id: i64,
    pub revision: i64,
    pub name: String,
    pub root: Option<String>,
    pub relative: Option<String>,
}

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

fn inventory(db: &Connection, only: Option<&[i64]>) -> Result<Vec<NoteInfo>> {
    // An optional "? IS NULL OR ..." forces a scan even in single-note mode.
    use rusqlite::types::Value;
    let (card_filter, doc_filter, parameter) = match only {
        Some([]) => return Ok(Vec::new()),
        Some([id]) => ("WHERE c.document_id=?1", "d.id=?1", Value::Integer(*id)),
        Some(ids) => (
            "WHERE c.document_id IN (SELECT value FROM json_each(?1))",
            "d.id IN (SELECT value FROM json_each(?1))",
            Value::Text(serde_json::to_string(ids).map_err(|_| Error::InvalidDecision)?),
        ),
        None => ("", "?1 IS NULL", Value::Null),
    };
    let mut stmt = db.prepare_cached(&format!(
        "SELECT d.id,d.revision,d.name,r.path,f.relative,
            coalesce(t.active,0),coalesce(t.archived,0),coalesce(t.favorites,0)
         FROM document d
         LEFT JOIN folder_source f ON f.document_id=d.id
         LEFT JOIN folder_root r ON r.id=f.root_id
         LEFT JOIN (
            SELECT c.document_id,
                count(*) FILTER (WHERE c.archived=0) AS active,
                count(*) FILTER (WHERE c.archived=1) AS archived,
                count(*) FILTER (WHERE s.favorite=1) AS favorites
            FROM card c LEFT JOIN card_state s ON s.card_id=c.id
            {card_filter}
            GROUP BY c.document_id
         ) t ON t.document_id=d.id
         WHERE {doc_filter} AND d.sample=0
           AND NOT EXISTS(SELECT 1 FROM rss_source WHERE document_id=d.id)
         ORDER BY d.id DESC",
    ))?;
    Ok(stmt
        .query_map([parameter], |r| {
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
    pub fn note_catalog(&self) -> Result<Vec<NoteEntry>> {
        let mut stmt = self.0.prepare(
            "SELECT d.id,d.revision,d.name,r.path,f.relative
             FROM document d
             LEFT JOIN folder_source f ON f.document_id=d.id
             LEFT JOIN folder_root r ON r.id=f.root_id
             WHERE d.sample=0 AND NOT EXISTS(SELECT 1 FROM rss_source WHERE document_id=d.id)
             ORDER BY d.id DESC",
        )?;
        Ok(stmt
            .query_map([], |r| {
                Ok(NoteEntry {
                    id: r.get(0)?,
                    revision: r.get(1)?,
                    name: r.get(2)?,
                    root: r.get(3)?,
                    relative: r.get(4)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?)
    }

    pub fn note_info(&self, id: i64) -> Result<Option<NoteInfo>> {
        Ok(self.note_selection(&[id])?.pop())
    }

    pub fn note_selection(&self, ids: &[i64]) -> Result<Vec<NoteInfo>> {
        inventory(&self.0, Some(ids))
    }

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
        inventory(&self.0, None)
    }

    /// Revalidate the entire confirmation before deleting any rows.
    pub fn remove_notes(&mut self, selection: &[NoteInfo]) -> Result<()> {
        if selection.is_empty() {
            return Err(Error::InvalidDecision);
        }
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let ids: Vec<_> = selection.iter().map(|n| n.id).collect();
        let mut live: HashMap<_, _> = inventory(&tx, Some(&ids))?
            .into_iter()
            .map(|n| (n.id, n))
            .collect();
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
        let whole = self.whole_note_layout(document)?;
        for level in 0..=6 {
            let parts = crate::parse::import_sections(name, text, level, whole)?;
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

impl Library {
    /// Suggestions only. Never merge notes based on a file name or a partial prefix.
    pub fn equivalent_sources(&self) -> Result<Vec<String>> {
        let draft = self.1.borrow();
        let Some(d) = draft.as_ref() else {
            return Ok(vec![]);
        };
        let Some(first) = d.sections.first() else {
            return Ok(vec![]);
        };
        let mut query=self.0.prepare(
            "SELECT d.id,d.name FROM document d JOIN card c ON c.id=(SELECT id FROM card WHERE document_id=d.id AND archived=0 ORDER BY position,id LIMIT 1)
            WHERE d.sample=0 AND d.name<>?1
            AND NOT EXISTS(SELECT 1 FROM rss_source WHERE document_id=d.id)
            AND c.body=?2 ORDER BY d.id DESC")?;
        let mut rows = query.query(rusqlite::params![d.name, first.body])?;
        let mut result = Vec::new();
        let mut sections = self.0.prepare(
            "SELECT body FROM card WHERE document_id=?1 AND archived=0 ORDER BY position,id",
        )?;
        while let Some(row) = rows.next()? {
            let id: i64 = row.get(0)?;
            let mut parts = sections.query([id])?;
            let mut same = true;
            for s in d.sections.iter() {
                if parts
                    .next()?
                    .map(|r| r.get::<_, String>(0))
                    .transpose()?
                    .as_ref()
                    != Some(&s.body)
                {
                    same = false;
                    break;
                }
            }
            if same && parts.next()?.is_none() {
                result.push(row.get(1)?);
                if result.len() >= 4 {
                    break;
                }
            }
        }
        Ok(result)
    }
    pub fn annotated_ids(&self, name: &str) -> Result<Vec<i64>> {
        let mut stmt=self.0.prepare("SELECT DISTINCT a.card_id FROM annotation a JOIN card c ON c.id=a.card_id JOIN document d ON c.document_id=d.id WHERE d.name=?1")?;
        Ok(stmt
            .query_map([name], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?)
    }
}

#[test]
fn duplicate_advice_checks_the_full_draft_and_changes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Library::open(dir.path().join("db.sqlite")).unwrap();
    let body = "# First\nOne\n# Second\nTwo";
    db.import("first.md", body, 0).unwrap();
    db.preview("next.md", body).unwrap();
    assert_eq!(db.equivalent_sources().unwrap(), vec!["first.md"]);
    db.preview("next.md", &body.replace("Two", "Different"))
        .unwrap();
    assert!(db.equivalent_sources().unwrap().is_empty());
    assert_eq!(db.notes().unwrap().len(), 1);
}

impl Library {
    /// Only accept a checked backup. Never overwrite a surviving note or import source permissions.
    pub fn restore_missing(&mut self, source: &Library, note: i64) -> Result<()> {
        let name = source.note_info(note)?.ok_or(Error::Stale)?.name;
        if self.0.query_row(
            "SELECT EXISTS(SELECT 1 FROM document WHERE name=?)",
            [&name],
            |r| r.get::<_, bool>(0),
        )? {
            return Err(Error::Stale);
        }
        let path = source
            .0
            .path()
            .filter(|p| !p.is_empty())
            .ok_or(Error::Incomplete)?;
        let keys=source.0.prepare("SELECT DISTINCT digest FROM picture_copy p JOIN card c ON c.id=p.card_id WHERE c.document_id=?")?.query_map([note],|r|r.get::<_,String>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
        let from = source.store()?;
        let to = self.store()?;
        for key in keys {
            let data = from.read(&key)?;
            if to.save(&data)? != key || to.read(&key)? != data {
                return Err(Error::Incomplete);
            }
        }
        self.0.execute("ATTACH DATABASE ? AS rescued", [path])?;
        let result = (|| -> Result<()> {
            let tx = self
                .0
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            if tx.execute("INSERT INTO main.document(name,sample,revision) SELECT name,0,revision FROM rescued.document WHERE id=?1 AND name=?2 AND sample=0",rusqlite::params![note,name])?!=1{return Err(Error::Stale);}
            let new_id = tx.last_insert_rowid();
            let params = rusqlite::params![note, new_id];
            tx.execute("INSERT INTO main.folder_source SELECT ?2,r.id,f.relative,f.digest FROM rescued.folder_source f JOIN rescued.folder_root old ON old.id=f.root_id JOIN main.folder_root r ON r.path=old.path WHERE f.document_id=?1",params)?;
            tx.execute(
                "DELETE FROM main.document_arrival WHERE document_id=?",
                [new_id],
            )?;
            tx.execute("INSERT INTO main.document_arrival SELECT ?2,arrived FROM rescued.document_arrival WHERE document_id=?1", params)?;
            tx.execute("INSERT INTO main.note_context SELECT ?2,content,modified,updated FROM rescued.note_context WHERE document_id=?1", params)?;
            tx.execute("INSERT INTO main.document_snapshot SELECT ?2,content FROM rescued.document_snapshot WHERE document_id=?1", params)?;
            tx.execute("INSERT INTO main.pdf_rules SELECT ?2,pages,length,sentences FROM rescued.pdf_rules WHERE document_id=?1",params)?;
            tx.execute("INSERT INTO main.picture_mode SELECT ?2 FROM rescued.picture_mode WHERE document_id=?1",params)?;
            tx.execute_batch(
                "CREATE TEMP TABLE remap(old INTEGER PRIMARY KEY,fresh INTEGER UNIQUE);",
            )?;
            tx.execute("INSERT INTO remap SELECT id,(SELECT coalesce(max(id),0) FROM main.card)+row_number() OVER(ORDER BY id) FROM rescued.card WHERE document_id=?",[note])?;
            tx.execute("INSERT INTO main.card SELECT fresh,?1,position,title,trail,body,archived FROM rescued.card JOIN remap ON old=id",[new_id])?;
            tx.execute_batch("INSERT INTO main.study_label(kind,name,color) SELECT DISTINCT l.kind,l.name,l.color FROM rescued.study_label l JOIN rescued.study_member m ON m.label_id=l.id JOIN remap ON old=m.card_id WHERE true ON CONFLICT(kind,name) DO NOTHING;
          INSERT INTO main.study_member SELECT fresh,l.id FROM rescued.study_member m JOIN remap ON old=m.card_id JOIN rescued.study_label t ON t.id=m.label_id JOIN main.study_label l ON t.kind=l.kind AND l.name=t.name;
          INSERT INTO main.annotation(card_id,quote,memo,anchor,start) SELECT fresh,quote,memo,anchor,start FROM rescued.annotation JOIN remap ON old=card_id;")?;
            for (table, fields) in [
                ("passage_check", "block,offset,quote,revision"),
                ("card_state", "favorite,mastered,dismissed,last_read,later"),
                ("recall", "rating"),
                ("review_plan", "due,streak"),
                ("flag_dates", "favorite,later"),
                ("study_day", "day,opens,seconds"),
                ("review_day", "day,forgot,familiar,learned"),
                ("figure", "ordinal,anchor,src,alt"),
                ("picture_copy", "src,digest"),
            ] {
                tx.execute_batch(&format!("INSERT INTO main.{table}(card_id,{fields}) SELECT fresh,{fields} FROM rescued.{table} JOIN remap ON old=card_id;"))?;
            }
            tx.execute("INSERT INTO main.document_progress SELECT ?1,fresh,fingerprint,percent,page,updated FROM rescued.document_progress JOIN remap ON old=card_id",[new_id])?;
            tx.execute_batch("DROP TABLE remap;")?;
            tx.commit()?;
            Ok(())
        })();
        self.0.execute_batch("DETACH DATABASE rescued")?;
        result
    }
}
#[test]
fn recover_one_keeps_newer_notes_and_rekeys_annotations() {
    let temp = tempfile::tempdir().unwrap();
    let mut old = Library::open(temp.path().join("backup.db")).unwrap();
    old.import("lost.md", "# Title\nMy note", 0).unwrap();
    let note = old.notes().unwrap()[0].id;
    let id = old.first_active(note).unwrap().unwrap();
    old.mark(id, crate::Action::Favorite, true).unwrap();
    old.0
        .execute("INSERT INTO annotation VALUES(1,?1,'','keep','',0)", [id])
        .unwrap();
    old.save_progress(id, 1, 50, 0).unwrap();
    let mut live = Library::open(":memory:").unwrap();
    live.import("kept.md", "# Title\nMy new note", 0).unwrap();
    live.restore_missing(&old, note).unwrap();
    assert_eq!(live.notes().unwrap().len(), 2);
    assert_eq!(live.detail(id).unwrap(), "My new note");
    let restored = live.annotated_ids("lost.md").unwrap()[0];
    assert_ne!(restored, id);
    assert_eq!(live.progress_for(restored).unwrap().unwrap().2, 50);
    assert_eq!(live.notes().unwrap()[0].favorites, 1);
    assert!(live.restore_missing(&old, note).is_err());
}
