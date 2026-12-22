use super::{Error, Library, Result};
use rusqlite::params;
use serde::Serialize;

/// The order is frozen for the lifetime of the search dialog.
pub struct SearchHits {
    ids: Vec<i64>,
    term: String,
}

#[derive(Serialize, Debug)]
pub struct SearchPage {
    pub page: usize,
    pub total: usize,
    pub pages: usize,
    pub rows: Vec<SearchRow>,
}

#[derive(Serialize, Debug)]
pub struct SearchRow {
    pub id: i64,
    pub title: String,
    pub name: String,
    pub summary: String,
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
        let q = query.trim();
        if q.contains('\0') || q.chars().count() > 512 {
            return Err(Error::InvalidQuery);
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
            "SELECT c.id FROM card c JOIN document d ON d.id=c.document_id
            WHERE c.archived=0 AND {filter} AND (
              ?3='' OR (?3='rss' AND EXISTS(SELECT 1 FROM rss_source WHERE document_id=d.id))
              OR (?3='notes' AND NOT EXISTS(SELECT 1 FROM rss_source WHERE document_id=d.id))
              OR (?3='favorite' AND EXISTS(SELECT 1 FROM card_state WHERE card_id=c.id AND favorite=1))
              OR (substr(?3,1,5)='file:' AND d.name=substr(?3,6)))
            ORDER BY d.sample,d.id DESC,c.position,c.id"
        );
        let mut stmt = self.0.prepare(&sql)?;
        let values = [term.as_str(), q, scope];
        let args = &values[..stmt.parameter_count()];
        let ids = stmt
            .query_map(rusqlite::params_from_iter(args), |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(SearchHits {
            ids,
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
            substr(c.body,CASE WHEN ?2='' THEN 1 ELSE max(1,instr(lower(c.body),lower(?2))-32) END,160)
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
                    })
                })
            })
            .collect::<rusqlite::Result<_>>()?;
        Ok(SearchPage {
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
