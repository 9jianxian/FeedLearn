pub mod discovery;
mod excerpt;
pub mod feeds;
mod flag_edit;
pub mod folder;
pub mod learning;
mod matching;
pub mod media;
mod notes;
pub mod pdf;
pub mod pictures;
mod profile;
pub mod study;
pub use notes::{NoteInfo, NoteOrigin};
pub mod archive;
mod reconcile;
#[cfg(feature = "legacy-transfer-tests")]
pub mod transfer;
use crate::{
    Error, Result,
    parse::{Section, parse},
};
use matching::plan_import;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::{path::Path, time::Duration};

pub type ProgressPoint = (i64, i32, i32, i32, i64);
pub struct Library(
    Connection,
    std::cell::RefCell<Option<Draft>>,
    std::cell::OnceCell<tempfile::TempDir>,
    u8,
);

struct Draft {
    name: String,
    text: String,
    sections: std::sync::Arc<[Section]>,
    partial_pdf: bool,
    pdf_rules: Option<pdf::PdfRules>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    pub id: i64,
    pub name: String,
    pub sample: bool,
    pub title: String,
    pub trail: String,
    pub summary: String,
    pub favorite: bool,
    pub mastered: bool,
    pub dismissed: bool,
    pub last_read: Option<i64>,
}

#[derive(Serialize)]
pub struct Shelf {
    pub cards: Vec<Card>,
    pub current: Option<i64>,
}

/// Compact startup metadata. Field names are omitted from the wire format:
/// documents are `[id, name, sample]`; cards are
/// `[id, documentId, title, trail, flags, lastRead]`, where flags is the bitmask
/// favorite=1, mastered=2, dismissed=4, later=8. Summaries are fetched separately.
#[derive(Serialize)]
pub struct IndexShelf {
    pub documents: Vec<IndexDocument>,
    pub subscriptions: Vec<i64>,
    pub cards: Vec<IndexCard>,
    pub current: Option<i64>,
}

#[derive(Serialize)]
pub struct IndexDocument(pub i64, pub String, pub bool);

#[derive(Serialize)]
pub struct IndexCard(
    pub i64,
    pub i64,
    pub String,
    pub String,
    pub u8,
    pub Option<i64>,
);

#[derive(Debug, Serialize, Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Favorite,
    Mastered,
    Dismissed,
    Later,
    Read,
    Resume,
}

#[derive(Debug, Serialize)]
pub struct Preview {
    pub titles: Vec<String>,
    pub revision: i64,
    pub counts: ReviewCounts,
    pub items: Vec<ReviewItem>,
    pub groups: Vec<CandidateGroup>,
    #[serde(rename = "pendingArchives")]
    pub pending_archives: Vec<PendingArchive>,
}

#[derive(Debug, Serialize)]
pub struct PendingArchive {
    #[serde(flatten)]
    pub card: Candidate,
    pub tentative: bool,
}

#[derive(Debug, Default, Serialize, PartialEq, Eq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ReviewCounts {
    pub added: usize,
    pub modified: usize,
    pub unchanged: usize,
    pub restored: usize,
    pub to_archive: usize,
    pub conflicts: usize,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ChangeKind {
    Added,
    Modified,
    Unchanged,
    Restored,
    Conflict,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewItem {
    pub length: usize,
    pub index: usize,
    pub title: String,
    pub trail: String,
    pub change: ChangeKind,
    pub old_id: Option<i64>,
    pub moved: bool,
    pub resolved: bool,
    pub inherit_id: Option<i64>,
    pub group: Option<usize>,
}

#[derive(Debug, Serialize)]
pub struct CandidateGroup {
    pub reason: String,
    pub candidates: Vec<Candidate>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub id: i64,
    pub title: String,
    pub trail: String,
    pub favorite: bool,
    pub mastered: bool,
    pub dismissed: bool,
    pub last_read: Option<i64>,
    pub archived: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewDetail {
    pub new: SectionView,
    pub old: Option<OldCardView>,
}

#[derive(Debug, Serialize)]
pub struct SectionView {
    pub title: String,
    pub trail: String,
    pub body: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OldCardView {
    pub id: i64,
    pub title: String,
    pub trail: String,
    pub body: String,
    pub favorite: bool,
    pub mastered: bool,
    pub dismissed: bool,
    pub last_read: Option<i64>,
    pub archived: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct Decision {
    pub index: usize,
    pub old_id: Option<i64>,
}

impl Library {
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        Self::initialize(path.as_ref(), Connection::open(path.as_ref())?, true)
    }

    fn open_existing(path: &Path) -> Result<Self> {
        let db = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        Self::initialize(path, db, false)
    }

    fn initialize(path: &Path, mut db: Connection, allow_new: bool) -> Result<Self> {
        db.busy_timeout(Duration::from_secs(3))?;
        // TEMP tables, sorters and statement journals must work even if the
        // Windows temp directory is inaccessible to the interactive user.
        db.pragma_update(None, "temp_store", "MEMORY")?;
        db.pragma_update(None, "foreign_keys", true)?;
        let _: String = db.query_row("PRAGMA journal_mode = WAL", [], |r| r.get(0))?;
        let version = db.pragma_query_value(None, "user_version", |r| r.get::<_, u32>(0))?;
        if version == 0 && !allow_new {
            return Err(Error::Incomplete);
        }
        if matches!(version, 1..=13) {
            // Use SQLite's backup API so the snapshot includes committed WAL pages.
            let mut copy = path.as_os_str().to_owned();
            let stamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos();
            copy.push(format!(".pre-v14-{stamp}.db"));
            std::fs::File::create_new(&copy)?;
            db.backup(rusqlite::MAIN_DB, Path::new(&copy), None)?;
        }
        let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let current = tx.pragma_query_value(None, "user_version", |r| r.get::<_, u32>(0))?;
        if current != version {
            return Err(Error::Stale);
        }
        match current {
            0 => {
                tx.execute_batch(include_str!("../migrations/001.sql"))?;
                let name = "学习手记.md";
                tx.execute("INSERT INTO document(name,sample) VALUES(?1,1)", [name])?;
                let document_id = tx.last_insert_rowid();
                insert_sections(&tx, document_id, &parse(name, include_str!("sample.md"))?)?;
            }
            1..=14 => {}
            _ => return Err(Error::Version),
        }
        if current < 2 {
            tx.execute_batch(include_str!("../migrations/002.sql"))?;
        }
        if current < 3 {
            tx.execute_batch(include_str!("../migrations/003.sql"))?;
        }
        if current < 4 {
            tx.execute_batch(include_str!("../migrations/004.sql"))?;
        }
        if current < 5 {
            tx.execute_batch(include_str!("../migrations/005.sql"))?;
        }
        if current < 6 {
            tx.execute_batch(include_str!("../migrations/006.sql"))?;
        }
        if current < 7 {
            tx.execute_batch(include_str!("../migrations/007.sql"))?;
        }
        if current < 8 {
            tx.execute_batch(include_str!("../migrations/008.sql"))?;
        }
        if current < 9 {
            tx.execute_batch(include_str!("../migrations/009.sql"))?;
        }
        if current < 10 {
            tx.execute_batch(include_str!("../migrations/010.sql"))?;
        }
        if current < 11 {
            tx.execute_batch(include_str!("../migrations/011.sql"))?;
        }
        if current < 12 {
            tx.execute_batch(include_str!("../migrations/012.sql"))?;
        }
        if current < 13 {
            tx.execute_batch(include_str!("../migrations/013.sql"))?;
        }
        if current < 14 {
            tx.execute_batch(include_str!("../migrations/014.sql"))?;
        }
        tx.commit()?;
        Ok(Self(db, Default::default(), Default::default(), 1))
    }

    pub fn set_markdown_level(&mut self, level: u8) -> Result<()> {
        if level > 6 {
            return Err(Error::InvalidDecision);
        }
        if self.3 != level {
            self.discard_preview();
            self.3 = level;
        }
        Ok(())
    }

    pub fn preview(&self, name: &str, content: &str) -> Result<Preview> {
        self.discard_preview();
        let sections = crate::parse::with_level(name, content, self.3)?;
        *self.1.borrow_mut() = Some(Draft {
            name: name.into(),
            text: content.into(),
            sections: sections.into(),
            partial_pdf: false,
            pdf_rules: None,
        });
        self.review(name, content, &[])
    }

    /// Filter the parsed sections of a first import only. Never interpret an
    /// omitted section as a request to archive an existing chapter.
    pub fn preview_subset(&self, name: &str, content: &str, omit: &[usize]) -> Result<Preview> {
        if document(&self.0, name)?.is_some() || name.to_ascii_lowercase().ends_with(".pdf") {
            return Err(Error::Stale);
        }
        let mut sections = crate::parse::with_level(name, content, self.3)?;
        let skip = omit
            .iter()
            .copied()
            .collect::<std::collections::BTreeSet<_>>();
        if skip.len() != omit.len()
            || skip.len() >= sections.len()
            || skip.last().is_some_and(|i| *i >= sections.len())
        {
            return Err(Error::InvalidDecision);
        }
        let mut i = 0;
        sections.retain(|_| {
            let keep = !skip.contains(&i);
            i += 1;
            keep
        });
        *self.1.borrow_mut() = Some(Draft {
            name: name.into(),
            text: content.into(),
            sections: sections.into(),
            partial_pdf: false,
            pdf_rules: None,
        });
        self.review(name, content, &[])
    }

    /// Stage a validated snapshot from the binary extractor. Only this exact
    /// snapshot may be saved, and cancelling revokes the preview.
    pub fn preview_pdf(
        &self,
        name: &str,
        sections: Vec<Section>,
        partial: bool,
    ) -> Result<Preview> {
        self.stage_pdf(name, sections, partial, pdf::PdfRules::default())
    }

    fn stage_pdf(
        &self,
        name: &str,
        sections: Vec<Section>,
        partial: bool,
        rules: pdf::PdfRules,
    ) -> Result<Preview> {
        self.discard_preview();
        if !name.to_ascii_lowercase().ends_with(".pdf")
            || name.chars().count() > 240
            || name.contains(['/', '\\', '\0'])
            || name[..name.len() - 4].trim().is_empty()
        {
            return Err(Error::Name);
        }
        if sections.is_empty()
            || sections.len() > pdf::MAX_CARDS
            || sections.iter().any(|s| {
                s.body.trim().is_empty()
                    || s.title.trim().is_empty()
                    || s.title.len() > 2048
                    || s.trail.len() > 2048
                    || pdf::page_number(&s.trail).is_none()
                    || [&s.title, &s.trail, &s.body]
                        .iter()
                        .any(|v| v.contains('\0'))
            })
            || sections.iter().map(|s| s.body.len()).sum::<usize>() > pdf::MAX_TEXT
        {
            return Err(Error::PdfLimit);
        }
        *self.1.borrow_mut() = Some(Draft {
            name: name.into(),
            text: String::new(),
            sections: sections.into(),
            partial_pdf: partial,
            pdf_rules: Some(rules),
        });
        let result = self.review(name, "", &[]);
        if result.is_err() {
            self.discard_preview();
        }
        result
    }

    /// Only immutable input is reused. Re-read current state for each plan.
    fn draft_sections(&self, name: &str, text: &str) -> Result<std::sync::Arc<[Section]>> {
        if let Some(draft) = self.1.borrow().as_ref()
            && draft.name == name
            && draft.text == text
        {
            return Ok(draft.sections.clone());
        }
        Ok(crate::parse::with_level(name, text, self.3)?.into())
    }

    pub fn discard_preview(&self) {
        self.1.borrow_mut().take();
    }

    pub fn review_body(&self, name: &str, revision: i64, id: i64) -> Result<String> {
        self.0
            .query_row(
                "SELECT c.body FROM card c JOIN document d ON d.id=c.document_id
             WHERE c.id=?1 AND d.name=?2 AND d.revision=?3 AND d.sample=0",
                params![id, name, revision],
                |row| row.get(0),
            )
            .optional()?
            .ok_or(Error::Stale)
    }

    /// Compute the complete, side-effect free update plan. Decisions only
    /// resolve existing conflict groups; unresolved conflicts remain in counts.
    pub fn review(&self, name: &str, content: &str, decisions: &[Decision]) -> Result<Preview> {
        let sections = self.draft_sections(name, content)?;
        let (doc_id, revision) = match document(&self.0, name)? {
            Some((id, revision)) => (Some(id), revision),
            None => (None, 0),
        };
        let old = match doc_id {
            Some(id) => old_cards(&self.0, id)?,
            None => Vec::new(),
        };
        let plan = plan_import(
            &old,
            &sections,
            decisions,
            name.to_ascii_lowercase().ends_with(".pdf"),
        )?;
        if plan.counts.conflicts == 0
            && self
                .1
                .borrow()
                .as_ref()
                .is_some_and(|draft| draft.partial_pdf && draft.name == name && content.is_empty())
        {
            protect_pdf(&old, &sections, &plan)?;
        }
        review_metadata(&sections, revision, &old, &plan)
    }

    /// Return bodies only for the one review item the user expanded.
    pub fn review_detail(
        &self,
        name: &str,
        content: &str,
        index: usize,
        decisions: &[Decision],
    ) -> Result<ReviewDetail> {
        let sections = self.draft_sections(name, content)?;
        let old = match document(&self.0, name)?.map(|(id, _)| id) {
            Some(id) => old_cards(&self.0, id)?,
            None => Vec::new(),
        };
        let plan = plan_import(
            &old,
            &sections,
            decisions,
            name.to_ascii_lowercase().ends_with(".pdf"),
        )?;
        let section = sections.get(index).ok_or(Error::InvalidDecision)?;
        let item = &plan.items[index];
        let matched = item
            .old
            .filter(|_| item.group.is_none())
            .map(|old_index| card_view(&old[old_index]));
        Ok(ReviewDetail {
            new: SectionView {
                title: section.title.clone(),
                trail: section.trail.clone(),
                body: section.body.clone(),
            },
            old: matched,
        })
    }

    pub fn import(&mut self, name: &str, content: &str, revision: i64) -> Result<i64> {
        self.import_with(name, content, revision, &[])
    }

    /// Apply a reviewed update atomically. A stale revision, unresolved
    /// conflict, invalid choice or database error rolls back every write.
    pub fn import_with(
        &mut self,
        name: &str,
        content: &str,
        revision: i64,
        decisions: &[Decision],
    ) -> Result<i64> {
        self.import_selected(name, content, revision, decisions, &[])
    }

    /// Retained cards must belong to the pending archive set of this revision.
    pub fn import_selected(
        &mut self,
        name: &str,
        content: &str,
        revision: i64,
        decisions: &[Decision],
        retained: &[i64],
    ) -> Result<i64> {
        self.import_media(
            name,
            content,
            revision,
            decisions,
            retained,
            &media::Plan::default(),
        )
    }

    pub fn import_media(
        &mut self,
        name: &str,
        content: &str,
        revision: i64,
        decisions: &[Decision],
        retained: &[i64],
        media: &media::Plan,
    ) -> Result<i64> {
        let draft = self.1.get_mut().take();
        let (parts, partial_pdf, rules): (std::sync::Arc<[Section]>, bool, _) =
            if name.to_ascii_lowercase().ends_with(".pdf") {
                let draft = draft
                    .filter(|d| d.name == name && d.pdf_rules.is_some() && content.is_empty())
                    .ok_or(Error::Stale)?;
                (draft.sections, draft.partial_pdf, draft.pdf_rules)
            } else if revision == 0
                && let Some(selected) =
                    draft.filter(|d| d.name == name && d.text == content && d.pdf_rules.is_none())
            {
                (selected.sections, false, None)
            } else {
                (
                    crate::parse::with_level(name, content, self.3)?.into(),
                    false,
                    None,
                )
            };
        let tx = self.0.transaction()?;
        let (doc_id, existing) = match document(&tx, name)? {
            Some((id, v)) if v == revision => (id, true),
            None if revision == 0 => {
                tx.execute("INSERT INTO document(name) VALUES(?1)", [name])?;
                (tx.last_insert_rowid(), false)
            }
            _ => return Err(Error::Stale),
        };
        tx.execute("DELETE FROM import_change", [])?;
        let first = write_sections(
            &tx,
            doc_id,
            existing,
            &parts,
            decisions,
            rules.as_ref().map(|_| partial_pdf),
            retained,
        )?;
        media.apply(&tx, doc_id, &parts, rules.as_ref())?;
        if let Some(rules) = rules {
            rules.write(&tx, doc_id)?;
        }
        let current = tx
            .query_row(
                "SELECT c.id FROM resume r JOIN card c ON c.id=r.card_id
             WHERE r.slot=1 AND c.document_id=?1 AND c.archived=0",
                [doc_id],
                |row| row.get(0),
            )
            .optional()?
            .unwrap_or(first);
        set_resume(&tx, current)?;
        tx.commit()?;
        Ok(current)
    }

    pub fn shelf(&self) -> Result<Shelf> {
        // Ordering a single joined result makes SQLite build a temporary B-tree
        // for every card. Documents are few, and each document's card query can
        // walk the existing (document_id, position) active index in order.
        let documents = {
            let mut stmt = self
                .0
                .prepare("SELECT id,name,sample FROM document ORDER BY sample,id DESC")?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, bool>(2)?,
                ))
            })?;
            rows.collect::<rusqlite::Result<Vec<_>>>()?
        };
        let mut stmt = self.0.prepare(
            "SELECT c.id,c.title,c.trail,
                    substr(c.body,1,800),
                    s.favorite,s.mastered,s.dismissed,s.last_read
             FROM card c JOIN card_state s ON c.id=s.card_id
             WHERE c.document_id=?1 AND c.archived=0 ORDER BY c.position",
        )?;
        let mut cards = Vec::new();
        for (document_id, name, sample) in documents {
            let rows = stmt.query_map([document_id], |r| {
                Ok(Card {
                    id: r.get(0)?,
                    name: name.clone(),
                    sample,
                    title: r.get(1)?,
                    trail: r.get(2)?,
                    summary: r.get(3)?,
                    favorite: r.get(4)?,
                    mastered: r.get(5)?,
                    dismissed: r.get(6)?,
                    last_read: r.get(7)?,
                })
            })?;
            for card in rows {
                cards.push(card?);
            }
        }
        let current = self
            .0
            .query_row("SELECT card_id FROM resume WHERE slot=1", [], |r| r.get(0))
            .optional()?;
        Ok(Shelf { cards, current })
    }

    /// Load compact card metadata without reading any summary or body.
    /// Call [`Self::summary`] only for the card about to be displayed.
    pub fn index(&self) -> Result<IndexShelf> {
        let documents = {
            let mut stmt = self
                .0
                .prepare("SELECT id,name,sample FROM document ORDER BY sample,id DESC")?;
            let rows =
                stmt.query_map([], |r| Ok(IndexDocument(r.get(0)?, r.get(1)?, r.get(2)?)))?;
            rows.collect::<rusqlite::Result<Vec<_>>>()?
        };
        let mut stmt = self.0.prepare(
            "SELECT c.id,c.document_id,c.title,c.trail,
                    s.favorite,s.mastered,s.dismissed,s.last_read,s.later
             FROM card c JOIN card_state s ON c.id=s.card_id
             WHERE c.document_id=?1 AND c.archived=0 ORDER BY c.position",
        )?;
        let mut cards = Vec::new();
        for document in &documents {
            let rows = stmt.query_map([document.0], |r| {
                let favorite: bool = r.get(4)?;
                let mastered: bool = r.get(5)?;
                let dismissed: bool = r.get(6)?;
                Ok(IndexCard(
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    u8::from(favorite)
                        | (u8::from(mastered) << 1)
                        | (u8::from(dismissed) << 2)
                        | (u8::from(r.get::<_, bool>(8)?) << 3),
                    r.get(7)?,
                ))
            })?;
            for card in rows {
                cards.push(card?);
            }
        }
        let current = self
            .0
            .query_row("SELECT card_id FROM resume WHERE slot=1", [], |r| r.get(0))
            .optional()?;
        let subscriptions = self
            .0
            .prepare("SELECT document_id FROM rss_source")?
            .query_map([], |r| r.get(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(IndexShelf {
            subscriptions,
            documents,
            cards,
            current,
        })
    }

    pub fn summary(&self, id: i64) -> Result<String> {
        self.0
            .query_row(
                "SELECT substr(c.body,1,4097),d.name,i.card_id IS NOT NULL
                 FROM card c JOIN document d ON d.id=c.document_id
                 LEFT JOIN rss_item i ON i.card_id=c.id WHERE c.id=?1 AND c.archived=0",
                [id],
                |r| {
                    let text: String = r.get(0)?;
                    let name: String = r.get(1)?;
                    Ok(excerpt::summary(&text, &name, r.get(2)?))
                },
            )
            .optional()?
            .ok_or(Error::Stale)
    }

    pub fn detail(&self, id: i64) -> Result<String> {
        Ok(self.0.query_row(
            "SELECT coalesce(i.content,c.body) FROM card c LEFT JOIN rss_item i ON i.card_id=c.id
             WHERE c.id=?1 AND c.archived=0",
            [id],
            |r| r.get(0),
        )?)
    }

    pub fn flag_dates(&self) -> Result<Vec<(i64, i64, i64)>> {
        let mut q = self
            .0
            .prepare("SELECT card_id,favorite,later FROM flag_dates")?;
        Ok(q.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<rusqlite::Result<_>>()?)
    }
    /// A clip is a single text card. Embedded blank lines are significant.
    pub fn collect_text(&mut self, text: &str) -> Result<i64> {
        if text.trim().is_empty() || text.contains('\0') || text.chars().count() > 32768 {
            return Err(Error::InvalidDecision);
        }
        let title: String = text
            .trim()
            .lines()
            .next()
            .unwrap_or_default()
            .chars()
            .take(48)
            .collect();
        let tx = self.0.transaction()?;
        tx.execute("INSERT INTO document(name) VALUES('Clips/new')", [])?;
        let doc = tx.last_insert_rowid();
        let safe: String = title
            .chars()
            .map(|c| {
                if c.is_control() || "\\/:*?\"<>|".contains(c) {
                    ' '
                } else {
                    c
                }
            })
            .collect();
        tx.execute(
            "UPDATE document SET name=?1 WHERE id=?2",
            params![format!("Clips/随手收集 {doc} · {safe}.txt"), doc],
        )?;
        let id = insert_sections(
            &tx,
            doc,
            &[Section {
                title,
                trail: String::new(),
                body: text.to_owned(),
            }],
        )?;
        tx.commit()?;
        Ok(id)
    }

    /// Active cards from the most recent confirmed note or folder change.
    pub fn import_changes(&self) -> Result<Vec<(i64, bool)>> {
        Ok(self.0.prepare("SELECT c.id,x.added FROM import_change x JOIN card c ON c.id=x.card_id WHERE archived=0 ORDER BY document_id,position")?.query_map([],|r|Ok((r.get(0)?,r.get(1)?)))?.collect::<rusqlite::Result<_>>()?)
    }
    pub fn shelf_layout(&self) -> Result<Option<String>> {
        Ok(self
            .0
            .query_row("SELECT layout FROM shelf_layout WHERE slot=1", [], |r| {
                r.get(0)
            })
            .optional()?)
    }
    pub fn save_layout(&mut self, layout: &str) -> Result<()> {
        self.0
            .execute("INSERT OR REPLACE INTO shelf_layout VALUES(1,?)", [layout])?;
        Ok(())
    }
    pub fn progress_for(&self, id: i64) -> Result<Option<ProgressPoint>> {
        Ok(self.0.query_row("SELECT p.card_id,p.fingerprint,p.percent,p.page,p.updated FROM document_progress p JOIN card c ON c.id=p.card_id AND c.document_id=p.document_id WHERE c.archived=0 AND p.document_id=(SELECT document_id FROM card WHERE id=?1)",[id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?))).optional()?)
    }
    pub fn save_progress(&mut self, id: i64, hash: i32, pct: i32, page: i32) -> Result<()> {
        let tx = self.0.transaction()?;
        if tx.execute("INSERT OR REPLACE INTO document_progress SELECT document_id,id,?2,?3,?4,CAST(unixepoch('subsec')*1000 AS INTEGER) FROM card WHERE id=?1 AND archived=0",params![id,hash,pct,page])?!=1{return Err(Error::Stale);}
        tx.execute("INSERT OR REPLACE INTO reading_anchor SELECT 1,card_id,fingerprint,percent,updated FROM document_progress WHERE card_id=?1",[id])?;
        tx.commit()?;
        Ok(())
    }
    pub fn anchor(&self) -> Result<Option<(i64, i32, u8)>> {
        Ok(self.0.query_row("SELECT card_id,fingerprint,percent FROM reading_anchor JOIN card ON id=card_id WHERE archived=0",[],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional()?)
    }
    pub fn save_anchor(&mut self, id: i64, hash: i32, percent: i32) -> Result<()> {
        self.0.execute("INSERT OR REPLACE INTO reading_anchor SELECT 1,id,?2,?3,CAST(unixepoch('subsec')*1000 AS INTEGER) FROM card WHERE id=?1 AND archived=0",params![id,hash,percent])?;
        Ok(())
    }

    pub fn mark(&mut self, id: i64, action: Action, value: bool) -> Result<()> {
        let tx = self.0.transaction()?;
        match action {
            Action::Resume => set_resume(&tx, id)?,
            _ => {
                let field = match action {
                    Action::Favorite => "favorite=?2",
                    Action::Mastered => "mastered=?2",
                    Action::Later => "later=?2",
                    Action::Dismissed => "dismissed=?2",
                    Action::Read => "last_read=CASE WHEN ?2 THEN unixepoch() ELSE NULL END",
                    Action::Resume => unreachable!(),
                };
                let updated=tx.execute(&format!("UPDATE card_state SET {field} WHERE card_id=?1 AND EXISTS(SELECT 1 FROM card WHERE id=?1 AND archived=0)"),params![id,value])?;
                if updated != 1 {
                    return Err(Error::Stale);
                }
            }
        }
        tx.commit()?;
        Ok(())
    }
    pub fn backup(&self, destination: &Path) -> Result<()> {
        if destination.exists() {
            return Err(Error::Exists);
        }
        self.0.backup(rusqlite::MAIN_DB, destination, None)?;
        Ok(())
    }

    /// List archived cards with their summaries. Bodies stay out of this list.
    pub fn archives(&self) -> Result<Vec<Card>> {
        let documents = {
            let mut stmt = self
                .0
                .prepare("SELECT id,name,sample FROM document ORDER BY sample,id DESC")?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, bool>(2)?,
                ))
            })?;
            rows.collect::<rusqlite::Result<Vec<_>>>()?
        };
        let mut stmt = self.0.prepare(
            "SELECT c.id,c.title,c.trail,substr(c.body,1,800),
                    s.favorite,s.mastered,s.dismissed,s.last_read
             FROM card c JOIN card_state s ON c.id=s.card_id
             WHERE c.document_id=?1 AND c.archived=1 ORDER BY c.id DESC",
        )?;
        let mut cards = Vec::new();
        for (document_id, name, sample) in documents {
            let rows = stmt.query_map([document_id], |r| {
                Ok(Card {
                    id: r.get(0)?,
                    name: name.clone(),
                    sample,
                    title: r.get(1)?,
                    trail: r.get(2)?,
                    summary: r.get(3)?,
                    favorite: r.get(4)?,
                    mastered: r.get(5)?,
                    dismissed: r.get(6)?,
                    last_read: r.get(7)?,
                })
            })?;
            for card in rows {
                cards.push(card?);
            }
        }
        Ok(cards)
    }

    pub fn archive_count(&self) -> Result<i64> {
        Ok(self
            .0
            .query_row("SELECT COUNT(*) FROM card WHERE archived=1", [], |r| {
                r.get(0)
            })?)
    }

    pub fn archive_detail(&self, id: i64) -> Result<String> {
        self.0
            .query_row(
                "SELECT body FROM card WHERE id=?1 AND archived=1",
                [id],
                |r| r.get(0),
            )
            .optional()?
            .ok_or(Error::NotArchived)
    }

    /// Restore one archived card at the end of its source. Refuse rather than
    /// duplicating a title that still exists in the active version. State is
    /// never merged or overwritten by this operation.
    pub fn restore(&mut self, id: i64) -> Result<i64> {
        let tx = self.0.transaction()?;
        Self::restore_in(&tx, id)?;
        tx.commit()?;
        Ok(id)
    }

    /// Validate each title in the same transaction, including earlier selections.
    pub fn restore_many(&mut self, ids: &[i64]) -> Result<usize> {
        if ids.is_empty() {
            return Err(Error::InvalidDecision);
        }
        let tx = self.0.transaction()?;
        for &id in ids {
            Self::restore_in(&tx, id)?;
        }
        tx.commit()?;
        Ok(ids.len())
    }

    fn restore_in(tx: &Connection, id: i64) -> Result<()> {
        let found: Option<(i64, String)> = tx
            .query_row(
                "SELECT document_id,title FROM card WHERE id=?1 AND archived=1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let Some((document_id, title)) = found else {
            return Err(Error::NotArchived);
        };
        let conflict: Option<i64> = tx
            .query_row(
                "SELECT id FROM card WHERE document_id=?1 AND archived=0
                 AND title=?2 COLLATE NOCASE LIMIT 1",
                params![document_id, title],
                |r| r.get(0),
            )
            .optional()?;
        if conflict.is_some() {
            return Err(Error::ArchiveConflict);
        }
        let position: i64 = tx.query_row(
            "SELECT COALESCE(MAX(position),-1)+1 FROM card
             WHERE document_id=?1 AND archived=0",
            [document_id],
            |r| r.get(0),
        )?;
        let changed = tx.execute(
            "UPDATE card SET archived=0,position=?2 WHERE id=?1 AND archived=1",
            params![id, position],
        )?;
        if changed != 1 {
            return Err(Error::Stale);
        }
        if tx.execute(
            "UPDATE document SET revision=revision+1 WHERE id=?1",
            [document_id],
        )? != 1
        {
            return Err(Error::Stale);
        }
        Ok(())
    }
}

fn protect_pdf(old: &[OldCard], parts: &[Section], plan: &PlannedImport) -> Result<()> {
    // A missing or undecodable page is not evidence of deletion. For
    // incomplete PDFs only accept updates preserving every active body.
    if plan.counts.to_archive > 0
        || plan.items.iter().zip(parts).any(|(item, new)| {
            item.old.is_some_and(|i| {
                !old[i].archived && !matching::added_spacing(&old[i].body, &new.body)
            })
        })
    {
        return Err(Error::PartialPdf);
    }
    Ok(())
}

fn write_sections(
    tx: &Connection,
    doc_id: i64,
    existing: bool,
    parts: &[Section],
    decisions: &[Decision],
    pdf: Option<bool>,
    retained: &[i64],
) -> Result<i64> {
    let old = if existing {
        old_cards(tx, doc_id)?
    } else {
        Vec::new()
    };
    let plan = plan_import(&old, parts, decisions, pdf.is_some())?;
    if pdf == Some(true) {
        protect_pdf(&old, parts, &plan)?;
    }
    if plan.counts.conflicts > 0 {
        return Err(Error::Unresolved);
    }
    if existing {
        tx.execute(
            "UPDATE document SET revision=revision+1 WHERE id=?1",
            [doc_id],
        )?;
        tx.execute(
            "UPDATE card SET archived=1 WHERE document_id=?1 AND archived=0",
            [doc_id],
        )?;
    }
    let mut first = None;
    for (position, section) in parts.iter().enumerate() {
        let position = position as i64;
        let item = &plan.items[position as usize];
        let id = match item.old {
            Some(old_index) if item.change != ChangeKind::Added => {
                let card_id = old[old_index].id;
                let updated = tx.execute(
                    "UPDATE card SET position=?2,title=?3,trail=?4,body=?5,archived=0
                         WHERE id=?1 AND document_id=?6",
                    params![
                        card_id,
                        position,
                        section.title,
                        section.trail,
                        section.body,
                        doc_id
                    ],
                )?;
                if updated != 1 {
                    return Err(Error::Stale);
                }
                card_id
            }
            copy_from => {
                tx.execute(
                        "INSERT INTO card(document_id,position,title,trail,body) VALUES(?1,?2,?3,?4,?5)",
                        params![doc_id, position, section.title, section.trail, section.body],
                    )?;
                let id = tx.last_insert_rowid();
                if let Some(source) = copy_from {
                    // Explicit inheritance from a different archived version never edits its row.
                    let copied = tx.execute(
                            "INSERT INTO card_state(card_id,favorite,mastered,dismissed,last_read,later)
                             SELECT ?1,favorite,mastered,dismissed,last_read,later FROM card_state WHERE card_id=?2",
                            params![id,old[source].id],
                        )?;
                    if copied != 1 {
                        return Err(Error::Stale);
                    }
                } else {
                    tx.execute("INSERT INTO card_state(card_id) VALUES(?1)", [id])?;
                }
                id
            }
        };
        let previous = item
            .old
            .filter(|_| item.change != ChangeKind::Added)
            .map(|i| &old[i]);
        if previous.is_none_or(|o| o.body != section.body) {
            tx.execute(
                "INSERT INTO import_change VALUES(?,?)",
                params![id, previous.is_none()],
            )?;
        }
        first.get_or_insert(id);
    }
    if !retained.is_empty() {
        if parts.len() + retained.len() > pdf::MAX_CARDS {
            return Err(Error::InvalidDecision);
        }
        let mut keep: std::collections::HashSet<_> = retained.iter().copied().collect();
        if keep.len() != retained.len() {
            return Err(Error::InvalidDecision);
        }
        let mut position = parts.len() as i64;
        for (j, _) in &plan.pending {
            let id = old[*j].id;
            if keep.remove(&id) {
                if tx.execute("UPDATE card SET archived=0,position=?1 WHERE document_id=?2 AND id=?3 AND archived=1",
                    params![position, doc_id, id])? != 1 {return Err(Error::Stale);}
                position += 1;
            }
        }
        if !keep.is_empty() {
            return Err(Error::InvalidDecision);
        }
    }
    let first = first.ok_or(Error::Empty)?;
    Ok(first)
}

fn set_resume(db: &Connection, id: i64) -> Result<()> {
    if db.execute("INSERT OR REPLACE INTO resume(slot,card_id) SELECT 1,id FROM card WHERE id=?1 AND archived=0",[id])?!=1 {return Err(Error::Stale);}
    Ok(())
}

fn document(db: &Connection, name: &str) -> Result<Option<(i64, i64)>> {
    let found = db
        .query_row(
            "SELECT id,revision,sample FROM document WHERE name=?1",
            [name],
            |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, bool>(2)?)),
        )
        .optional()?;
    match found {
        Some((_, _, true)) => Err(Error::Sample),
        _ => Ok(found.map(|(id, v, _)| (id, v))),
    }
}

#[derive(Clone)]
struct OldCard {
    id: i64,
    position: i64,
    title: String,
    trail: String,
    body: String,
    favorite: bool,
    mastered: bool,
    dismissed: bool,
    last_read: Option<i64>,
    archived: bool,
}

#[derive(Clone)]
struct PlannedItem {
    old: Option<usize>,
    change: ChangeKind,
    moved: bool,
    resolved: bool,
    inherit_id: Option<i64>,
    group: Option<usize>,
}

struct PlannedGroup {
    reason: String,
    candidates: Vec<usize>,
}

struct PlannedImport {
    items: Vec<PlannedItem>,
    groups: Vec<PlannedGroup>,
    counts: ReviewCounts,
    pending: Vec<(usize, bool)>,
}

fn insert_sections(db: &Connection, doc: i64, sections: &[Section]) -> Result<i64> {
    let mut first = None;
    for (position, section) in sections.iter().enumerate() {
        db.execute(
            "INSERT INTO card(document_id,position,title,trail,body) VALUES(?1,?2,?3,?4,?5)",
            params![
                doc,
                position as i64,
                section.title,
                section.trail,
                section.body
            ],
        )?;
        let id = db.last_insert_rowid();
        db.execute("INSERT INTO card_state(card_id) VALUES(?1)", [id])?;
        first.get_or_insert(id);
    }
    first.ok_or(Error::Empty)
}

fn old_cards(db: &Connection, doc: i64) -> Result<Vec<OldCard>> {
    let mut stmt = db.prepare(
        "SELECT c.id,c.position,c.title,c.trail,c.body,
                s.favorite,s.mastered,s.dismissed,s.last_read,c.archived
         FROM card c JOIN card_state s ON c.id=s.card_id
         WHERE c.document_id=?1 ORDER BY c.archived ASC,c.position ASC,c.id ASC",
    )?;
    let rows = stmt.query_map([doc], |r| {
        Ok(OldCard {
            id: r.get(0)?,
            position: r.get(1)?,
            title: r.get(2)?,
            trail: r.get(3)?,
            body: r.get(4)?,
            favorite: r.get(5)?,
            mastered: r.get(6)?,
            dismissed: r.get(7)?,
            last_read: r.get(8)?,
            archived: r.get(9)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn candidate(old: &OldCard) -> Candidate {
    Candidate {
        id: old.id,
        title: old.title.clone(),
        trail: old.trail.clone(),
        favorite: old.favorite,
        mastered: old.mastered,
        dismissed: old.dismissed,
        last_read: old.last_read,
        archived: old.archived,
    }
}

fn card_view(old: &OldCard) -> OldCardView {
    OldCardView {
        id: old.id,
        title: old.title.clone(),
        trail: old.trail.clone(),
        body: old.body.clone(),
        favorite: old.favorite,
        mastered: old.mastered,
        dismissed: old.dismissed,
        last_read: old.last_read,
        archived: old.archived,
    }
}

fn matched(old: &[OldCard], old_index: usize, position: usize) -> PlannedItem {
    let card = &old[old_index];
    PlannedItem {
        old: Some(old_index),
        change: if card.archived {
            ChangeKind::Restored
        } else {
            ChangeKind::Modified
        },
        moved: card.position != position as i64,
        resolved: true,
        inherit_id: None,
        group: None,
    }
}

fn review_metadata(
    sections: &[Section],
    revision: i64,
    old: &[OldCard],
    plan: &PlannedImport,
) -> Result<Preview> {
    let titles = sections
        .iter()
        .map(|section| section.title.clone())
        .collect();
    let groups = plan
        .groups
        .iter()
        .map(|group| CandidateGroup {
            reason: group.reason.clone(),
            candidates: group
                .candidates
                .iter()
                .map(|index| candidate(&old[*index]))
                .collect(),
        })
        .collect::<Vec<_>>();
    let items = sections
        .iter()
        .enumerate()
        .map(|(index, section)| {
            let item = &plan.items[index];
            ReviewItem {
                length: section.body.chars().count(),
                index,
                title: section.title.clone(),
                trail: section.trail.clone(),
                change: item.change,
                old_id: item.old.map(|old_index| old[old_index].id),
                moved: item.moved,
                resolved: item.resolved,
                inherit_id: item.inherit_id,
                group: item.group,
            }
        })
        .collect();
    Ok(Preview {
        titles,
        revision,
        counts: ReviewCounts {
            added: plan.counts.added,
            modified: plan.counts.modified,
            unchanged: plan.counts.unchanged,
            restored: plan.counts.restored,
            to_archive: plan.counts.to_archive,
            conflicts: plan.counts.conflicts,
        },
        items,
        groups,
        pending_archives: plan
            .pending
            .iter()
            .map(|&(i, tentative)| PendingArchive {
                card: candidate(&old[i]),
                tentative,
            })
            .collect(),
    })
}

#[cfg(test)]
#[test]
fn full_volume_during_update_keeps_original_state_on_reopen() {
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("limited.db");
    let mut db = Library::open(&path).unwrap();
    let id = db.import("test.md", "# Note\nbefore", 0).unwrap();
    db.mark(id, Action::Favorite, true).unwrap();
    // Limit only this disposable SQLite connection, never the host volume.
    let pages: i64 =
        db.0.query_row("PRAGMA page_count", [], |r| r.get(0))
            .unwrap();
    db.0.pragma_update(None, "max_page_count", pages).unwrap();
    let body = format!("# Note\n{}", "中文资料".repeat(30000));
    let revision = db.preview("test.md", &body).unwrap().revision;
    let result = db.import("test.md", &body, revision);
    assert!(
        matches!(result,Err(Error::Storage(ref e)) if e.sqlite_error_code()==Some(rusqlite::ErrorCode::DiskFull))
    );
    drop(db);
    let reopened = Library::open(&path).unwrap();
    assert_eq!(reopened.detail(id).unwrap(), "before");
    assert!(
        reopened
            .shelf()
            .unwrap()
            .cards
            .iter()
            .any(|c| c.id == id && c.favorite)
    );
    assert_eq!(
        reopened.preview("test.md", &body).unwrap().revision,
        revision
    );
}
