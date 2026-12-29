use super::{Error, Library, Result};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use std::io::{Read, Write};

pub(super) fn decode_snapshot(data: &[u8]) -> Result<String> {
    let mut text = String::new();
    flate2::read::ZlibDecoder::new(data)
        .take(crate::MAX_TEXT_BYTES as u64 + 1)
        .read_to_string(&mut text)?;
    if text.len() > crate::MAX_TEXT_BYTES || text.contains('\0') {
        return Err(Error::InvalidFile);
    }
    Ok(text)
}

fn snapshot(db: &Connection, doc: i64, text: &str) -> Result<()> {
    if text.len() > crate::MAX_TEXT_BYTES || text.contains('\0') {
        return Err(Error::InvalidFile);
    }
    let mut compressed = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::fast());
    compressed.write_all(text.as_bytes())?;
    db.execute("INSERT INTO document_snapshot(document_id,content) VALUES(?,?)
        ON CONFLICT(document_id) DO UPDATE SET content=excluded.content WHERE content<>excluded.content",
        params![doc, compressed.finish()?])?;
    Ok(())
}

pub(super) fn save(
    db: &Connection,
    id: i64,
    name: &str,
    text: &str,
    modified: Option<i64>,
) -> Result<()> {
    if !text.is_empty()
        && name
            .rsplit_once('.')
            .and_then(|(_, ext)| crate::DocumentFormat::from_extension(ext))
            .is_some()
    {
        snapshot(db, id, text)?;
    }
    let content = if name.rsplit_once('.').is_some_and(|(_, ext)| {
        matches!(
            crate::DocumentFormat::from_extension(ext),
            Some(crate::DocumentFormat::Markdown)
        )
    }) {
        let source = text.trim_start_matches('\u{feff}').replace("\r\n", "\n");
        let (_, metadata) = crate::context::extract(&source);
        serde_json::to_string(&metadata).map_err(|_| Error::InvalidFile)?
    } else {
        "{}".into()
    };
    db.execute("INSERT INTO note_context(document_id,content,modified,updated) VALUES(?,?,?,unixepoch())
        ON CONFLICT(document_id) DO UPDATE SET content=excluded.content,modified=excluded.modified,updated=excluded.updated",
        params![id,content,modified])?;
    Ok(())
}

impl Library {
    pub fn source_name(&self, id: i64) -> Result<String> {
        Ok(self.0.query_row("SELECT d.name FROM document d JOIN card c ON c.document_id=d.id WHERE c.id=? AND c.archived=0 AND d.sample=0 AND NOT EXISTS(SELECT 1 FROM rss_source WHERE document_id=d.id)",[id],|r|r.get(0))?)
    }
    pub fn document_image_copy(&self, id: i64, src: &str) -> Result<Option<String>> {
        Ok(self.0.query_row("SELECT p.digest FROM picture_copy p JOIN card c ON p.card_id=c.id WHERE c.document_id=(SELECT document_id FROM card WHERE id=?1) AND c.archived=0 AND p.src=?2 ORDER BY c.id=?1 DESC LIMIT 1",params![id,src],|r|r.get(0)).optional()?)
    }
    pub fn original_text(&self, id: i64) -> Result<Option<String>> {
        let bytes: Option<Vec<u8>> = self.0.query_row(
            "SELECT s.content FROM document_snapshot s JOIN card c ON c.document_id=s.document_id
             WHERE c.id=? AND c.archived=0", [id], |r| r.get(0)).optional()?;
        bytes.as_deref().map(decode_snapshot).transpose()
    }

    // Only fill an older missing snapshot when every imported section agrees.
    pub fn restore_original_text(&self, id: i64, source: &str) -> Result<bool> {
        let (doc, name): (i64, String) = self.0.query_row(
            "SELECT d.id,d.name FROM document d JOIN card c ON c.document_id=d.id
             WHERE c.id=? AND c.archived=0",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        let old = super::old_cards(&self.0, doc)?;
        let file = name.rsplit('/').next().ok_or(Error::InvalidFile)?;
        let whole = self.whole_note_layout(doc)?;
        for level in 0..=6 {
            let Ok(parts) = crate::parse::import_sections(file, source, level, whole) else {
                continue;
            };
            if !parts.is_empty()
                && parts.iter().map(|s| (&s.title, &s.trail, &s.body)).eq(old
                    .iter()
                    .filter(|s| !s.archived)
                    .map(|s| (&s.title, &s.trail, &s.body)))
            {
                if self.original_text(id)?.is_none() {
                    snapshot(&self.0, doc, source)?;
                }
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// Heading offsets count UTF-16 units, as in the TS reader. Only top-level
    /// headings split the viewport. A heading inside a fence or disclosure stays inside.
    pub fn original_view(&self, id: i64) -> Result<Value> {
        self.document_view(id, None)
    }

    /// A live read must never change the imported revision or its offline copy.
    pub fn document_view(&self, id: i64, live: Option<&str>) -> Result<Value> {
        use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
        let snapshot = match self.original_text(id) {
            Ok(v) => v,
            Err(_) if live.is_some() => None,
            Err(e) => return Err(e),
        };
        let Some(raw) = live.or(snapshot.as_deref()) else {
            return Ok(Value::Null);
        };
        let name: String = self.0.query_row(
            "SELECT d.name FROM card c JOIN document d ON c.document_id=d.id WHERE c.id=?",
            [id],
            |r| r.get(0),
        )?;
        if raw.len() > crate::MAX_TEXT_BYTES || raw.contains('\0') {
            return Err(Error::InvalidFile);
        }
        let plain = raw.trim_start_matches('\u{feff}').replace("\r\n", "\n");
        let mut hints=self.0.prepare("SELECT id,substr(body,1,240) FROM card WHERE archived=0 AND document_id=(SELECT document_id FROM card WHERE id=?) ORDER BY position")?;
        let anchors = hints
            .query_map([id], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut result = json!({"text":plain,"anchors":anchors,"revision":crate::media::digest(plain.as_bytes()),"offline":live.is_none(),"changed":live.is_some()&&snapshot.as_deref().is_some_and(|old|old!=raw)});
        if name.to_ascii_lowercase().ends_with(".txt") {
            result["headings"] = json!([]);
            return Ok(result);
        }
        let source = &plain;
        let mut headings = Vec::new();
        let mut depth = 0usize;
        let mut title = String::new();
        let mut active = None;
        let mut start = 0;
        let mut offset = 0;
        let folds = crate::folds::outer(source);
        let mut fold = 0;
        for (event, span) in Parser::new_ext(
            source,
            Options::ENABLE_YAML_STYLE_METADATA_BLOCKS
                | Options::ENABLE_FOOTNOTES
                | Options::ENABLE_TABLES
                | Options::ENABLE_STRIKETHROUGH
                | Options::ENABLE_TASKLISTS,
        )
        .into_offset_iter()
        {
            match event {
                Event::Start(tag) => {
                    while fold < folds.len() && folds[fold].span.end <= span.start {
                        fold += 1;
                    }
                    if let Tag::Heading { level, .. } = tag
                        && depth == 0
                        && !folds
                            .get(fold)
                            .is_some_and(|f| f.span.contains(&span.start))
                    {
                        active = Some((span.start, level as u8));
                        title.clear();
                    }
                    depth += 1;
                }
                Event::End(tag) => {
                    depth = depth.saturating_sub(1);
                    if let TagEnd::Heading(_) = tag
                        && let Some((at, level)) = active.take()
                    {
                        offset += source[start..at].encode_utf16().count();
                        start = at;
                        headings.push(json!([offset, level, title]));
                    }
                }
                Event::Text(t) | Event::Code(t) if active.is_some() => title.push_str(&t),
                _ => {}
            }
        }
        result["headings"] = json!(headings);
        Ok(result)
    }

    pub fn note_context(&self, id: i64) -> Result<Value> {
        let mut result = self
            .0
            .query_row(
                "SELECT d.revision,a.arrived,n.updated,n.modified,n.content,i.link,c.trail,d.name
            FROM card c JOIN document d ON d.id=c.document_id
            LEFT JOIN document_arrival a ON a.document_id=d.id
            LEFT JOIN note_context n ON n.document_id=d.id
            LEFT JOIN rss_item i ON i.card_id=c.id
            WHERE c.id=? AND c.archived=0",
                [id],
                |r| {
                    let metadata = r
                        .get::<_, Option<String>>(4)?
                        .and_then(|s| serde_json::from_str::<crate::context::Metadata>(&s).ok());
                    let name = r.get::<_, String>(7)?;
                    let pages = if name.to_ascii_lowercase().ends_with(".pdf") {
                        super::pdf::page_span(&r.get::<_, String>(6)?)
                    } else {
                        None
                    };
                    Ok(
                        json!({"revision":r.get::<_,i64>(0)?,"imported":r.get::<_,Option<i64>>(1)?,
                    "updated":r.get::<_,Option<i64>>(2)?,"modified":r.get::<_,Option<i64>>(3)?,
                    "meta":metadata,"link":r.get::<_,Option<String>>(5)?,"pages":pages}),
                    )
                },
            )
            .optional()?
            .ok_or(Error::Stale)?;
        let mut checks = self.0.prepare_cached(
            "SELECT id,block,offset,quote,revision FROM passage_check WHERE card_id=? ORDER BY id",
        )?;
        let rows = checks.query_map([id], |r| {
            Ok(json!({
                "id":r.get::<_,i64>(0)?,
                "anchor":r.get::<_,String>(1)?,
                "start":r.get::<_,i64>(2)?,
                "quote":r.get::<_,String>(3)?,
                "revision":r.get::<_,i64>(4)?
            }))
        })?;
        result["checks"] = Value::Array(rows.collect::<rusqlite::Result<Vec<_>>>()?);
        Ok(result)
    }

    pub fn check_passage(
        &self,
        card: i64,
        revision: i64,
        block: &str,
        offset: i64,
        quote: &str,
        remove: bool,
    ) -> Result<()> {
        if block.len() > 512
            || offset < 0
            || quote.trim().is_empty()
            || quote.chars().count() > 4096
            || block.contains('\0')
            || quote.contains('\0')
        {
            return Err(Error::InvalidDecision);
        }
        let sql = if remove {
            "DELETE FROM passage_check WHERE card_id=?1 AND block=?2 AND offset=?3 AND quote=?4 AND EXISTS
            (SELECT 1 FROM card c JOIN document d ON d.id=c.document_id WHERE c.id=?1 AND c.archived=0 AND d.revision=?5)"
        } else {
            "INSERT INTO passage_check(card_id,block,offset,quote,revision)
            SELECT ?1,?2,?3,?4,?5 FROM card c JOIN document d ON d.id=c.document_id WHERE c.id=?1 AND c.archived=0 AND d.revision=?5
            ON CONFLICT(card_id,block,offset,quote) DO UPDATE SET revision=excluded.revision"
        };
        if self
            .0
            .execute(sql, params![card, block, offset, quote, revision])?
            != 1
        {
            return Err(Error::Stale);
        }
        Ok(())
    }
}
