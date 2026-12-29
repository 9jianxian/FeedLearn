use super::{Error, Library, Result, Section, document};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

pub const MAX_PAGES: usize = 6000;
pub const MAX_CARDS: usize = 20000;
pub const MAX_TEXT: usize = 32 * 1024 * 1024;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct PdfRules {
    pub pages: String,
    pub length: usize,
    pub sentences: bool,
}

impl Default for PdfRules {
    fn default() -> Self {
        Self {
            pages: String::new(),
            length: 1100,
            sentences: true,
        }
    }
}

impl PdfRules {
    /// An empty range means all pages, including new pages on the next import.
    pub fn selection(&self, count: usize) -> Result<Vec<usize>> {
        if !(1..=MAX_PAGES).contains(&count)
            || !(300..=4000).contains(&self.length)
            || self.pages.len() > 4096
        {
            return Err(Error::PdfRules);
        }
        if self.pages.trim().is_empty() {
            return Ok((1..=count).collect());
        }
        let mut selected = vec![false; count];
        let number = |s: &str| {
            s.trim()
                .parse::<usize>()
                .ok()
                .filter(|n| (1..=count).contains(n))
                .ok_or(Error::PdfRules)
        };
        for group in self.pages.split([',', '，']) {
            let (start, end) = group.split_once('-').unwrap_or((group, group));
            let (start, end) = (number(start)?, number(end)?);
            if start > end {
                return Err(Error::PdfRules);
            }
            selected[start - 1..end].fill(true);
        }
        Ok((1..=count).filter(|n| selected[n - 1]).collect())
    }
    pub(super) fn write(&self, conn: &Connection, id: i64) -> Result<()> {
        self.selection(MAX_PAGES)?;
        conn.execute("INSERT OR REPLACE INTO pdf_rules(document_id,pages,length,sentences) VALUES(?1,?2,?3,?4)",
            params![id,self.pages,self.length as u32,self.sentences])?;
        Ok(())
    }
}

pub fn page_span(trail: &str) -> Option<(usize, usize)> {
    let (pages, suffix) = trail.strip_prefix("PDF · 第 ")?.split_once(" 页")?;
    let (first, last) = if let Some((first, last)) = pages.split_once('–') {
        if suffix != " · 章节" && !suffix.starts_with(" · 章节 / ") {
            return None;
        }
        (first.parse().ok()?, last.parse().ok()?)
    } else {
        let n = pages.parse().ok()?;
        (n, n)
    };
    (first > 0 && first <= last && last <= MAX_PAGES).then_some((first, last))
}

pub fn page_number(trail: &str) -> Option<usize> {
    page_span(trail).map(|span| span.0)
}

// A stored chapter is indivisible. Replacing just a subset of its pages
// would either discard an unselected suffix or duplicate overlapping content.
pub(super) fn selected_span(trail: &str, selection: &[usize]) -> Result<bool> {
    let (first, last) = page_span(trail).ok_or(Error::PdfRules)?;
    let count = selection.partition_point(|&page| page <= last)
        - selection.partition_point(|&page| page < first);
    if count > 0 && count != last - first + 1 {
        return Err(Error::PdfChapterRange);
    }
    Ok(count > 0)
}

impl Library {
    pub fn pdf_card(&self, id: i64) -> Result<(String, String)> {
        self.0.query_row("SELECT c.trail,c.body FROM card c JOIN document d ON c.document_id=d.id WHERE c.id=?1 AND c.archived=0 AND lower(substr(d.name,-4))='.pdf' AND (instr(d.name,'/')=0 OR EXISTS(SELECT 1 FROM folder_source f WHERE f.document_id=d.id))",
            [id],|row|Ok((row.get(0)?,row.get(1)?))).optional()?.ok_or(Error::Stale)
    }

    pub fn pdf_rules(&self, name: &str) -> Result<PdfRules> {
        Ok(self.0.query_row("SELECT p.pages,p.length,p.sentences FROM pdf_rules p JOIN document d ON d.id=p.document_id WHERE d.name=?1",
            [name],|row|Ok(PdfRules{pages:row.get(0)?,length:row.get::<_,u32>(1)? as usize,sentences:row.get(2)?})).optional()?.unwrap_or_default())
    }

    /// Unselected pages participate as exact, unchanged sections. This reserves
    /// their old identities even if a selected page contains identical text.
    pub fn preview_pdf_range(
        &self,
        name: &str,
        mut parts: Vec<Section>,
        partial: bool,
        rules: PdfRules,
    ) -> Result<(super::Preview, usize)> {
        self.discard_preview();
        let selected = rules.selection(MAX_PAGES)?;
        if parts.is_empty() {
            return Err(Error::PdfRules);
        }
        for section in &parts {
            if !selected_span(&section.trail, &selected)? {
                return Err(Error::PdfRules);
            }
        }
        let initial = parts.len();
        if !rules.pages.trim().is_empty()
            && let Some((id, _)) = document(&self.0, name)?
        {
            let mut stmt=self.0.prepare("SELECT title,trail,body FROM card WHERE document_id=?1 AND archived=0 ORDER BY position")?;
            let mut rows = stmt.query([id])?;
            while let Some(row) = rows.next()? {
                let trail: String = row.get(1)?;
                if !selected_span(&trail, &selected)? {
                    parts.push(Section {
                        title: row.get(0)?,
                        trail,
                        body: row.get(2)?,
                    });
                }
            }
            parts.sort_by_key(|s| page_number(&s.trail));
        }
        let retained = parts.len() - initial;
        let preview = self.stage_pdf(name, parts, partial, rules)?;
        Ok((preview, retained))
    }
}
