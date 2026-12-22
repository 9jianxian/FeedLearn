//! Personal data is attached to stable card IDs, including when a card is archived.
use super::{Error, Library, Result, params};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub enum Change {
    Label {
        id: i64,
        kind: String,
        name: String,
        color: u8,
    },
    DeleteLabel {
        id: i64,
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
#[derive(Serialize)]
pub struct Index {
    pub labels: Vec<(i64, String, String, u8)>,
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
    pub fn study_index(&self, day: &str, card: i64) -> Result<Index> {
        let db = &self.0;
        let mut marks=db.prepare("SELECT a.id,a.card_id,a.quote,a.memo,a.anchor,a.start FROM annotation a JOIN card c ON c.id=a.card_id WHERE c.archived=0 AND (?1=0 OR a.card_id=?1) ORDER BY a.id DESC")?;
        let mut index = Index {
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
            members: vec![],
            today: (0, 0, 0),
            total: (0, 0),
        };
        if card != 0 {
            return Ok(index);
        }
        index.labels = db
            .prepare("SELECT id,kind,name,color FROM study_label ORDER BY kind,name")?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<rusqlite::Result<_>>()?;
        index.members=db.prepare("SELECT m.card_id,m.label_id FROM study_member m JOIN card c ON c.id=m.card_id WHERE c.archived=0")?
            .query_map([],|r|Ok((r.get(0)?,r.get(1)?)))?.collect::<rusqlite::Result<_>>()?;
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
            Change::DeleteLabel { id } => {
                affected(tx.execute("DELETE FROM study_label WHERE id=?1", [id])?)?
            }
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
                    tx.execute("INSERT INTO annotation(card_id,quote,memo,anchor,start) VALUES(?1,?2,?3,?4,?5)",params![card,quote,memo,anchor,start])?;
                    result = tx.last_insert_rowid();
                } else {
                    affected(tx.execute(
                        "UPDATE annotation SET memo=?1 WHERE id=?2 AND card_id=?3",
                        params![memo, id, card],
                    )?)?;
                    result = id;
                }
            }
            Change::Remove { id, card } => affected(tx.execute(
                "DELETE FROM annotation WHERE id=?1 AND card_id=?2",
                params![id, card],
            )?)?,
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
