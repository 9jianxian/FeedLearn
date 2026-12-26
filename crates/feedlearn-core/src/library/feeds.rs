//! Local feed identities, refresh transactions and repeatable mixed reading.
pub(super) mod parse;
use super::{Error, Library, Result};
pub use parse::{
    Feed, Item, MAX_BYTES, ParseRules, feed_url, parse_feed, parse_with_rules, valid_link,
};
use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use std::collections::VecDeque;

#[derive(Serialize)]
pub struct Source {
    pub id: i64,
    pub name: String,
    pub title: String,
    pub host: String,
    pub enabled: bool,
    pub checked: Option<i64>,
    pub error: Option<String>,
    pub count: i64,
    pub rules: Option<ParseRules>,
}

#[derive(Debug, Clone)]
pub struct Request {
    pub id: i64,
    pub url: String,
    pub etag: Option<String>,
    pub modified: Option<String>,
    pub rules: Option<ParseRules>,
    revision: i64,
    generation: Vec<u8>,
}

#[derive(Debug)]
pub enum Response {
    Unchanged,
    Fresh {
        feed: Feed,
        etag: Option<String>,
        modified: Option<String>,
    },
}

fn read_rules(r: &rusqlite::Row<'_>, offset: usize) -> rusqlite::Result<Option<ParseRules>> {
    let Some(length) = r.get::<_, Option<u32>>(offset)? else {
        return Ok(None);
    };
    Ok(Some(ParseRules {
        length,
        title: r.get(offset + 1)?,
        summary: r.get(offset + 2)?,
        content: r.get(offset + 3)?,
    }))
}

impl Library {
    pub fn feed_token(&self, id: i64) -> Result<String> {
        Ok(self
            .0
            .query_row(
                "SELECT generation FROM rss_source WHERE document_id=?",
                [id],
                |r| r.get::<_, Vec<u8>>(0),
            )
            .map(|v| crate::media::digest(&v))?)
    }
    pub fn set_feed_rules(&mut self, id: i64, rules: Option<&ParseRules>) -> Result<()> {
        if let Some(r) = rules {
            r.validate()?;
        }
        let tx = self.0.transaction()?;
        if tx.execute(
            "UPDATE rss_source SET etag=NULL,modified=NULL WHERE document_id=?1",
            [id],
        )? != 1
        {
            return Err(Error::Stale);
        }
        tx.execute("UPDATE document SET revision=revision+1 WHERE id=?1", [id])?;
        if let Some(r) = rules {
            tx.execute("INSERT INTO rss_rules(source_id,title_field,summary_field,content_field,excerpt_length)
            VALUES(?1,?2,?3,?4,?5) ON CONFLICT(source_id) DO UPDATE SET title_field=?2,summary_field=?3,content_field=?4,excerpt_length=?5",
            params![id,r.title,r.summary,r.content,r.length])?;
        } else {
            tx.execute("DELETE FROM rss_rules WHERE source_id=?1", [id])?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn subscriptions(&self) -> Result<Vec<Source>> {
        let mut stmt=self.0.prepare("SELECT d.id,d.name,s.title,s.url,s.enabled,s.checked,s.last_error,
            (SELECT count(*) FROM rss_item WHERE source_id=d.id),
            p.excerpt_length,p.title_field,p.summary_field,p.content_field
            FROM rss_source s JOIN document d ON d.id=s.document_id LEFT JOIN rss_rules p ON p.source_id=d.id ORDER BY s.enabled DESC,d.id DESC")?;
        let rows = stmt.query_map([], |r| {
            let url: String = r.get(3)?;
            let host = feed_url(&url)
                .ok()
                .and_then(|u| u.host_str().map(str::to_owned))
                .unwrap_or_default();
            Ok(Source {
                id: r.get(0)?,
                name: r.get(1)?,
                title: r.get(2)?,
                host,
                enabled: r.get(4)?,
                checked: r.get(5)?,
                error: r.get(6)?,
                count: r.get(7)?,
                rules: read_rules(r, 8)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn subscribe(&mut self, address: &str) -> Result<i64> {
        let url = feed_url(address)?;
        let title = url.host_str().ok_or(Error::FeedUrl)?;
        let tx = self.0.transaction()?;
        if tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM rss_source WHERE url=?1)",
            [url.as_str()],
            |r| r.get::<_, bool>(0),
        )? {
            return Err(Error::FeedExists);
        }
        // A slash is not legal in standalone source names or root labels.
        tx.execute("INSERT INTO document(name) VALUES('RSS/new')", [])?;
        let id = tx.last_insert_rowid();
        tx.execute(
            "UPDATE document SET name=?1 WHERE id=?2",
            params![format!("RSS/{id} · {title}"), id],
        )?;
        tx.execute(
            "INSERT INTO rss_source(document_id,url,title,generation) VALUES(?1,?2,?3,randomblob(16))",
            params![id, url.as_str(), title],
        )?;
        tx.commit()?;
        Ok(id)
    }

    pub fn set_subscription(&mut self, id: i64, enabled: bool) -> Result<()> {
        let tx = self.0.transaction()?;
        if tx.execute(
            "UPDATE rss_source SET enabled=?2 WHERE document_id=?1",
            params![id, enabled],
        )? != 1
        {
            return Err(Error::Stale);
        }
        tx.execute("UPDATE document SET revision=revision+1 WHERE id=?1", [id])?;
        tx.commit()?;
        Ok(())
    }

    pub fn refresh_interval(&self) -> Result<u32> {
        Ok(self.0.query_row(
            "SELECT minutes FROM refresh_settings WHERE slot=1",
            [],
            |r| r.get(0),
        )?)
    }

    pub fn set_refresh_interval(&mut self, minutes: u32) -> Result<()> {
        if !matches!(minutes, 0 | 15 | 30 | 60 | 180) {
            return Err(Error::Interval);
        }
        self.0.execute(
            "UPDATE refresh_settings SET minutes=?1 WHERE slot=1",
            [minutes],
        )?;
        Ok(())
    }

    pub fn unsubscribe(&mut self, id: i64) -> Result<()> {
        self.remove_subscription(id, false)
    }

    pub fn kept_articles(&self, id: i64) -> Result<i64> {
        Ok(self.0.query_row("SELECT count(*) FROM rss_item i JOIN card_state s ON s.card_id=i.card_id
            WHERE source_id=?1 AND (s.favorite OR s.later OR EXISTS(SELECT 1 FROM annotation a WHERE a.card_id=i.card_id))",[id],|r|r.get(0))?)
    }

    /// Move marked articles to a local text document before deleting the subscription.
    /// Preserve card identity, including all mark anchors, labels and reading state.
    pub fn remove_subscription(&mut self, id: i64, keep: bool) -> Result<()> {
        let preserve = keep && self.kept_articles(id)? > 0;
        let tx = self.0.transaction()?;
        let count: i64 = tx.query_row(
            "SELECT count(*) FROM rss_source WHERE document_id=?1",
            [id],
            |r| r.get(0),
        )?;
        if count != 1 {
            return Err(Error::Stale);
        }
        if preserve {
            let title: String =
                tx.query_row("SELECT name FROM document WHERE id=?1", [id], |r| r.get(0))?;
            let host = title.split_once(" · ").map_or("RSS", |(_, v)| v);
            // A reserved namespace cannot collide with a standalone import or grant disk access.
            tx.execute("INSERT INTO document(name) VALUES('Clips/new')", [])?;
            let doc = tx.last_insert_rowid();
            tx.execute(
                "UPDATE document SET name=?1 WHERE id=?2",
                params![format!("Clips/{doc} · {host}.txt"), doc],
            )?;
            tx.execute("UPDATE card AS c SET document_id=?2,
                body=(SELECT coalesce(nullif(i.content,''),c.body)||char(10,10)||coalesce(i.link,s.url)
                    FROM rss_item i JOIN rss_source s ON i.source_id=s.document_id WHERE i.card_id=c.id)
                WHERE c.document_id=?1 AND c.id IN
                    (SELECT i.card_id FROM rss_item i JOIN card_state f ON i.card_id=f.card_id WHERE i.source_id=?1 AND
                    (f.favorite OR f.later OR EXISTS(SELECT 1 FROM annotation a WHERE a.card_id=i.card_id)))",params![id,doc])?;
        }
        for sql in [
            "DELETE FROM resume WHERE card_id IN (SELECT id FROM card WHERE document_id=?1)",
            "DELETE FROM card_state WHERE card_id IN (SELECT id FROM card WHERE document_id=?1)",
            "DELETE FROM rss_item WHERE source_id=?1",
            "DELETE FROM card WHERE document_id=?1",
            "DELETE FROM rss_rules WHERE source_id=?1",
            "DELETE FROM rss_source WHERE document_id=?1",
            "DELETE FROM document WHERE id=?1",
        ] {
            tx.execute(sql, [id])?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn refresh_requests(&self, id: Option<i64>) -> Result<Vec<Request>> {
        self.requests(id, false)
    }

    pub fn due_requests(&self) -> Result<Vec<Request>> {
        self.requests(None, true)
    }

    fn requests(&self, id: Option<i64>, automatic: bool) -> Result<Vec<Request>> {
        let mut stmt = self.0.prepare(
            "SELECT d.id,s.url,s.etag,s.modified,d.revision,p.excerpt_length,p.title_field,p.summary_field,p.content_field,s.generation
            FROM rss_source s JOIN document d ON d.id=s.document_id LEFT JOIN rss_rules p ON p.source_id=d.id
            CROSS JOIN refresh_settings t
            WHERE s.enabled=1 AND (?1 IS NULL OR d.id=?1)
              AND (?2=0 OR (t.minutes>0 AND (s.checked IS NULL OR s.checked<=unixepoch()-60*t.minutes OR s.checked>unixepoch())))
            ORDER BY d.id DESC",
        )?;
        Ok(stmt
            .query_map(params![id, automatic], |r| {
                Ok(Request {
                    id: r.get(0)?,
                    url: r.get(1)?,
                    etag: r.get(2)?,
                    modified: r.get(3)?,
                    revision: r.get(4)?,
                    rules: read_rules(r, 5)?,
                    generation: r.get(9)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?)
    }

    /// One source per transaction. A network failure changes status only.
    pub fn apply_refresh(
        &mut self,
        req: &Request,
        result: std::result::Result<Response, String>,
    ) -> Result<usize> {
        let tx = self.0.transaction()?;
        if tx.execute(
            "UPDATE document SET revision=revision+1 WHERE id=?1 AND revision=?2
            AND EXISTS(SELECT 1 FROM rss_source WHERE document_id=?1 AND enabled=1 AND url=?3 AND generation=?4)",
            params![req.id, req.revision, req.url, req.generation],
        )? != 1
        {
            return Err(Error::Stale);
        }
        let mut added = 0;
        let mut failure = None;
        match result {
            Err(e) => failure = Some(e),
            Ok(Response::Unchanged) if req.etag.is_none() && req.modified.is_none() => {
                return Err(Error::InvalidFeed);
            }
            Ok(Response::Unchanged) => {}
            Ok(Response::Fresh {
                feed,
                etag,
                modified,
            }) => {
                tx.execute(
                    "UPDATE rss_source SET title=?2,etag=?3,modified=?4 WHERE document_id=?1",
                    params![req.id, feed.title, etag, modified],
                )?;
                tx.execute(
                    "UPDATE document SET name=?2 WHERE id=?1",
                    params![req.id, format!("RSS/{} · {}", req.id, feed.title)],
                )?;
                let mut pos: i64 = tx.query_row(
                    "SELECT coalesce(min(position),0) FROM card WHERE document_id=?1",
                    [req.id],
                    |r| r.get(0),
                )?;
                for item in feed.items.into_iter().rev() {
                    let old: Option<i64> = tx
                        .query_row(
                            "SELECT card_id FROM rss_item WHERE source_id=?1 AND identity=?2",
                            params![req.id, item.identity],
                            |r| r.get(0),
                        )
                        .optional()?;
                    if let Some(card) = old {
                        super::media::replace_figures(&tx, card, &item.figures)?;
                        tx.execute("UPDATE card SET title=?2,body=?3 WHERE id=?1 AND (title<>?2 OR body<>?3)",params![card,item.title,item.summary])?;
                        tx.execute("UPDATE rss_item SET link=?2,published=coalesce(?3,published),content=?4 WHERE card_id=?1",params![card,item.link,item.published,item.content])?;
                    } else {
                        pos -= 1;
                        tx.execute("INSERT INTO card(document_id,position,title,trail,body) VALUES(?1,?2,?3,'',?4)",params![req.id,pos,item.title,item.summary])?;
                        let card = tx.last_insert_rowid();
                        tx.execute("INSERT INTO card_state(card_id) VALUES(?1)", [card])?;
                        tx.execute("INSERT INTO rss_item(card_id,source_id,identity,link,published,content) VALUES(?1,?2,?3,?4,coalesce(?5,unixepoch()),?6)",
                           params![card,req.id,item.identity,item.link,item.published,item.content])?;
                        super::media::replace_figures(&tx, card, &item.figures)?;
                        added += 1;
                    }
                }
            }
        }
        tx.execute(
            "UPDATE rss_source SET checked=unixepoch(),last_error=?2 WHERE document_id=?1",
            params![req.id, failure],
        )?;
        tx.commit()?;
        Ok(added)
    }

    pub fn article_link(&self, id: i64) -> Result<Option<String>> {
        let link: Option<String> = self
            .0
            .query_row("SELECT link FROM rss_item WHERE card_id=?1", [id], |r| {
                r.get(0)
            })
            .optional()?
            .flatten();
        Ok(link.and_then(parse::valid_link))
    }

    pub fn article_quota(&self) -> Result<u8> {
        Ok(self.0.query_row(
            "SELECT articles FROM reading_settings WHERE slot=1",
            [],
            |r| r.get(0),
        )?)
    }
    pub fn set_article_quota(&self, count: u8) -> Result<()> {
        if !(1..=9).contains(&count) {
            return Err(Error::Quota);
        }
        self.0.execute(
            "UPDATE reading_settings SET articles=?1 WHERE slot=1",
            [count],
        )?;
        Ok(())
    }

    pub fn stream_ids(&self, mixed: bool) -> Result<Vec<i64>> {
        let mut stmt = self.0.prepare(
            "SELECT c.id FROM rss_item i JOIN card c ON i.card_id=c.id
          JOIN card_state s ON c.id=s.card_id WHERE c.archived=0 AND s.dismissed=0
          ORDER BY i.published DESC,i.card_id DESC",
        )?;
        let articles = stmt
            .query_map([], |r| r.get(0))?
            .collect::<rusqlite::Result<VecDeque<i64>>>()?;
        if !mixed {
            return Ok(articles.into());
        }
        let mut stmt = self.0.prepare(
            "SELECT c.id FROM document d JOIN card c ON d.id=c.document_id
          JOIN card_state s ON c.id=s.card_id WHERE c.archived=0 AND s.dismissed=0
          AND NOT EXISTS (SELECT 1 FROM rss_source WHERE document_id=d.id)
          ORDER BY d.sample,d.id DESC,c.position,c.id",
        )?;
        let notes = stmt
            .query_map([], |r| r.get(0))?
            .collect::<rusqlite::Result<VecDeque<i64>>>()?;
        Ok(interleave(notes, articles, self.article_quota()?))
    }
}

fn interleave(mut notes: VecDeque<i64>, mut articles: VecDeque<i64>, quota: u8) -> Vec<i64> {
    let mut order = Vec::with_capacity(notes.len() + articles.len());
    for slot in 0..notes.len() + articles.len() {
        let i = slot % 10;
        let n = quota as usize;
        let article = if n == 3 {
            matches!(i, 2 | 5 | 9)
        } else {
            (i + 1) * n / 10 > i * n / 10
        };
        let (first, spare) = if article {
            (&mut articles, &mut notes)
        } else {
            (&mut notes, &mut articles)
        };
        if let Some(id) = first.pop_front().or_else(|| spare.pop_front()) {
            order.push(id);
        }
    }
    order
}

#[test]
fn quotas_preserve_both_cursors_and_fill_short_pages() {
    let ids = interleave((1..=15).collect(), (101..=107).collect(), 3);
    assert_eq!(
        ids,
        [
            1, 2, 101, 3, 4, 102, 5, 6, 7, 103, 8, 9, 104, 10, 11, 105, 12, 13, 14, 106, 15, 107
        ]
    );
    assert_eq!(interleave([1].into(), [2, 3, 4].into(), 3), [1, 2, 3, 4]);
    assert_eq!(interleave([1, 2, 3, 4].into(), [].into(), 3), [1, 2, 3, 4]);
    assert!(interleave([].into(), [].into(), 3).is_empty());
}

#[test]
fn every_mixed_quota_preserves_order_and_exhausts_both_sources() {
    for quota in 1..=9 {
        let order = interleave((1..=100).collect(), (101..=200).collect(), quota);
        for group in order[..100].chunks(10) {
            assert_eq!(group.iter().filter(|&&id| id > 100).count(), quota as usize);
        }
        let (notes, articles): (Vec<_>, Vec<_>) = order.into_iter().partition(|&n| n <= 100);
        assert_eq!(notes, (1..=100).collect::<Vec<_>>());
        assert_eq!(articles, (101..=200).collect::<Vec<_>>());
    }
}
