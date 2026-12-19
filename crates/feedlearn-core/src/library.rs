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

#[derive(Debug, Serialize, Deserialize, Clone)]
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
                replace(
                    &tx,
                    tx.last_insert_rowid(),
                    parse(name, include_str!("sample.md"))?,
                )?;
            }
            1 => {}
            _ => return Err(Error::Version),
        }
        tx.commit()?;
        Ok(Self(db))
    }

    pub fn preview(&self, name: &str, content: &str) -> Result<Preview> {
        let titles = parse(name, content)?.into_iter().map(|s| s.title).collect();
        let revision = document(&self.0, name)?.map_or(0, |(_, v)| v);
        Ok(Preview { titles, revision })
    }

    pub fn import(&mut self, name: &str, content: &str, revision: i64) -> Result<i64> {
        let parts = parse(name, content)?;
        let tx = self.0.transaction()?;
        let doc_id = match document(&tx, name)? {
            Some((id, v)) if v == revision => {
                tx.execute("UPDATE document SET revision=revision+1 WHERE id=?1", [id])?;
                id
            }
            None if revision == 0 => {
                tx.execute("INSERT INTO document(name) VALUES(?1)", [name])?;
                tx.last_insert_rowid()
            }
            _ => return Err(Error::Stale),
        };
        let first = replace(&tx, doc_id, parts)?;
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

// Match exact sections first. Edited text may inherit state only if its heading
// is unique in both versions. Retired sections stay archived with their state.
fn replace(db: &Connection, doc: i64, sections: Vec<Section>) -> Result<i64> {
    let mut exact = HashMap::<(String, String, String), VecDeque<i64>>::new();
    let mut old: HashMap<(String, String), Vec<i64>> = HashMap::new();
    let mut counts = HashMap::new();
    let mut stmt=db.prepare("SELECT id,trail,title,body FROM card WHERE document_id=?1 AND archived=0 ORDER BY position")?;
    let mut rows = stmt.query([doc])?;
    while let Some(r) = rows.next()? {
        let (id, trail, title, body): (i64, String, String, String) =
            (r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?);
        old.entry((trail.clone(), title.clone()))
            .or_default()
            .push(id);
        exact.entry((trail, title, body)).or_default().push_back(id);
    }
    for s in &sections {
        *counts.entry((&s.trail, &s.title)).or_insert(0usize) += 1;
    }
    db.execute(
        "UPDATE card SET archived=1 WHERE document_id=?1 AND archived=0",
        [doc],
    )?;
    let mut first = None;
    for (position, s) in sections.iter().enumerate() {
        let position = position as i64;
        let key = (s.trail.clone(), s.title.clone());
        let matched = exact
            .get_mut(&(key.0.clone(), key.1.clone(), s.body.clone()))
            .and_then(VecDeque::pop_front)
            .or_else(|| match old.get(&key)?.as_slice() {
                [id] if counts[&(&s.trail, &s.title)] == 1 => Some(*id),
                _ => None,
            });
        let id = if let Some(id) = matched {
            db.execute(
                "UPDATE card SET position=?2,body=?3,archived=0 WHERE id=?1",
                params![id, position, s.body],
            )?;
            id
        } else {
            db.execute(
                "INSERT INTO card(document_id,position,title,trail,body) VALUES(?1,?2,?3,?4,?5)",
                params![doc, position, s.title, s.trail, s.body],
            )?;
            let id = db.last_insert_rowid();
            db.execute("INSERT INTO card_state(card_id) VALUES(?1)", [id])?;
            id
        };
        first.get_or_insert(id);
    }
    first.ok_or(Error::Empty)
}
