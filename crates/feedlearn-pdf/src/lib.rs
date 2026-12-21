//! Local extraction only. No document actions, links, image decoding or file writes.
mod chapters;
mod grouping;
mod text;
use feedlearn_core::pdf::{MAX_CARDS, MAX_PAGES, MAX_TEXT, PdfRules};
use text::Layout;

use feedlearn_core::Section;
use lopdf::{Document, LoadOptions};
use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

pub const MAX_BYTES: usize = 128 * 1024 * 1024;
const STREAM_LIMIT: usize = 8 * 1024 * 1024;
const TEXT_LIMIT: usize = MAX_TEXT;
const BAD: &str = "无法读取 PDF，请检查文件是否完整";
const LOCKED: &str = "暂不支持加密或需要密码的 PDF，请选择未加密的副本";
const LARGE: &str = "PDF 提取结果超过 32 MiB 或 20000 张卡片，请缩小范围或分卷导入";
const SCAN: &str = "没有提取到可用文字，可能是扫描件或图片。当前版本不支持 OCR 文字识别";

pub struct Extraction {
    pub pages: usize,
    pub sections: Vec<Section>,
    pub empty: Vec<usize>,
    pub failed: Vec<usize>,
    pub columns: Vec<usize>,
}

impl Extraction {
    /// A bookmark can end midway down the page on which its sibling begins.
    /// Prefer verified coverage to the estimate from the outline alone.
    pub fn include_continuation_pages(&self, chapters: &mut [(usize, usize, String)]) {
        let mut ends = std::collections::HashMap::new();
        for section in &self.sections {
            if let Some((first, last)) = feedlearn_core::pdf::page_span(&section.trail)
                && last > first
            {
                ends.insert((first, section.title.as_str()), last);
            }
        }
        for (start, end, name) in chapters {
            if let Some(&last) = ends.get(&(*start, name.as_str())) {
                *end = (*end).max(last);
            }
        }
    }

    pub fn incomplete(&self) -> bool {
        !self.empty.is_empty() || !self.failed.is_empty()
    }
}

pub fn extract(
    bytes: &[u8],
    cancel: &AtomicBool,
    report: impl FnMut(usize, usize),
) -> Result<Extraction, &'static str> {
    Source::load(bytes)?.extract(&PdfRules::default(), cancel, report)
}

pub struct Source {
    doc: Document,
    ids: Vec<lopdf::ObjectId>,
}

impl Source {
    pub fn load(bytes: &[u8]) -> Result<Self, &'static str> {
        if bytes.len() > MAX_BYTES {
            return Err("PDF 文件超过 128 MiB，请分卷导入");
        }
        if !bytes.starts_with(b"%PDF-") {
            return Err(BAD);
        }
        let doc = Document::load_mem_with_options(
            bytes,
            LoadOptions::with_max_decompressed_size(STREAM_LIMIT),
        )
        .map_err(|e| match e {
            lopdf::Error::InvalidPassword | lopdf::Error::Decryption(_) => LOCKED,
            _ => BAD,
        })?;
        if doc.was_encrypted() || doc.trailer.has(b"Encrypt") {
            return Err(LOCKED);
        }
        let ids: Vec<_> = doc.page_iter().take(MAX_PAGES + 1).collect();
        let pages = ids.len();
        if pages == 0 {
            return Err(BAD);
        }
        if pages > MAX_PAGES {
            return Err("PDF 超过 6000 页，请分卷导入");
        }
        // Never silently renumber later pages when the page tree is damaged.
        let declared = doc
            .catalog()
            .and_then(|catalog| catalog.get(b"Pages"))
            .and_then(|pages| doc.dereference(pages))
            .and_then(|(_, pages)| pages.as_dict())
            .and_then(|pages| pages.get(b"Count"))
            .and_then(|n| n.as_i64())
            .map_err(|_| BAD)?;
        if declared != pages as i64 {
            return Err("PDF 页数与目录不一致，无法确认页码，请检查文件是否完整");
        }
        Ok(Self { doc, ids })
    }

    pub fn pages(&self) -> usize {
        self.ids.len()
    }

    pub fn chapters(&self) -> Vec<(usize, usize, String)> {
        chapters::outline(&self.doc, &self.ids)
            .into_iter()
            .map(|entry| (entry.page, entry.end, entry.title))
            .collect()
    }

    pub fn contains(&self, page: usize, body: &str) -> bool {
        !body.trim().is_empty()
            && page > 0
            && self.ids.get(page - 1).is_some_and(|id| {
                // Existing cards may still have the original drawing order.
                [Layout::Spaced, Layout::Compact, Layout::DrawingOrder]
                    .into_iter()
                    .any(|layout| {
                        text::page(&self.doc, *id, &AtomicBool::new(false), layout)
                            .is_ok_and(|(text, _)| text.contains(body))
                    })
            })
    }

    /// Verify every page in a chapter before displaying any of its pages.
    pub fn contains_span(&self, first: usize, last: usize, body: &str) -> bool {
        if first == last {
            return self.contains(first, body);
        }
        if first == 0 || last < first || last > self.pages() || body.trim().is_empty() {
            return false;
        }
        [Layout::Spaced, Layout::Compact]
            .into_iter()
            .any(|layout| self.matches_span(first, last, body, layout))
    }

    fn matches_span(&self, first: usize, last: usize, body: &str, layout: Layout) -> bool {
        let mut joined = String::new();
        let mut first_end = 0;
        let mut last_start = 0;
        let cancel = AtomicBool::new(false);
        for id in &self.ids[first - 1..last] {
            let Ok((part, _)) = text::page(&self.doc, *id, &cancel, layout) else {
                return false;
            };
            if part.is_empty() || joined.len() + part.len() > TEXT_LIMIT + MAX_PAGES {
                return false;
            }
            if joined.is_empty() {
                first_end = part.len();
            } else {
                joined.push('\n');
            }
            last_start = joined.len();
            joined.push_str(&part);
        }
        joined
            .match_indices(body)
            .any(|(offset, _)| offset < first_end && offset + body.len() > last_start)
    }

    pub fn extract(
        &self,
        rules: &PdfRules,
        cancel: &AtomicBool,
        mut report: impl FnMut(usize, usize),
    ) -> Result<Extraction, &'static str> {
        let pages = self.pages();
        let selected = rules
            .selection(pages)
            .map_err(|_| "请检查页码范围和切分字数")?;
        let total = selected.len();
        let start = Instant::now();
        let check = || {
            if cancel.load(Ordering::Relaxed) {
                Err("已取消 PDF 解析")
            } else if start.elapsed() > Duration::from_secs(180) {
                Err("PDF 解析超时，请分卷导入")
            } else {
                Ok(())
            }
        };
        check()?;
        let mut result = Extraction {
            pages,
            sections: vec![],
            empty: vec![],
            failed: vec![],
            columns: vec![],
        };
        report(0, total);
        let outline = chapters::outline(&self.doc, &self.ids);
        let mut remaining = TEXT_LIMIT;
        let mut chapter = grouping::Group::default();
        for (i, number) in selected.into_iter().enumerate() {
            check()?;
            let id = self.ids[number - 1];
            match text::page(&self.doc, id, cancel, Layout::Spaced) {
                Ok((body, _)) if body.is_empty() => result.empty.push(number),
                Ok((body, columns)) => {
                    remaining = remaining.checked_sub(body.len()).ok_or(LARGE)?;
                    if columns {
                        result.columns.push(number);
                    }
                    let titles = chapters::titles(&outline, number, &body);
                    chapter.push(&mut result.sections, number, &body, rules, &titles)?;
                }
                Err(()) => result.failed.push(number),
            }
            report(i + 1, total);
        }
        check()?;
        chapter.finish(&mut result.sections)?;
        if result.sections.iter().map(|s| s.body.len()).sum::<usize>() > TEXT_LIMIT {
            return Err(LARGE);
        }
        if result.sections.is_empty() {
            return Err(if result.failed.is_empty() {
                SCAN
            } else {
                "未提取到有效文字，可能是扫描件、字体编码异常或页面损坏。当前版本不支持 OCR 文字识别"
            });
        }
        Ok(result)
    }
}

// Keep pages independent so inserting a page does not recut the rest of a book.
// Prefer paragraph or sentence endings. All offsets are UTF-8 boundaries.
fn split(
    out: &mut Vec<Section>,
    page: usize,
    mut rest: &str,
    rules: &PdfRules,
    titles: &chapters::Headings<'_>,
) -> Result<(), &'static str> {
    let first = out.len();
    let page_len = rest.len();
    while !rest.is_empty() {
        if out.len() >= MAX_CARDS {
            return Err(LARGE);
        }
        let mut end = rest.len();
        let mut boundary = None;
        for (n, (offset, ch)) in rest.char_indices().enumerate() {
            if n >= rules.length {
                end = boundary.unwrap_or(offset);
                break;
            }
            if rules.sentences
                && n >= rules.length / 2
                && matches!(ch, '\n' | '。' | '！' | '？' | '!' | '?' | '.' | '；')
            {
                boundary = Some(offset + ch.len_utf8());
            }
        }
        let body = rest[..end].trim_end();
        let first_line = body.lines().next().unwrap_or("");
        let offset = page_len - rest.len();
        let active = titles
            .anchors
            .partition_point(|(start, _)| *start <= offset);
        let title = chapters::marked_heading(first_line)
            .or_else(|| {
                titles.anchors[..active]
                    .last()
                    .map(|(_, entry)| entry.title.as_str())
            })
            .or(titles.fallback)
            .unwrap_or(first_line)
            .trim_start()
            .chars()
            .take(40)
            .collect();
        out.push(Section {
            title,
            trail: format!("PDF · 第 {page} 页"),
            body: body.into(),
        });
        rest = rest[end..].trim_start_matches('\n');
    }
    let total = out.len() - first;
    if total > 1 {
        for (i, part) in out[first..].iter_mut().enumerate() {
            part.trail.push_str(&format!(" · {}/{total}", i + 1));
        }
    }
    Ok(())
}
