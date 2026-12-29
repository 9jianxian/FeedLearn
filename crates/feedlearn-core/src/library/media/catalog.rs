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
        self.image_targets(cancel, None)
    }

    /// An imported folder is identified by its registered root and full
    /// relative directory, never by a display label or a UI-supplied URL.
    pub fn folder_cache_targets(
        &self,
        cancel: &AtomicBool,
        root: &str,
        prefix: &str,
    ) -> Result<Vec<CacheTarget>> {
        if root.is_empty() || (!prefix.is_empty() && !prefix.ends_with('/')) {
            return Err(super::Error::InvalidDecision);
        }
        self.image_targets(cancel, Some((root, prefix)))
    }

    fn image_targets(
        &self,
        cancel: &AtomicBool,
        scope: Option<(&str, &str)>,
    ) -> Result<Vec<CacheTarget>> {
        let mut groups = BTreeMap::new();
        // Folder jobs start at the registered root. A global scan visits each
        // candidate once and joins RSS figures instead of querying per image.
        let from = if scope.is_some() {
            "FROM folder_root r JOIN folder_source f ON f.root_id=r.id
             JOIN document d ON d.id=f.document_id JOIN card c ON c.document_id=d.id"
        } else {
            "FROM card c JOIN document d ON d.id=c.document_id
             LEFT JOIN folder_source f ON f.document_id=d.id"
        };
        let filter = if scope.is_some() {
            "r.path=?1 COLLATE BINARY AND instr(f.relative,?2)=1 AND s.document_id IS NULL AND"
        } else {
            ""
        };
        let mut rows=self.0.prepare(&format!(
            "SELECT c.id,c.title,d.id,d.name,f.relative,s.title,
                    CASE WHEN s.document_id IS NULL THEN c.body END,g.src,
                    CASE WHEN s.document_id IS NULL THEN
                     (SELECT json_group_array(src) FROM picture_copy WHERE card_id=c.id) END
             {from}
             LEFT JOIN rss_source s ON s.document_id=d.id
             LEFT JOIN figure g ON s.document_id IS NOT NULL AND g.card_id=c.id
             WHERE c.archived=0 AND d.sample=0 AND {filter}
               ((g.src IS NOT NULL AND NOT EXISTS
                   (SELECT 1 FROM picture_copy WHERE card_id=c.id AND src=g.src))
                OR (s.document_id IS NULL AND (lower(d.name) LIKE '%.md' OR lower(d.name) LIKE '%.markdown')
                    AND (instr(c.body,'![')>0 OR instr(c.body,'<')>0)))"))?;
        let mut cursor = if let Some((root, prefix)) = scope {
            rows.query([root, prefix])?
        } else {
            rows.query([])?
        };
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
            let mut urls = Vec::<Arc<str>>::new();
            if feed.is_some() {
                let src: String = row.get(7)?;
                if crate::feeds::feed_url(&src).is_ok() {
                    urls.push(src.into());
                }
            } else {
                let saved: String = row.get(8)?;
                let skipped: std::collections::HashSet<String> =
                    serde_json::from_str(&saved).map_err(|_| crate::Error::Incomplete)?;
                for src in sources(&row.get::<_, String>(6)?) {
                    if !skipped.contains(&src) && crate::feeds::feed_url(&src).is_ok() {
                        urls.push(src.into());
                    }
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
            if scope.is_some() {
                add("folder", String::new(), 0);
                continue;
            }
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
