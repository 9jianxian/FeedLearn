//! Build scopes from active cards in a read-only snapshot. Never accept a URL from the UI.
use super::{Library, Result, sources};
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};

#[derive(serde::Serialize)]
pub struct CacheTarget {
    pub kind: &'static str,
    pub label: String,
    pub count: usize,
    #[serde(skip)]
    pub urls: BTreeSet<Arc<str>>,
}

impl Library {
    pub fn cache_targets(&self, cancel: &AtomicBool) -> Result<Vec<CacheTarget>> {
        let mut groups = BTreeMap::new();
        let mut rows=self.0.prepare(
            "SELECT c.id,c.title,d.id,d.name,f.relative,s.title,
                    CASE WHEN s.document_id IS NULL THEN c.body END
             FROM card c JOIN document d ON d.id=c.document_id
             LEFT JOIN folder_source f ON f.document_id=d.id
             LEFT JOIN rss_source s ON s.document_id=d.id
             WHERE c.archived=0 AND d.sample=0 AND
               ((s.document_id IS NOT NULL AND EXISTS (SELECT 1 FROM figure WHERE card_id=c.id))
                OR (s.document_id IS NULL AND (lower(d.name) LIKE '%.md' OR lower(d.name) LIKE '%.markdown')
                    AND (instr(c.body,'![')>0 OR instr(c.body,'<')>0)))")?;
        let mut figures = self.0.prepare("SELECT src FROM figure WHERE card_id=?")?;
        let mut saved = self
            .0
            .prepare("SELECT 1 FROM picture_copy WHERE card_id=? AND src=?")?;
        let mut cursor = rows.query([])?;
        while let Some(row) = cursor.next()? {
            if cancel.load(Ordering::Relaxed) {
                return Ok(vec![]);
            }
            let id: i64 = row.get(0)?;
            let title: String = row.get(1)?;
            let doc: i64 = row.get(2)?;
            let name: String = row.get(3)?;
            let relative: Option<String> = row.get(4)?;
            let feed: Option<String> = row.get(5)?;
            let raw = if feed.is_some() {
                figures
                    .query_map([id], |r| r.get(0))?
                    .collect::<rusqlite::Result<Vec<String>>>()?
            } else {
                sources(&row.get::<_, String>(6)?)
            };
            let mut urls = Vec::<Arc<str>>::new();
            for src in raw {
                if crate::feeds::feed_url(&src).is_ok()
                    && !saved.exists(rusqlite::params![id, src])?
                {
                    urls.push(src.into());
                }
            }
            if urls.is_empty() {
                continue;
            }
            let mut add = |kind: &'static str, label: String, key: i64| {
                groups
                    .entry((kind, label, key))
                    .or_insert_with(BTreeSet::new)
                    .extend(urls.iter().cloned());
            };
            add("all", String::new(), 0);
            add(
                "article",
                format!("{title} · {}", feed.as_ref().unwrap_or(&name)),
                id,
            );
            if feed.is_none() {
                add("note", name.clone(), doc);
                // Folder imports have a unique visible root including its database id.
                if let Some(rel) = relative
                    && let Some(prefix) = name.strip_suffix(&rel)
                {
                    let mut path = prefix.trim_end_matches('/').to_owned();
                    if !path.is_empty() {
                        add("folder", path.clone(), 0);
                        if let Some((dirs, _)) = rel.rsplit_once('/') {
                            for part in dirs.split('/') {
                                path.push('/');
                                path.push_str(part);
                                add("folder", path.clone(), 0);
                            }
                        }
                    }
                }
            }
        }
        Ok(groups
            .into_iter()
            .map(|((kind, label, _), urls)| CacheTarget {
                kind,
                label,
                count: urls.len(),
                urls,
            })
            .collect())
    }
}
