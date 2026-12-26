use super::{Error, Library, Result};
use rusqlite::params;
use serde::Serialize;
use std::collections::HashMap;

/// The order is frozen for the lifetime of the search dialog.
pub struct SearchHits {
    ids: Vec<i64>,
    term: String,
    documents: HashMap<i64, i64>,
    counts: HashMap<i64, usize>,
}

#[derive(Serialize, Debug)]
pub struct SearchPage {
    pub page: usize,
    pub total: usize,
    pub pages: usize,
    pub rows: Vec<SearchRow>,
    pub sources: usize,
}

#[derive(Serialize, Debug)]
pub struct SearchRow {
    pub id: i64,
    pub title: String,
    pub name: String,
    pub summary: String,
    pub matches: usize,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Recommendation(pub i64, pub &'static str);

const PAGE_SIZE: usize = 25;

impl Library {
    pub fn interrupt_handle(&self) -> impl Fn() + Send + Sync + use<> {
        let handle = self.0.get_interrupt_handle();
        move || handle.interrupt()
    }

    /// Use an exact phrase, never FTS query syntax supplied by a user.
    /// One/two-character searches cannot use a trigram index.
    pub fn search(&self, query: &str) -> Result<SearchHits> {
        self.search_in(query, "")
    }
    pub fn search_in(&self, query: &str, scope: &str) -> Result<SearchHits> {
        // Finish every filter before freezing source counts and pagination.
        let grouped = scope.starts_with("group:");
        let mut hits = self.match_query(query, scope.strip_prefix("group:").unwrap_or(scope))?;
        let mut first = HashMap::new();
        for (index, id) in hits.ids.iter().enumerate() {
            let doc = hits.documents[id];
            first.entry(doc).or_insert(index);
            *hits.counts.entry(doc).or_default() += 1;
        }
        if grouped {
            hits.ids.sort_by_key(|id| first[&hits.documents[id]]);
        }
        Ok(hits)
    }

    fn match_query(&self, query: &str, scope: &str) -> Result<SearchHits> {
        let q = query.trim();
        if q.contains('\0') || q.chars().count() > 512 {
            return Err(Error::InvalidQuery);
        }
        if let Some(source) = scope.strip_prefix("all:") {
            let mut words = q.split_whitespace();
            let mut hits = self.match_query(words.next().unwrap_or(""), source)?;
            for (index, word) in words.enumerate() {
                if index >= 11 {
                    return Err(Error::InvalidQuery);
                }
                if hits.ids.is_empty() {
                    break;
                }
                let matches: std::collections::HashSet<_> =
                    self.match_query(word, source)?.ids.into_iter().collect();
                hits.ids.retain(|id| matches.contains(id));
            }
            return Ok(hits);
        }
        if let Some(raw) = scope.strip_prefix("set:") {
            let selected: Vec<i64> = serde_json::from_str(raw).map_err(|_| Error::InvalidQuery)?;
            let selected: std::collections::HashSet<_> = selected.into_iter().collect();
            let mut hits = self.match_query(q, "")?;
            hits.ids.retain(|id| selected.contains(id));
            return Ok(hits);
        }
        if scope == "code" {
            let mut hits = self.match_query(q, "")?;
            let mut stmt = self.0.prepare("SELECT body FROM card WHERE id=?1")?;
            let mut ids = Vec::new();
            let term = q.to_lowercase();
            for id in hits.ids {
                let body: String = stmt.query_row([id], |r| r.get(0))?;
                let mut block = false;
                if pulldown_cmark::Parser::new(&body).any(|v| match v {
                    pulldown_cmark::Event::Start(pulldown_cmark::Tag::CodeBlock(_)) => {
                        block = true;
                        false
                    }
                    pulldown_cmark::Event::End(pulldown_cmark::TagEnd::CodeBlock) => {
                        block = false;
                        false
                    }
                    pulldown_cmark::Event::Text(t) if block => t.to_lowercase().contains(&term),
                    _ => false,
                }) {
                    ids.push(id);
                }
            }
            hits.ids = ids;
            return Ok(hits);
        }
        let (filter, term) = if q.is_empty() {
            ("?1=''", String::new())
        } else if q.chars().count() < 3 {
            (
                "(instr(lower(d.name),lower(?1)) OR instr(lower(c.title),lower(?1))
              OR instr(lower(c.trail),lower(?1)) OR instr(lower(c.body),lower(?1)))",
                q.to_owned(),
            )
        } else {
            (
                "c.id IN (SELECT rowid FROM card_search WHERE card_search MATCH ?1
               UNION ALL SELECT a.id FROM card a JOIN document b ON a.document_id=b.id
               WHERE a.archived=0 AND instr(lower(b.name),lower(?2)))",
                format!("\"{}\"", q.replace('"', "\"\"")),
            )
        };
        let sql = format!(
            "SELECT c.id,d.id FROM card c JOIN document d ON d.id=c.document_id
            WHERE c.archived=0 AND ({filter}
              OR c.id IN (SELECT card_id FROM annotation WHERE instr(lower(memo),lower(?2)) OR instr(lower(quote),lower(?2)))
              OR c.id IN (SELECT card_id FROM study_member JOIN study_label ON label_id=id WHERE instr(lower(name),lower(?2)))) AND (
              ?3='' OR (?3='rss' AND EXISTS(SELECT 1 FROM rss_source WHERE document_id=d.id))
              OR (?3='notes' AND NOT EXISTS(SELECT 1 FROM rss_source WHERE document_id=d.id))
              OR (?3='favorite' AND EXISTS(SELECT 1 FROM card_state WHERE card_id=c.id AND favorite=1))
              OR (?3='later' AND EXISTS(SELECT 1 FROM card_state WHERE card_id=c.id AND later=1))
              OR (?3='history' AND EXISTS(SELECT 1 FROM card_state WHERE card_id=c.id AND last_read IS NOT NULL))
              OR (?3='marks' AND (EXISTS(SELECT 1 FROM annotation WHERE card_id=c.id AND (instr(lower(memo),lower(?2)) OR instr(lower(quote),lower(?2)))) OR EXISTS(SELECT 1 FROM study_member JOIN study_label ON label_id=id WHERE card_id=c.id AND instr(lower(name),lower(?2)))))
              OR (substr(?3,1,5)='file:' AND d.name=substr(?3,6)))
            ORDER BY d.sample,
              CASE WHEN ?2='' OR instr(lower(c.title),lower(?2)) THEN 0 ELSE 1 END,
              CASE WHEN ?2<>'' AND (EXISTS(SELECT 1 FROM card_state WHERE card_id=c.id AND favorite=1)
                   OR EXISTS(SELECT 1 FROM annotation WHERE card_id=c.id)) THEN 0 ELSE 1 END,
              d.id DESC,c.position,c.id"
        );
        let mut stmt = self.0.prepare(&sql)?;
        let values = [term.as_str(), q, scope];
        let args = &values[..stmt.parameter_count()];
        let mut ids = Vec::new();
        let mut documents = HashMap::new();
        let mut rows = stmt.query(rusqlite::params_from_iter(args))?;
        while let Some(row) = rows.next()? {
            let id = row.get(0)?;
            ids.push(id);
            documents.insert(id, row.get(1)?);
        }
        Ok(SearchHits {
            ids,
            documents,
            counts: HashMap::new(),
            term: q.to_owned(),
        })
    }

    pub fn search_page(&self, hits: &SearchHits, page: usize) -> Result<SearchPage> {
        let total = hits.ids.len();
        let pages = total.div_ceil(PAGE_SIZE);
        if page >= pages.max(1) {
            return Err(Error::Stale);
        }
        let mut stmt=self.0.prepare("SELECT c.title,d.name,
            CASE WHEN ?2<>'' AND instr(lower(c.body),lower(?2))=0 THEN coalesce(
             (SELECT '✎ '||substr(memo,max(1,instr(lower(memo),lower(?2))-24),145) FROM annotation WHERE card_id=c.id AND instr(lower(memo),lower(?2)) LIMIT 1),
             (SELECT '#'||name FROM study_member JOIN study_label ON label_id=id WHERE card_id=c.id AND instr(lower(name),lower(?2)) LIMIT 1),substr(c.body,1,160)) ELSE substr(c.body,CASE WHEN ?2='' THEN 1 ELSE max(1,instr(lower(c.body),lower(?2))-32) END,160) END
            FROM card c JOIN document d ON d.id=c.document_id WHERE c.id=?1 AND c.archived=0")?;
        let rows = hits
            .ids
            .iter()
            .skip(page * PAGE_SIZE)
            .take(PAGE_SIZE)
            .map(|&id| {
                stmt.query_row(params![id, hits.term], |r| {
                    Ok(SearchRow {
                        id,
                        title: r.get(0)?,
                        name: r.get(1)?,
                        summary: r.get(2)?,
                        matches: hits.counts[&hits.documents[&id]],
                    })
                })
            })
            .collect::<rusqlite::Result<_>>()?;
        Ok(SearchPage {
            sources: hits.counts.len(),
            page,
            total,
            pages,
            rows,
        })
    }

    pub fn rebuild_search(&mut self) -> Result<()> {
        let tx = self.0.transaction()?;
        tx.execute_batch(
            "INSERT INTO card_search(card_search) VALUES('rebuild');
            INSERT INTO card_search(card_search,rank) VALUES('integrity-check',1);",
        )?;
        tx.commit()?;
        Ok(())
    }

    /// One weighted permutation per session. Reading a card does not reorder that session.
    pub fn recommendations(&self, now: i64, seed: u64) -> Result<Vec<Recommendation>> {
        self.review_order(now, seed, "all")
    }

    pub fn review_order(&self, now: i64, seed: u64, scope: &str) -> Result<Vec<Recommendation>> {
        let condition = match scope {
            "all" => "1",
            "due" => "p.due<=?1",
            "weak" => "f.rating<2",
            "fresh" => "s.last_read IS NULL AND f.card_id IS NULL",
            "favorites" => "s.favorite=1",
            "covers" => {
                "c.id IN (SELECT card_id FROM annotation WHERE
                 (memo='' AND anchor GLOB 'cover:1:*' AND quote<>'') OR memo GLOB '*{{?*}}*')"
            }
            _ => return Err(Error::InvalidDecision),
        };
        let mut stmt = self.0.prepare(&format!(
            "SELECT c.id,s.later,s.favorite,s.mastered,s.last_read,d.sample,f.rating,p.due,c.document_id
            FROM card c JOIN card_state s ON s.card_id=c.id JOIN document d ON d.id=c.document_id
            LEFT JOIN recall f ON f.card_id=c.id
            LEFT JOIN review_plan p ON p.card_id=c.id
            WHERE c.archived=0 AND s.dismissed=0 AND {condition}"
        ))?;
        let n = stmt.parameter_count();
        let mut ranked = stmt
            .query_map(rusqlite::params_from_iter([now].into_iter().take(n)), |r| {
                let id: i64 = r.get(0)?;
                let later: bool = r.get(1)?;
                let favorite: bool = r.get(2)?;
                let mastered: bool = r.get(3)?;
                let last: Option<i64> = r.get(4)?;
                let sample: bool = r.get(5)?;
                let age = last.map(|t| now.saturating_sub(t));
                let recent = age.is_some_and(|t| t < 86400);
                let (mut weight, mut reason) = if later {
                    (6.0, "稍后再看")
                } else if favorite {
                    (4.0, "收藏回顾")
                } else if last.is_none() {
                    (2.0, "还没读过")
                } else if age.is_some_and(|t| t >= 7 * 86400) {
                    (3.0, "一周未读")
                } else {
                    (1.0, "再次回顾")
                };
                let rating: Option<u8> = r.get(6)?;
                if rating == Some(0) {
                    weight *= 5.0;
                    reason = "忘记了 · 优先回顾";
                }
                if rating == Some(1) {
                    weight *= 1.6;
                    reason = "有印象 · 再巩固";
                }
                if sample && !later && !favorite {
                    weight *= 0.25;
                }
                if mastered {
                    weight *= 0.15;
                    reason = "已掌握 · 偶尔回顾";
                }
                if recent {
                    weight *= 0.08;
                    reason = "近期已读 · 降频";
                }
                let source: i64 = r.get(8)?;
                let due: Option<i64> = r.get(7)?;
                let tier = match due {
                    Some(t) if t <= now => {
                        reason = match rating {
                            Some(0) => "到期 · 忘记了",
                            Some(1) => "到期 · 再巩固",
                            _ => "到期 · 长期回顾",
                        };
                        weight = match rating {
                            Some(0) => 5.0,
                            Some(1) => 2.0,
                            _ => 1.0,
                        } * (1.0 + ((now - t) as f64 / 86400.0).min(14.0));
                        0
                    }
                    Some(_) => {
                        reason = "未到期 · 提前回顾";
                        2
                    }
                    None => 1,
                };
                // SplitMix64 supplies a stable uniform variate for each seed / card pair.
                let mut z = seed.wrapping_add((id as u64).wrapping_mul(0x9e3779b97f4a7c15));
                z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
                z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
                z ^= z >> 31;
                let u = ((z >> 12) as f64 + 0.5) / (1u64 << 52) as f64;
                Ok((tier, -u.ln() / weight, source, Recommendation(id, reason)))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        ranked.sort_unstable_by(|a, b| {
            a.0.cmp(&b.0)
                .then(a.1.total_cmp(&b.1))
                .then(a.3.0.cmp(&b.3.0))
        });
        // Bounded lookahead keeps long single-document queues linear after sorting.
        for i in 2..ranked.len() {
            let (tier, _, source, _) = ranked[i];
            if ranked[i - 1].2 == source
                && ranked[i - 2].2 == source
                && let Some(next) = (i + 1..(i + 13).min(ranked.len()))
                    .find(|&j| ranked[j].0 == tier && ranked[j].2 != source)
            {
                ranked[i..=next].rotate_right(1);
            }
        }
        Ok(ranked.into_iter().map(|(_, _, _, r)| r).collect())
    }
}

// The UI requests one analysis at a time. Return identifiers, never entire card bodies.
impl Library {
    pub fn insights(&self, kind: &str, page: i32) -> Result<Vec<(i64, String, i64)>> {
        if page < 0 {
            return Err(Error::InvalidQuery);
        }
        let sql = match kind {
            "history" => {
                "SELECT s.card_id,s.day,s.seconds FROM study_day s JOIN card c ON s.card_id=c.id WHERE c.archived=0 ORDER BY day DESC,s.opens DESC,c.id DESC"
            }
            "weak" => {
                "SELECT s.card_id,max(s.day),sum(s.forgot) FROM review_day s JOIN card c ON s.card_id=c.id WHERE c.archived=0 AND s.forgot>0 GROUP BY s.card_id HAVING sum(s.forgot)>=2 ORDER BY sum(s.forgot) DESC,max(s.day) DESC,c.id"
            }
            "titles" => {
                "SELECT id,title,n FROM (SELECT id,title,count(*) OVER(PARTITION BY trim(title) COLLATE NOCASE) n FROM card WHERE archived=0 AND trim(title)<>'') WHERE n>1 ORDER BY trim(title) COLLATE NOCASE,id"
            }
            "texts" | "files" => return self.duplicate_rows(kind == "files", page),
            _ => return Err(Error::InvalidQuery),
        };
        let mut stmt = self.0.prepare(&format!("{sql} LIMIT 51 OFFSET ?1"))?;
        Ok(stmt
            .query_map([i64::from(page) * 50], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })?
            .collect::<rusqlite::Result<_>>()?)
    }

    fn duplicate_rows(&self, files: bool, page: i32) -> Result<Vec<(i64, String, i64)>> {
        use sha2::{Digest, Sha256};
        use std::collections::BTreeMap;
        let mut groups = BTreeMap::<[u8; 32], Vec<i64>>::new();
        let mut stmt=self.0.prepare("SELECT document_id,id,body,title FROM card WHERE archived=0 ORDER BY document_id,position")?;
        let mut rows = stmt.query([])?;
        let mut previous = None;
        let mut digest = Sha256::new();
        while let Some(r) = rows.next()? {
            let doc: i64 = r.get(0)?;
            let id: i64 = r.get(1)?;
            let body: String = r.get(2)?;
            if files {
                if let Some((prior, first)) = previous
                    && prior != doc
                {
                    groups
                        .entry(digest.finalize_reset().into())
                        .or_default()
                        .push(first);
                    previous = None;
                }
                previous.get_or_insert((doc, id));
                let title: String = r.get(3)?;
                for field in [title.trim(), body.trim()] {
                    digest.update((field.len() as u64).to_le_bytes());
                    digest.update(field.as_bytes());
                }
            } else if !body.trim().is_empty() {
                groups
                    .entry(Sha256::digest(body.trim()).into())
                    .or_default()
                    .push(id);
            }
        }
        if let Some((_, id)) = previous {
            groups.entry(digest.finalize().into()).or_default().push(id);
        }
        Ok(groups
            .into_values()
            .filter(|ids| ids.len() > 1)
            .enumerate()
            .flat_map(|(i, ids)| {
                let count = ids.len() as i64;
                ids.into_iter()
                    .map(move |id| (id, (i + 1).to_string(), count))
            })
            .skip((page as usize).saturating_mul(50))
            .take(51)
            .collect())
    }
}

#[cfg(test)]
mod insight_tests {
    use super::*;
    #[test]
    fn combined_search_and_duplicate_groups() {
        let tmp = tempfile::tempdir().unwrap();
        let mut db = Library::open(tmp.path().join("feedlearn.db")).unwrap();
        db.import("first.md", "# Example\nred apple green", 0)
            .unwrap();
        db.import("second.md", "# Example\nred apple green", 0)
            .unwrap();
        db.import("third.md", "# Other\nred", 0).unwrap();
        assert_eq!(db.search_in("green red", "all:notes").unwrap().ids.len(), 2);
        assert!(db.search("green red").unwrap().ids.is_empty());
        for kind in ["texts", "titles", "files"] {
            assert_eq!(db.insights(kind, 0).unwrap().len(), 2, "{kind}");
            assert!(db.insights(kind, 1).unwrap().is_empty());
        }
        assert!(db.insights("weak", 0).unwrap().is_empty());
        assert!(db.insights("history", 0).unwrap().is_empty());
        assert!(db.insights("texts", -1).is_err());
    }
}

#[test]
fn scoped_search_keeps_code_and_annotation_context() {
    let mut db = Library::open(":memory:").unwrap();
    db.import(
        "scoped.md",
        "# A\n~~~sh\nprintf a-b.c\n~~~\n# B\nprintf a-b.c",
        0,
    )
    .unwrap();
    let id = db.search_in("a-b.c", "code").unwrap().ids;
    assert_eq!(id.len(), 1);
    db.0.execute(
        "INSERT INTO annotation VALUES(1,?1,'','port:8080','',0)",
        [id[0]],
    )
    .unwrap();
    let hits = db.search_in("port:8080", "marks").unwrap();
    assert_eq!(hits.ids, id);
    assert!(
        db.search_page(&hits, 0).unwrap().rows[0]
            .summary
            .contains("8080")
    );
    assert_eq!(
        db.search_in("a-b.c", &format!("set:[{}]", id[0]))
            .unwrap()
            .ids,
        id
    );
}

#[test]
fn cover_scope_counts_cards_and_ignores_plain_highlights_and_hidden_answers() {
    let mut db = Library::open(":memory:").unwrap();
    let cards = db.index().unwrap().cards;
    let id = cards[0].0;
    let legacy = cards[1].0;
    for (card, anchor, memo) in [
        (id, "cover:1:plain", ""),
        (id, "cover:1:md-1", ""),
        (legacy, "", "one {{answer}}"),
        (cards[2].0, "plain", ""),
        (cards[3].0, "", "regular memo"),
    ] {
        db.0.execute(
            "INSERT INTO annotation(card_id,quote,memo,anchor,start) VALUES(?1,'answer',?2,?3,0)",
            rusqlite::params![card, memo, anchor],
        )
        .unwrap();
    }
    assert_eq!(db.review_order(100, 1, "covers").unwrap().len(), 2);
    db.mark(id, super::Action::Dismissed, true).unwrap();
    let left = db.review_order(100, 1, "covers").unwrap();
    assert_eq!(left.len(), 1);
    assert_eq!(left[0].0, legacy);
}
