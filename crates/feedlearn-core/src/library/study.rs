//! Personal data is attached to stable card IDs, including when a card is archived.
use super::{Error, Library, Result, params};
use serde::{Deserialize, Serialize};

mod management;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub enum Change {
    Label {
        id: i64,
        kind: String,
        name: String,
        color: u8,
    },
    CreateTag {
        card: i64,
        name: String,
        color: u8,
    },
    DeleteLabel {
        id: i64,
    },
    MergeTags {
        id: i64,
        target: i64,
    },
    Assign {
        ids: Vec<i64>,
        label: i64,
        add: bool,
    },
    Flag {
        ids: Vec<i64>,
        field: String,
        value: bool,
    },
    Manage {
        ids: Vec<i64>,
        field: String,
        label: Option<i64>,
        value: bool,
    },
    UndoManagement {
        token: i64,
    },
    Relink {
        id: i64,
        card: i64,
        previous: (String, u32, String),
        quote: String,
        anchor: String,
        start: u32,
    },
    Unhighlight {
        id: i64,
        card: i64,
    },
    Annotate {
        id: i64,
        card: i64,
        quote: String,
        memo: String,
        anchor: String,
        start: u32,
    },
    Remove {
        id: i64,
        card: i64,
    },
    Rate {
        card: i64,
        rating: u8,
    },
    Read {
        card: i64,
        day: String,
        seconds: u32,
        opened: bool,
    },
}
#[derive(Serialize, Default)]
pub struct Index {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub marked: Option<Vec<i64>>,
    pub labels: Vec<(i64, String, String, u8)>,
    pub arrivals: Vec<(String, i64)>,
    pub members: Vec<(i64, i64)>,
    pub marks: Vec<Mark>,
    pub today: (i64, i64, i64),
    pub total: (i64, i64),
}
#[derive(Serialize)]
pub struct Mark {
    pub id: i64,
    pub card: i64,
    pub quote: String,
    pub memo: String,
    pub anchor: String,
    pub start: u32,
}

/// Compact candidates for the end of a section. The reader ranks them together
/// with explicit Markdown links, without loading unrelated bodies or memos.
#[derive(Serialize)]
pub struct Related {
    pub tags: Vec<i64>,
    pub incoming: Vec<i64>,
    pub hits: Vec<Vec<i64>>,
}

impl Library {
    pub fn related_cards(&self, card: i64, terms: &[String]) -> Result<Related> {
        if terms.len() > 8
            || terms.iter().any(|s| {
                !(3..=48).contains(&s.chars().count()) || !s.chars().all(char::is_alphanumeric)
            })
        {
            return Err(Error::InvalidDecision);
        }
        let db = &self.0;
        let (name,title):(String,String) = db.query_row(
            "SELECT d.name,c.title FROM card c JOIN document d ON d.id=c.document_id WHERE c.id=?1 AND c.archived=0",
            [card],|r| Ok((r.get(0)?,r.get(1)?)))?;
        // Old references include the display name. Never trust a reused numeric ID.
        let reference = format!(
            "[[{card}|{}]]",
            format!("{name} · {title}").replace(']', "］")
        );
        let incoming = db
            .prepare_cached(
                "SELECT DISTINCT a.card_id FROM annotation a
            JOIN card c ON c.id=a.card_id JOIN card_state s ON s.card_id=c.id
            WHERE a.card_id<>?1 AND c.archived=0 AND s.dismissed=0 AND instr(a.memo,?2)>0 LIMIT 24",
            )?
            .query_map(params![card, reference], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        let tags = db
            .prepare_cached(
                "SELECT b.card_id FROM study_member a
            JOIN study_label l ON l.id=a.label_id AND l.kind='tag'
            JOIN study_member b ON a.label_id=b.label_id
            JOIN card c ON c.id=b.card_id JOIN card_state s ON s.card_id=b.card_id
            WHERE a.card_id=?1 AND b.card_id<>?1 AND c.archived=0 AND s.dismissed=0
            GROUP BY b.card_id ORDER BY count(*) DESC, b.card_id DESC LIMIT 32",
            )?
            .query_map([card], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        let mut search = db.prepare_cached(
            "SELECT card_search.rowid FROM card_search
            JOIN card c ON c.id=card_search.rowid JOIN card_state s ON s.card_id=c.id
            WHERE card_search MATCH ?1 AND c.id<>?2 AND c.archived=0 AND s.dismissed=0 LIMIT 32",
        )?;
        let mut hits = Vec::new();
        for term in terms {
            let query = format!("{{title body}} : \"{term}\"");
            hits.push(
                search
                    .query_map(params![query, card], |r| r.get(0))?
                    .collect::<rusqlite::Result<_>>()?,
            );
        }
        Ok(Related {
            tags,
            incoming,
            hits,
        })
    }
}

fn valid_name(kind: &str, name: &str) -> bool {
    name.len() <= 512
        && !name.chars().any(char::is_control)
        && name.trim() == name
        && match kind {
            "tag" => !name.is_empty(),
            "folder" => {
                name.split('/').count() <= 8
                    && name
                        .split('/')
                        .all(|part| !part.is_empty() && part.trim() == part)
            }
            _ => false,
        }
}
fn affected(n: usize) -> Result<()> {
    if n == 1 { Ok(()) } else { Err(Error::Stale) }
}

impl Library {
    /// The picker needs tag names and colors only, never full notes or other cards.
    pub fn tags(&self) -> Result<Vec<(i64, String, u8)>> {
        let mut stmt = self.0.prepare_cached(
            "SELECT id,name,color FROM study_label WHERE kind='tag' ORDER BY name",
        )?;
        Ok(stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<rusqlite::Result<_>>()?)
    }

    fn fill_labels(&self, index: &mut Index) -> Result<()> {
        let db = &self.0;
        index.labels = db
            .prepare("SELECT id,kind,name,color FROM study_label ORDER BY kind,name")?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<rusqlite::Result<_>>()?;
        index.members=db.prepare("SELECT m.card_id,m.label_id FROM study_member m JOIN card c ON c.id=m.card_id WHERE c.archived=0")?
            .query_map([],|r|Ok((r.get(0)?,r.get(1)?)))?.collect::<rusqlite::Result<_>>()?;
        Ok(())
    }

    /// The card list displays one indicator, not the text of every annotation.
    /// Match the reader's cover:1: rule, including written memos on a cover.
    pub fn management_index(&self, include_marked: bool) -> Result<Index> {
        let mut index = Index::default();
        self.fill_labels(&mut index)?;
        if include_marked {
            index.marked = Some(
                self.0
                    .prepare_cached(
                        "SELECT DISTINCT a.card_id FROM annotation a JOIN card c ON c.id=a.card_id
                 WHERE c.archived=0 AND (a.memo<>'' OR a.anchor NOT GLOB 'cover:1:*')",
                    )?
                    .query_map([], |r| r.get(0))?
                    .collect::<rusqlite::Result<_>>()?,
            );
        }
        Ok(index)
    }

    /// A favorites filter needs neither quoted text nor the full annotation index.
    pub fn favorites_with_memos(&self) -> Result<Vec<i64>> {
        let mut stmt = self.0.prepare_cached(
            "SELECT a.card_id,a.memo FROM annotation a
             JOIN card c ON c.id=a.card_id JOIN card_state s ON s.card_id=a.card_id
             WHERE c.archived=0 AND s.favorite=1 AND a.memo<>'' ORDER BY a.card_id",
        )?;
        let mut rows = stmt.query([])?;
        let mut result = Vec::new();
        while let Some(row) = rows.next()? {
            let id = row.get::<_, i64>(0)?;
            if result.last() != Some(&id)
                && !row
                    .get::<_, String>(1)?
                    .trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}')
                    .is_empty()
            {
                result.push(id);
            }
        }
        Ok(result)
    }

    pub fn excerpt_index(&self) -> Result<Index> {
        self.read_study_index(None, 0)
    }

    pub fn study_index(&self, day: &str, card: i64) -> Result<Index> {
        self.read_study_index(Some(day), card)
    }

    fn read_study_index(&self, day: Option<&str>, card: i64) -> Result<Index> {
        let db = &self.0;
        // A card read uses the card_id index even in a large library.
        let mut marks = db.prepare_cached(if card==0 {
            "SELECT a.id,a.card_id,a.quote,a.memo,a.anchor,a.start FROM annotation a JOIN card c ON c.id=a.card_id WHERE c.archived=0 AND ?1=0 ORDER BY a.id DESC"
        }else{
            "SELECT a.id,a.card_id,a.quote,a.memo,a.anchor,a.start FROM annotation a JOIN card c ON c.id=a.card_id WHERE c.archived=0 AND a.card_id=?1 ORDER BY a.id DESC"
        })?;
        let mut index = Index {
            marked: None,
            marks: marks
                .query_map([card], |r| {
                    Ok(Mark {
                        id: r.get(0)?,
                        card: r.get(1)?,
                        quote: r.get(2)?,
                        memo: r.get(3)?,
                        anchor: r.get(4)?,
                        start: r.get(5)?,
                    })
                })?
                .collect::<rusqlite::Result<_>>()?,
            labels: vec![],
            arrivals: vec![],
            members: vec![],
            today: (0, 0, 0),
            total: (0, 0),
        };
        // Old builds could save several highlights at one range. Keep every written
        // memo but present the bare highlight only once, if there is no memo.
        let mut seen = std::collections::HashSet::new();
        let key = |m: &Mark| (m.card, m.anchor.clone(), m.start, m.quote.clone());
        for m in &index.marks {
            if !m.memo.is_empty() {
                seen.insert(key(m));
            }
        }
        index
            .marks
            .retain(|m| m.anchor.is_empty() || !m.memo.is_empty() || seen.insert(key(m)));
        if card > 0 {
            let mut labels = db.prepare_cached(
                "SELECT l.id,l.kind,l.name,l.color FROM study_member m
              JOIN study_label l ON l.id=m.label_id JOIN card c ON c.id=m.card_id
              WHERE m.card_id=?1 AND c.archived=0 AND l.kind='tag' ORDER BY l.name",
            )?;
            index.labels = labels
                .query_map([card], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
                .collect::<rusqlite::Result<_>>()?;
            return Ok(index);
        }
        let Some(day) = day else {
            self.fill_labels(&mut index)?;
            return Ok(index);
        };
        index.arrivals = db
            .prepare("SELECT d.name,a.arrived FROM document_arrival a JOIN document d ON d.id=a.document_id")?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        self.fill_labels(&mut index)?;
        // The bookshelf needs labels and arrival times, but no annotation text or history totals.
        if card < 0 {
            return Ok(index);
        }
        index.today=db.query_row("SELECT count(*),coalesce(sum(opens),0),coalesce(sum(seconds),0) FROM study_day WHERE day=?1",[day],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?)))?;
        index.total = db.query_row(
            "SELECT coalesce(sum(opens),0),coalesce(sum(seconds),0) FROM study_day",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        Ok(index)
    }

    pub fn study_change(&mut self, change: Change) -> Result<i64> {
        let tx = self.0.transaction()?;
        let check = |card: i64| -> Result<()> {
            if !tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM card WHERE id=?1 AND archived=0)",
                [card],
                |r| r.get::<_, bool>(0),
            )? {
                return Err(Error::Stale);
            }
            Ok(())
        };
        let mut result = 0;
        match change {
            Change::Label {
                id,
                kind,
                name,
                color,
            } => {
                if !valid_name(&kind, &name) || color > 5 || name.chars().count() > 128 {
                    return Err(Error::InvalidDecision);
                }
                if id == 0 {
                    tx.execute(
                        "INSERT INTO study_label(kind,name,color) VALUES(?1,?2,?3)",
                        params![kind, name, color],
                    )?;
                    result = tx.last_insert_rowid();
                } else {
                    let old: String = tx.query_row(
                        "SELECT name FROM study_label WHERE id=?1 AND kind=?2",
                        params![id, kind],
                        |r| r.get(0),
                    )?;
                    if kind == "folder" && old != name {
                        if name.starts_with(&(old.clone() + "/")) {
                            return Err(Error::InvalidDecision);
                        }
                        tx.execute("UPDATE study_label SET name=?1||substr(name,length(?2)+1) WHERE kind='folder' AND substr(name,1,length(?2)+1)=?2||'/'",params![name,old])?;
                    }
                    affected(tx.execute(
                        "UPDATE study_label SET name=?1,color=?2 WHERE id=?3",
                        params![name, color, id],
                    )?)?;
                    result = id;
                }
            }
            Change::CreateTag { card, name, color } => {
                check(card)?;
                if !valid_name("tag", &name) || name.chars().count() > 128 || color > 5 {
                    return Err(Error::InvalidDecision);
                }
                tx.execute(
                    "INSERT INTO study_label(kind,name,color) VALUES('tag',?1,?2)",
                    params![name, color],
                )?;
                result = tx.last_insert_rowid();
                tx.execute(
                    "INSERT INTO study_member(card_id,label_id) VALUES(?1,?2)",
                    params![card, result],
                )?;
            }
            Change::DeleteLabel { id } => {
                affected(tx.execute("DELETE FROM study_label WHERE id=?1", [id])?)?
            }
            Change::MergeTags { id, target } => {
                let count: i64 = tx.query_row(
                    "SELECT count(*) FROM study_label WHERE kind='tag' AND id IN (?1,?2)",
                    params![id, target],
                    |row| row.get(0),
                )?;
                if count != 2 {
                    return Err(Error::InvalidDecision);
                }
                // Include archived cards, which are absent from the visible index.
                tx.execute(
                    "INSERT OR IGNORE INTO study_member(card_id,label_id)
                     SELECT card_id,?2 FROM study_member WHERE label_id=?1",
                    params![id, target],
                )?;
                affected(tx.execute("DELETE FROM study_label WHERE id=?1", [id])?)?;
            }
            Change::Manage {
                ids,
                field,
                label,
                value,
            } => {
                result = management::apply(&tx, &ids, &field, label, value)?;
            }
            Change::UndoManagement { token } => management::undo(&tx, token)?,
            Change::Assign { ids, label, add } => {
                let folder: bool = tx.query_row(
                    "SELECT kind='folder' FROM study_label WHERE id=?1",
                    [label],
                    |r| r.get(0),
                )?;
                if ids.is_empty() {
                    return Err(Error::InvalidDecision);
                }
                let mut stmt = tx.prepare(if add {
                    "INSERT OR IGNORE INTO study_member VALUES(?1,?2)"
                } else {
                    "DELETE FROM study_member WHERE card_id=?1 AND label_id=?2"
                })?;
                for id in ids {
                    check(id)?;
                    stmt.execute(params![id, label])?;
                    if add && folder {
                        tx.execute("UPDATE card_state SET favorite=1 WHERE card_id=?1", [id])?;
                    }
                }
            }
            Change::Flag { ids, field, value } => {
                if ids.is_empty()
                    || !matches!(
                        field.as_str(),
                        "favorite" | "later" | "mastered" | "dismissed"
                    )
                {
                    return Err(Error::InvalidDecision);
                }
                let mut stmt=tx.prepare(&format!("UPDATE card_state SET {field}=?1 WHERE card_id=?2 AND EXISTS(SELECT 1 FROM card WHERE id=?2 AND archived=0)"))?;
                for id in ids {
                    affected(stmt.execute(params![value, id])?)?;
                }
            }
            Change::Annotate {
                id,
                card,
                quote,
                memo,
                anchor,
                start,
            } => {
                check(card)?;
                if quote.trim().is_empty() && memo.trim().is_empty() {
                    return Err(Error::InvalidDecision);
                }
                if id == 0 {
                    let existing: Option<(i64, String)> = if quote.is_empty() || anchor.is_empty() {
                        None
                    } else {
                        use rusqlite::OptionalExtension;
                        tx.query_row("SELECT id,memo FROM annotation WHERE card_id=?1 AND anchor=?2 AND start=?3 AND quote=?4 ORDER BY id DESC LIMIT 1",
                            params![card,anchor,start,quote], |r|Ok((r.get(0)?,r.get(1)?))).optional()?
                    };
                    match existing {
                        Some((old, previous)) if memo.is_empty() || previous == memo => {
                            result = old
                        }
                        Some((old, previous)) if previous.is_empty() => {
                            tx.execute(
                                "UPDATE annotation SET memo=?1 WHERE id=?2",
                                params![memo, old],
                            )?;
                            result = old;
                        }
                        _ => {
                            tx.execute("INSERT INTO annotation(card_id,quote,memo,anchor,start) VALUES(?1,?2,?3,?4,?5)",params![card,quote,memo,anchor,start])?;
                            result = tx.last_insert_rowid();
                        }
                    }
                } else {
                    affected(tx.execute(
                        "UPDATE annotation SET memo=?1 WHERE id=?2 AND card_id=?3",
                        params![memo, id, card],
                    )?)?;
                    result = id;
                }
            }
            Change::Relink {
                id,
                card,
                previous: (old, offset, text),
                quote,
                anchor,
                start,
            } => {
                check(card)?;
                let block = anchor.strip_prefix("cover:1:").unwrap_or(&anchor);
                if old.is_empty()
                    || quote.trim().is_empty()
                    || quote.encode_utf16().count() > 4096
                    || block.is_empty()
                    || anchor.len() > 512
                    || !block
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'-')
                    || old.starts_with("cover:1:") != anchor.starts_with("cover:1:")
                {
                    return Err(Error::InvalidDecision);
                }
                // Compare the previous selection. Never replace a concurrently edited
                // location or merge two different highlights onto the same range.
                affected(tx.execute(
                    "UPDATE annotation SET anchor=?1,start=?2,quote=?3
                    WHERE id=?4 AND card_id=?5 AND anchor=?6 AND start=?7 AND quote=?8
                    AND NOT EXISTS(SELECT 1 FROM annotation WHERE card_id=?5 AND id<>?4
                        AND anchor=?1 AND start=?2 AND quote=?3)",
                    params![anchor, start, quote, id, card, old, offset, text],
                )?)?;
                result = id;
            }
            Change::Unhighlight { id, card } => {
                check(card)?;
                // Empty anchor is a card note. Preserve its extract for search and export.
                tx.execute("DELETE FROM annotation WHERE card_id=?1 AND memo='' AND id<>?2 AND (anchor,start,quote) IN
                    (SELECT anchor,start,quote FROM annotation WHERE id=?2 AND card_id=?1 AND anchor<>'')",params![card,id])?;
                tx.execute("UPDATE annotation SET anchor='' WHERE card_id=?1 AND memo<>'' AND (anchor,start,quote) IN
                    (SELECT anchor,start,quote FROM annotation WHERE id=?2 AND card_id=?1 AND anchor<>'')",params![card,id])?;
                tx.execute(
                    "DELETE FROM annotation WHERE card_id=?1 AND id=?2 AND memo='' AND anchor<>''",
                    params![card, id],
                )?;
            }
            Change::Remove { id, card } => {
                tx.execute("DELETE FROM annotation WHERE card_id=?1 AND memo='' AND id<>?2 AND (anchor,start,quote) IN
                    (SELECT anchor,start,quote FROM annotation WHERE id=?2 AND card_id=?1 AND anchor<>'')",params![card,id])?;
                affected(tx.execute(
                    "DELETE FROM annotation WHERE id=?1 AND card_id=?2",
                    params![id, card],
                )?)?;
            }
            Change::Rate { card, rating } => {
                check(card)?;
                affected(tx.execute(
                    "UPDATE card_state SET mastered=?1 WHERE card_id=?2",
                    params![rating == 2, card],
                )?)?;
                tx.execute("INSERT INTO recall VALUES(?1,?2)", params![card, rating])?;
            }
            Change::Read {
                card,
                day,
                seconds,
                opened,
            } => {
                check(card)?;
                if seconds > 60
                    || day.len() != 10
                    || !day.bytes().all(|c| c.is_ascii_digit() || c == b'-')
                {
                    return Err(Error::InvalidDecision);
                }
                tx.execute("INSERT INTO study_day(card_id,day,opens,seconds) VALUES(?1,?2,?3,?4)
                  ON CONFLICT(day,card_id) DO UPDATE SET opens=opens+excluded.opens,seconds=seconds+excluded.seconds",params![card,day,opened,seconds])?;
            }
        }
        tx.commit()?;
        Ok(result)
    }
}
