use crate::{
    Error, Result,
    parse::{Section, parse},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, VecDeque},
    path::Path,
    time::Duration,
};

pub struct Library(Connection);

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
/// favorite=1, mastered=2, dismissed=4. Summaries are fetched separately.
#[derive(Serialize)]
pub struct IndexShelf {
    pub documents: Vec<IndexDocument>,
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
}

#[derive(Debug, Default, Serialize, PartialEq, Eq)]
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
    pub candidates: Vec<OldCardView>,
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
        let mut db = Connection::open(path)?;
        db.busy_timeout(Duration::from_secs(3))?;
        db.pragma_update(None, "foreign_keys", true)?;
        let _: String = db.query_row("PRAGMA journal_mode = WAL", [], |r| r.get(0))?;
        let tx = db.transaction()?;
        match tx.pragma_query_value(None, "user_version", |r| r.get::<_, u32>(0))? {
            0 => {
                tx.execute_batch(include_str!("../migrations/001.sql"))?;
                let name = "学习手记.md";
                tx.execute("INSERT INTO document(name,sample) VALUES(?1,1)", [name])?;
                let document_id = tx.last_insert_rowid();
                insert_sections(&tx, document_id, &parse(name, include_str!("sample.md"))?)?;
            }
            1 => {}
            _ => return Err(Error::Version),
        }
        tx.commit()?;
        Ok(Self(db))
    }

    pub fn preview(&self, name: &str, content: &str) -> Result<Preview> {
        self.review(name, content, &[])
    }

    /// Compute the complete, side-effect free update plan. Decisions only
    /// resolve existing conflict groups; unresolved conflicts remain in counts.
    pub fn review(&self, name: &str, content: &str, decisions: &[Decision]) -> Result<Preview> {
        let sections = parse(name, content)?;
        let (doc_id, revision) = match document(&self.0, name)? {
            Some((id, revision)) => (Some(id), revision),
            None => (None, 0),
        };
        let old = match doc_id {
            Some(id) => old_cards(&self.0, id)?,
            None => Vec::new(),
        };
        let plan = plan_import(&old, &sections, decisions)?;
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
        let sections = parse(name, content)?;
        let old = match document(&self.0, name)?.map(|(id, _)| id) {
            Some(id) => old_cards(&self.0, id)?,
            None => Vec::new(),
        };
        let plan = plan_import(&old, &sections, decisions)?;
        let section = sections.get(index).ok_or(Error::InvalidDecision)?;
        let item = &plan.items[index];
        let matched = item.old.map(|old_index| card_view(&old[old_index]));
        let candidates = match item.group {
            Some(group) => plan.groups[group]
                .candidates
                .iter()
                .map(|old_index| card_view(&old[*old_index]))
                .collect(),
            None => Vec::new(),
        };
        Ok(ReviewDetail {
            new: SectionView {
                title: section.title.clone(),
                trail: section.trail.clone(),
                body: section.body.clone(),
            },
            old: matched,
            candidates,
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
        let parts = parse(name, content)?;
        let tx = self.0.transaction()?;
        let (doc_id, existing) = match document(&tx, name)? {
            Some((id, v)) if v == revision => (id, true),
            None if revision == 0 => {
                tx.execute("INSERT INTO document(name) VALUES(?1)", [name])?;
                (tx.last_insert_rowid(), false)
            }
            _ => return Err(Error::Stale),
        };
        let old = if existing {
            old_cards(&tx, doc_id)?
        } else {
            Vec::new()
        };
        let plan = plan_import(&old, &parts, decisions)?;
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
            let id = match plan.items[position as usize].old {
                Some(old_index) => {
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
                None => {
                    tx.execute(
                        "INSERT INTO card(document_id,position,title,trail,body) VALUES(?1,?2,?3,?4,?5)",
                        params![doc_id, position, section.title, section.trail, section.body],
                    )?;
                    let id = tx.last_insert_rowid();
                    tx.execute("INSERT INTO card_state(card_id) VALUES(?1)", [id])?;
                    id
                }
            };
            first.get_or_insert(id);
        }
        let first = first.ok_or(Error::Empty)?;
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
                    s.favorite,s.mastered,s.dismissed,s.last_read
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
                    u8::from(favorite) | (u8::from(mastered) << 1) | (u8::from(dismissed) << 2),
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
        Ok(IndexShelf {
            documents,
            cards,
            current,
        })
    }

    pub fn summary(&self, id: i64) -> Result<String> {
        self.0
            .query_row(
                "SELECT substr(body,1,800) FROM card WHERE id=?1 AND archived=0",
                [id],
                |r| r.get(0),
            )
            .optional()?
            .ok_or(Error::Stale)
    }

    pub fn detail(&self, id: i64) -> Result<String> {
        Ok(self.0.query_row(
            "SELECT body FROM card WHERE id=?1 AND archived=0",
            [id],
            |r| r.get(0),
        )?)
    }

    pub fn mark(&mut self, id: i64, action: Action, value: bool) -> Result<()> {
        let tx = self.0.transaction()?;
        match action {
            Action::Resume => set_resume(&tx, id)?,
            _ => {
                let field = match action {
                    Action::Favorite => "favorite=?2",
                    Action::Mastered => "mastered=?2",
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
        tx.commit()?;
        Ok(id)
    }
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
    })
}

/// Build an O(n) matching plan without writing. Tiers use only deterministic
/// identities: exact section first, then a unique body, then a unique heading.
/// Any ambiguous group is reserved for an explicit human decision.
fn plan_import(
    old: &[OldCard],
    sections: &[Section],
    decisions: &[Decision],
) -> Result<PlannedImport> {
    let n = sections.len();
    let m = old.len();
    let mut items: Vec<Option<PlannedItem>> = vec![None; n];
    let mut available = vec![true; m];
    let mut assigned = vec![false; m];
    let mut groups: Vec<PlannedGroup> = Vec::new();

    // 1. Exact trail + title + body. Active versions win over older archives.
    let mut active_exact: HashMap<(String, String, String), VecDeque<usize>> = HashMap::new();
    let mut archived_exact: HashMap<(String, String, String), VecDeque<usize>> = HashMap::new();
    for (index, card) in old.iter().enumerate() {
        let key = (card.trail.clone(), card.title.clone(), card.body.clone());
        if card.archived {
            archived_exact.entry(key).or_default().push_back(index);
        } else {
            active_exact.entry(key).or_default().push_back(index);
        }
    }
    for (index, section) in sections.iter().enumerate() {
        let key = (
            section.trail.clone(),
            section.title.clone(),
            section.body.clone(),
        );
        let found = active_exact
            .get_mut(&key)
            .and_then(VecDeque::pop_front)
            .or_else(|| archived_exact.get_mut(&key).and_then(VecDeque::pop_front));
        if let Some(old_index) = found {
            available[old_index] = false;
            assigned[old_index] = true;
            let mut item = matched(old, old_index, index);
            if !old[old_index].archived {
                item.change = ChangeKind::Unchanged;
            }
            items[index] = Some(item);
        }
    }

    // 2. A unique remaining body identifies title/hierarchy-only edits.
    let mut by_body: HashMap<String, Vec<usize>> = HashMap::new();
    let mut body_order = Vec::new();
    for (index, section) in sections.iter().enumerate() {
        if items[index].is_none() {
            if !by_body.contains_key(&section.body) {
                body_order.push(section.body.clone());
            }
            by_body.entry(section.body.clone()).or_default().push(index);
        }
    }
    for body in body_order {
        let pending = &by_body[&body];
        let candidates = body_candidates(old, &available, &body);
        if candidates.is_empty() {
            continue;
        }
        for index in &candidates {
            available[*index] = false;
        }
        if candidates.len() == 1 && pending.len() == 1 {
            let old_index = candidates[0];
            assigned[old_index] = true;
            items[pending[0]] = Some(matched(old, old_index, pending[0]));
        } else {
            let reason = if candidates.len() > 1 {
                format!(
                    "有 {} 张旧卡的正文相同，无法唯一确定应由哪一张继承",
                    candidates.len()
                )
            } else {
                format!(
                    "同一段旧正文对应 {} 个新章节，无法唯一确定归属",
                    pending.len()
                )
            };
            let group = groups.len();
            groups.push(PlannedGroup { reason, candidates });
            for index in pending {
                items[*index] = Some(conflict(group));
            }
        }
    }

    // 3. A unique remaining trail + title covers ordinary body edits.
    let mut by_heading: HashMap<(String, String), Vec<usize>> = HashMap::new();
    let mut heading_order = Vec::new();
    for (index, section) in sections.iter().enumerate() {
        if items[index].is_none() {
            let key = (section.trail.clone(), section.title.clone());
            if !by_heading.contains_key(&key) {
                heading_order.push(key.clone());
            }
            by_heading.entry(key).or_default().push(index);
        }
    }
    for key in heading_order {
        let pending = &by_heading[&key];
        let candidates = heading_candidates(old, &available, &key);
        if candidates.is_empty() {
            continue;
        }
        for index in &candidates {
            available[*index] = false;
        }
        if candidates.len() == 1 && pending.len() == 1 {
            let old_index = candidates[0];
            assigned[old_index] = true;
            items[pending[0]] = Some(matched(old, old_index, pending[0]));
        } else {
            let reason = if candidates.len() > 1 {
                format!(
                    "“{}”有 {} 张候选旧卡，无法可靠确定应由哪一张继承",
                    key.1,
                    candidates.len()
                )
            } else {
                format!(
                    "“{}”的 {} 个新章节对应 1 张候选旧卡，需要逐项确认",
                    key.1,
                    pending.len()
                )
            };
            let group = groups.len();
            groups.push(PlannedGroup { reason, candidates });
            for index in pending {
                items[*index] = Some(conflict(group));
            }
        }
    }

    // 4. Replacing deleted chapters with unrelated new ones is ambiguous too:
    // ask instead of silently archiving one and creating the other.
    let remaining_new: Vec<usize> = items
        .iter()
        .enumerate()
        .filter_map(|(index, item)| item.is_none().then_some(index))
        .collect();
    let remaining_active: Vec<usize> = old
        .iter()
        .enumerate()
        .filter_map(|(index, card)| (available[index] && !card.archived).then_some(index))
        .collect();
    if !remaining_new.is_empty() && !remaining_active.is_empty() {
        for index in &remaining_active {
            available[*index] = false;
        }
        let reason = format!(
            "旧版本有 {} 张卡片未匹配，同时出现 {} 个新章节，需要确认是否继承学习状态",
            remaining_active.len(),
            remaining_new.len()
        );
        let group = groups.len();
        groups.push(PlannedGroup {
            reason,
            candidates: remaining_active,
        });
        for index in remaining_new {
            items[index] = Some(conflict(group));
        }
    } else {
        for index in remaining_new {
            items[index] = Some(PlannedItem {
                old: None,
                change: ChangeKind::Added,
                moved: false,
                resolved: true,
                inherit_id: None,
                group: None,
            });
        }
    }

    // 5. Apply explicit decisions. Absence means "still unresolved"; None is
    // an explicit "import as new". One old card can be inherited at most once.
    let mut choices: HashMap<usize, Option<i64>> = HashMap::new();
    for decision in decisions {
        if decision.index >= n || choices.insert(decision.index, decision.old_id).is_some() {
            return Err(Error::InvalidDecision);
        }
    }
    for (index, item) in items.iter_mut().enumerate() {
        let item = item.as_mut().expect("all items classified");
        let Some(group_index) = item.group else {
            if choices.contains_key(&index) {
                return Err(Error::InvalidDecision);
            }
            continue;
        };
        let Some(choice) = choices.get(&index) else {
            continue;
        };
        match choice {
            None => {
                item.change = ChangeKind::Added;
                item.resolved = true;
            }
            Some(card_id) => {
                let group = &groups[group_index];
                let old_index = group
                    .candidates
                    .iter()
                    .copied()
                    .find(|candidate| old[*candidate].id == *card_id)
                    .ok_or(Error::InvalidDecision)?;
                if assigned[old_index] {
                    return Err(Error::DuplicateInherit);
                }
                assigned[old_index] = true;
                item.old = Some(old_index);
                item.inherit_id = Some(*card_id);
                item.moved = old[old_index].position != index as i64;
                item.change = if old[old_index].archived {
                    ChangeKind::Restored
                } else {
                    ChangeKind::Modified
                };
                item.resolved = true;
            }
        }
    }

    let mut counts = ReviewCounts::default();
    for item in items.iter().flatten() {
        match item.change {
            ChangeKind::Added => counts.added += 1,
            ChangeKind::Modified => counts.modified += 1,
            ChangeKind::Unchanged => counts.unchanged += 1,
            ChangeKind::Restored => counts.restored += 1,
            ChangeKind::Conflict => counts.conflicts += 1,
        }
    }
    counts.to_archive = old
        .iter()
        .enumerate()
        .filter(|(index, card)| !card.archived && !assigned[*index])
        .count();
    Ok(PlannedImport {
        items: items
            .into_iter()
            .map(|item| item.expect("classified"))
            .collect(),
        groups,
        counts,
    })
}

fn conflict(group: usize) -> PlannedItem {
    PlannedItem {
        old: None,
        change: ChangeKind::Conflict,
        moved: false,
        resolved: false,
        inherit_id: None,
        group: Some(group),
    }
}

fn body_candidates(old: &[OldCard], available: &[bool], body: &str) -> Vec<usize> {
    let active = old
        .iter()
        .enumerate()
        .filter(|(index, card)| available[*index] && !card.archived && card.body == body)
        .map(|(index, _)| index)
        .collect::<Vec<_>>();
    if !active.is_empty() {
        return active;
    }
    old.iter()
        .enumerate()
        .filter(|(index, card)| available[*index] && card.archived && card.body == body)
        .map(|(index, _)| index)
        .collect()
}

fn heading_candidates(old: &[OldCard], available: &[bool], key: &(String, String)) -> Vec<usize> {
    let matches = |card: &OldCard| card.trail == key.0 && card.title == key.1;
    let active = old
        .iter()
        .enumerate()
        .filter(|(index, card)| available[*index] && !card.archived && matches(card))
        .map(|(index, _)| index)
        .collect::<Vec<_>>();
    if !active.is_empty() {
        return active;
    }
    old.iter()
        .enumerate()
        .filter(|(index, card)| available[*index] && card.archived && matches(card))
        .map(|(index, _)| index)
        .collect()
}
