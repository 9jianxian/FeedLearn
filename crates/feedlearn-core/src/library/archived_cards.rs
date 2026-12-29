//! Archive browsing is separate from backup archives. Only search reads excerpts.
use super::{Card, Error, Library, Result};
use rusqlite::{Row, params};

const PAGE_SIZE: usize = 50;
const FIELDS: &str = "c.id,d.name,d.sample,c.title,c.trail,
                      s.favorite,s.mastered,s.dismissed,s.last_read";
const FILTERED: &str = " AND c.document_id=(SELECT id FROM document WHERE name=:source)";
const ORDER: &str = " ORDER BY d.sample,c.document_id DESC,c.id DESC";

fn row(r: &Row<'_>) -> rusqlite::Result<Card> {
    Ok(Card {
        id: r.get(0)?,
        name: r.get(1)?,
        sample: r.get(2)?,
        title: r.get(3)?,
        trail: r.get(4)?,
        favorite: r.get(5)?,
        mastered: r.get(6)?,
        dismissed: r.get(7)?,
        last_read: r.get(8)?,
        summary: String::new(),
    })
}

fn page_sql(filtered: bool) -> String {
    let filter = if filtered { FILTERED } else { "" };
    format!(
        "WITH wanted AS MATERIALIZED (
                SELECT c.id FROM card c INDEXED BY archived_by_document
                JOIN document d ON d.id=c.document_id
                WHERE c.archived=1{filter}{ORDER} LIMIT {PAGE_SIZE} OFFSET :offset
             )
             SELECT {FIELDS} FROM wanted w JOIN card c ON c.id=w.id
             JOIN document d ON d.id=c.document_id JOIN card_state s ON s.card_id=c.id{ORDER}"
    )
}

impl Library {
    /// Preserve caller order within each note. Validate every ID and title
    /// before moving any rows, including collisions within the same batch.
    pub fn restore_many(&mut self, ids: &[i64]) -> Result<usize> {
        if ids.is_empty() {
            return Err(Error::InvalidDecision);
        }
        if ids.len() == 1 {
            self.restore(ids[0])?;
            return Ok(1);
        }
        let json = serde_json::to_string(ids).map_err(|_| Error::InvalidDecision)?;
        let tx = self
            .0
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        tx.execute_batch(
            "CREATE TEMP TABLE restoring_cards(
               id INTEGER PRIMARY KEY, doc INTEGER NOT NULL, ord INTEGER NOT NULL, title TEXT COLLATE NOCASE NOT NULL
             );")?;
        let n = tx.execute(
            "INSERT OR IGNORE INTO restoring_cards
             SELECT c.id,c.document_id,j.key,c.title FROM json_each(?1) j
             CROSS JOIN card c ON c.id=j.value WHERE c.archived=1",
            [json],
        )?;
        if n != ids.len() {
            return Err(Error::NotArchived);
        }
        tx.execute_batch(
            "CREATE INDEX temp.restoring_titles ON restoring_cards(doc,title);
             CREATE TEMP TABLE restoring_docs(doc INTEGER PRIMARY KEY, base INTEGER NOT NULL, amount INTEGER NOT NULL);
             INSERT INTO restoring_docs
             SELECT r.doc,coalesce((SELECT max(position) FROM card WHERE document_id=r.doc AND archived=0),-1),count(*)
             FROM restoring_cards r GROUP BY r.doc;")?;
        if tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM restoring_cards GROUP BY doc,title HAVING count(*)>1)
                OR EXISTS(SELECT 1 FROM restoring_docs d
                  CROSS JOIN card c ON c.document_id=d.doc AND c.archived=0
                  WHERE EXISTS (SELECT 1 FROM restoring_cards r WHERE r.doc=d.doc AND r.title=c.title))",[],|r|r.get::<_,bool>(0))?{
            return Err(Error::ArchiveConflict);
        }
        let written = tx.execute(
            "UPDATE card SET archived=0,position=x.pos FROM (
               SELECT r.id,d.base+row_number() OVER (PARTITION BY r.doc ORDER BY r.ord) AS pos
               FROM restoring_cards r JOIN restoring_docs d ON d.doc=r.doc
             ) x WHERE card.id=x.id AND card.archived=1",
            [],
        )?;
        if written != n {
            return Err(Error::Stale);
        }
        tx.execute_batch(
            "UPDATE document SET revision=revision+d.amount FROM restoring_docs d WHERE document.id=d.doc;
             DROP TABLE temp.restoring_cards; DROP TABLE temp.restoring_docs;")?;
        tx.commit()?;
        Ok(n)
    }

    /// Compatibility API for full exports and callers needing the actual excerpts.
    pub fn archives(&self) -> Result<Vec<Card>> {
        let mut stmt = self.0.prepare(&format!(
            "SELECT {FIELDS},substr(c.body,1,800)
             FROM card c JOIN document d ON d.id=c.document_id
             JOIN card_state s ON s.card_id=c.id WHERE c.archived=1{ORDER}"
        ))?;
        Ok(stmt
            .query_map([], |r| {
                Ok(Card {
                    summary: r.get(9)?,
                    ..row(r)?
                })
            })?
            .collect::<rusqlite::Result<_>>()?)
    }

    /// The folded selector only needs to know if a fifth source exists.
    pub fn archive_sources(&self, all: bool) -> Result<Vec<(String, i64)>> {
        let mut stmt = self.0.prepare_cached(
            "SELECT d.name,g.n FROM (
                SELECT document_id,count(*) AS n FROM card INDEXED BY archived_by_document
                WHERE archived=1 GROUP BY document_id ORDER BY document_id DESC LIMIT ?1
             ) g JOIN document d ON d.id=g.document_id ORDER BY d.sample,d.id DESC",
        )?;
        Ok(stmt
            .query_map([if all { -1 } else { 5 }], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?)
    }

    pub fn archive_count_in(&self, source: &str) -> Result<i64> {
        let mut stmt = self.0.prepare_cached(
            "SELECT count(*) FROM card INDEXED BY archived_by_document
             WHERE archived=1 AND document_id=(SELECT id FROM document WHERE name=?1)",
        )?;
        Ok(stmt.query_row([source], |r| r.get(0))?)
    }

    /// Sort compact keys only. Joining the body and flags before LIMIT would read
    /// every archived version and let the sorter retain the long strings.
    pub fn archive_page(&self, source: &str, page: usize) -> Result<Vec<Card>> {
        let offset = page
            .checked_mul(PAGE_SIZE)
            .and_then(|n| i64::try_from(n).ok())
            .ok_or(Error::InvalidDecision)?;
        let mut stmt = self.0.prepare_cached(&page_sql(!source.is_empty()))?;
        let mut rows = if source.is_empty() {
            stmt.query(params![offset])?
        } else {
            stmt.query(params![source, offset])?
        };
        let mut cards = Vec::new();
        while let Some(r) = rows.next()? {
            cards.push(row(r)?);
        }
        Ok(cards)
    }

    /// Only explicit search or select-all needs the complete list of matching IDs.
    /// Keep the original literal, Unicode lowercase and 800-character excerpt rules.
    pub fn archive_ids(&self, source: &str, query: &str) -> Result<Vec<i64>> {
        let term = query.trim().to_lowercase();
        let filter = if source.is_empty() { "" } else { FILTERED };
        let fields = if term.is_empty() {
            ""
        } else {
            ",c.title,c.trail,d.name,substr(c.body,1,800)"
        };
        let mut stmt = self.0.prepare_cached(&format!(
            "SELECT c.id,d.sample{fields} FROM card c INDEXED BY archived_by_document
             JOIN document d ON d.id=c.document_id WHERE c.archived=1{filter} ORDER BY c.document_id DESC,c.id DESC"
        ))?;
        let mut rows = if source.is_empty() {
            stmt.query([])?
        } else {
            stmt.query([source])?
        };
        let mut ids = Vec::new();
        let mut samples = Vec::new();
        while let Some(r) = rows.next()? {
            if !term.is_empty() {
                let mut hit = false;
                for col in 2..=5 {
                    if r.get::<_, String>(col)?.to_lowercase().contains(&term) {
                        hit = true;
                        break;
                    }
                }
                if !hit {
                    continue;
                }
            }
            if r.get::<_, bool>(1)? {
                samples.push(r.get::<_, i64>(0)?);
            } else {
                ids.push(r.get::<_, i64>(0)?);
            }
        }
        ids.extend(samples);
        Ok(ids)
    }

    pub fn archive_rows(&self, ids: &[i64]) -> Result<Vec<Card>> {
        if ids.len() > PAGE_SIZE {
            return Err(Error::InvalidDecision);
        }
        let json = serde_json::to_string(ids).map_err(|_| Error::InvalidDecision)?;
        let mut stmt = self.0.prepare_cached(&format!(
            "SELECT {FIELDS} FROM json_each(?1) j CROSS JOIN card c ON c.id=j.value
             JOIN document d ON d.id=c.document_id JOIN card_state s ON s.card_id=c.id
             WHERE c.archived=1 ORDER BY j.key"
        ))?;
        Ok(stmt
            .query_map([json], row)?
            .collect::<rusqlite::Result<_>>()?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    // Compare work done by the real browsing statements rather than relying on
    // a wall-clock cutoff that depends on compiler settings and disk speed.
    #[test]
    fn archive_pages_bound_work_keep_order_and_read_excerpts_only_on_search() {
        let mut db = Library::open(":memory:").unwrap();
        db.0.execute_batch(
            "WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<1000)
             INSERT INTO document(id,name) SELECT x+1,'note-'||x||'.md' FROM n;
             WITH RECURSIVE n(x) AS (VALUES(0) UNION ALL SELECT x+1 FROM n WHERE x<9999)
             INSERT INTO card(id,document_id,position,title,trail,body)
             SELECT 100+x,2+x%1000,x/1000,'Section '||x,'Parent',printf('%0250d',x) FROM n;
             INSERT INTO card_state(card_id) SELECT id FROM card WHERE id>=100;",
        )
        .unwrap();
        let browse = |db: &Library, n: i64| {
            let start = Instant::now();
            let count = db.archive_count().unwrap();
            let sources = db.archive_sources(false).unwrap();
            let page = db.archive_page("", 0).unwrap();
            eprintln!(
                "1000 documents / {count} archived, count + sources + first page {:?}",
                start.elapsed()
            );
            assert_eq!(count, n);
            assert_eq!(page.len(), (n as usize).min(PAGE_SIZE));
            assert!(sources.len() <= 5);
            assert!(page.iter().all(|c| c.summary.is_empty()));
            assert!(serde_json::to_vec(&page).unwrap().len() < 16 * 1024);
        };
        browse(&db, 0);
        {
            let mut stmt = db.0.prepare(&page_sql(false)).unwrap();
            assert!(!stmt.exists([0]).unwrap());
            assert!(stmt.get_status(rusqlite::StatementStatus::VmStep) < 1000);
        }
        db.0.execute_batch("UPDATE card SET archived=1 WHERE id>=100 AND id<3100;")
            .unwrap();
        browse(&db, 3000);
        let selected = db.note_selection(&[2, 3, 3, 1, 12000]).unwrap();
        assert_eq!(selected.len(), 2);
        assert_eq!(selected[0], db.note_info(3).unwrap().unwrap());
        assert_eq!(
            (selected[1].id, selected[1].active, selected[1].archived),
            (2, 7, 3)
        );
        assert!(db.note_selection(&[]).unwrap().is_empty());
        let compact = db.index().unwrap();
        assert_eq!(compact.cards.len(), 7006);
        assert_eq!(compact.cards[0].0, 4099);
        assert_eq!(compact.cards[6999].0, 9100);
        assert_eq!(compact.cards[7000].0, 1);
        assert!(
            compact
                .cards
                .iter()
                .map(|c| c.0)
                .eq(db.shelf().unwrap().cards.iter().map(|c| c.id))
        );
        let mut stream =
            db.0.prepare(&format!("SELECT c.id {}", super::super::ACTIVE_ROWS))
                .unwrap();
        assert_eq!(
            stream
                .query_map([false], |r| r.get::<_, i64>(0))
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap()
                .len(),
            7000
        );
        assert_eq!(stream.get_status(rusqlite::StatementStatus::Sort), 0);
        drop(stream);
        assert_eq!(db.archive_sources(true).unwrap().len(), 1000);
        assert_eq!(db.archive_count_in("note-1.md").unwrap(), 3);
        assert_eq!(
            db.archive_page("note-1.md", 0)
                .unwrap()
                .iter()
                .map(|c| c.id)
                .collect::<Vec<_>>(),
            [2100, 1100, 100]
        );
        assert!(db.archive_page("note-1.md", 1).unwrap().is_empty());
        let ids = db.archive_ids("", "").unwrap();
        assert_eq!(ids.len(), 3000);
        for i in [0, 1, 59] {
            let part = &ids[i * PAGE_SIZE..(i + 1) * PAGE_SIZE];
            let rows = db.archive_page("", i).unwrap();
            assert_eq!(db.archive_rows(part).unwrap(), rows);
            assert_eq!(rows.iter().map(|c| c.id).collect::<Vec<_>>(), part);
        }
        assert!(db.archive_rows(&ids[..51]).is_err());
        db.0.execute(
            "UPDATE card SET body=? WHERE id=1100",
            ["ÉTÉ_%".to_owned() + &"中".repeat(795) + "尾"],
        )
        .unwrap();
        assert_eq!(db.archive_ids("", "été_%").unwrap(), [1100]);
        assert!(db.archive_ids("", "尾").unwrap().is_empty());
        assert_eq!(
            db.archive_ids("note-1.md", "parent").unwrap(),
            [2100, 1100, 100]
        );
        assert!(db.archive_ids("note-2.md", "été").unwrap().is_empty());
        assert_eq!(db.archive_ids("", "note-1.md").unwrap().len(), 3);
        assert_eq!(db.archive_ids("", "Section 1000").unwrap(), [1100]);
        assert_eq!(db.restore_many(&ids[..52]).unwrap(), 52);
        assert_eq!(db.archive_count().unwrap(), 2948);
        assert!(db.archive_rows(&ids[..50]).unwrap().is_empty());
        assert_eq!(db.archive_page("", 0).unwrap()[0].id, ids[52]);
        assert!(db.restore_many(&[ids[52], ids[0]]).is_err());
        assert_eq!(db.archive_count().unwrap(), 2948);
    }

    #[test]
    fn batch_restore_rejects_conflicts_and_appends_in_caller_order() {
        let mut db = Library::open(":memory:").unwrap();
        db.0.execute_batch(
            "UPDATE card SET archived=1,title='Alpha' WHERE id IN (1,2);
                           UPDATE card SET title='Beta' WHERE id=3;
                           UPDATE card_state SET favorite=1 WHERE card_id=1;",
        )
        .unwrap();
        assert!(matches!(
            db.restore_many(&[1, 2]),
            Err(Error::ArchiveConflict)
        ));
        db.0.execute("UPDATE card SET title='beta' WHERE id=2", [])
            .unwrap();
        assert!(matches!(
            db.restore_many(&[1, 2]),
            Err(Error::ArchiveConflict)
        ));
        assert!(db.restore_many(&[1, 1]).is_err());
        assert_eq!(db.archive_count().unwrap(), 2);
        db.0.execute("UPDATE card SET title='Other' WHERE id=2", [])
            .unwrap();
        let before =
            db.0.query_row("SELECT revision FROM document WHERE id=1", [], |r| {
                r.get::<_, i64>(0)
            })
            .unwrap();
        assert_eq!(db.restore_many(&[2, 1]).unwrap(), 2);
        assert!(db.0.query_row("SELECT (a.position=b.position+1 AND s.favorite=1 AND d.revision=?1)
            FROM card a,card b,card_state s,document d WHERE a.id=1 AND b.id=2 AND s.card_id=a.id AND d.id=1",[before+2],|r|r.get::<_,bool>(0)).unwrap());
    }

    #[test]
    fn management_read_omits_text_and_excludes_hidden_answers() {
        let db = Library::open(":memory:").unwrap();
        db.0.execute_batch(
            "INSERT INTO annotation(card_id,quote,memo,anchor,start) VALUES
              (1,'x','','cover:1:section',0),(2,'y','memo','cover:1:section',0),
              (3,'z','','mark',0),(3,'a','second','mark',1),(4,'a','old','',1);
              UPDATE card SET archived=1 WHERE id=4;",
        )
        .unwrap();
        let mut index = db.management_index(true).unwrap();
        assert!(index.arrivals.is_empty() && index.marks.is_empty());
        let mut marked = index.marked.take().unwrap();
        marked.sort_unstable();
        assert_eq!(marked, [2, 3]);
        assert!(db.management_index(false).unwrap().marked.is_none());
        db.0.execute_batch(
            "UPDATE card_state SET favorite=1 WHERE card_id IN (1,2,4);
            INSERT INTO annotation(card_id,quote,memo,anchor,start) VALUES
             (1,'x','   ','a',0),(2,'y','second','b',0),(4,'a','old','c',0);",
        )
        .unwrap();
        assert_eq!(db.favorites_with_memos().unwrap(), [2]);
        let excerpts = db.excerpt_index().unwrap();
        assert!(excerpts.arrivals.is_empty());
        assert_eq!(
            excerpts.marks.len(),
            db.study_index("2026-01-01", 0).unwrap().marks.len()
        );
        assert!(
            db.study_index("2026-01-01", 0)
                .unwrap()
                .marks
                .iter()
                .any(|m| m.memo == "second")
        );
    }
}
