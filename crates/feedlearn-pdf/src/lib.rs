//! Local extraction only. No document actions, links, image decoding or file writes.
mod figures;
pub use figures::Region;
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

pub const MAX_BYTES: usize = feedlearn_core::media::PDF_LIMIT;
const STREAM_LIMIT: usize = 8 * 1024 * 1024;
const TEXT_LIMIT: usize = MAX_TEXT;
const BAD: &str = "无法读取 PDF，请检查文件是否完整";
const LOCKED: &str = "暂不支持加密或需要密码的 PDF，请选择未加密的副本";
const LARGE: &str = "PDF 提取结果超过 32 MiB 或 20000 张卡片，请缩小范围或分卷导入";
const SCAN: &str = "没有提取到可用文字，可能是扫描件或图片。当前版本不支持 OCR 文字识别";

pub struct Extraction {
    pub regions: Vec<Region>,
    pub pages: usize,
    pub sections: Vec<Section>,
    pub empty: Vec<usize>,
    pub contents: Vec<usize>,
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
                [
                    Layout::Reading,
                    Layout::Spaced,
                    Layout::Compact,
                    Layout::DrawingOrder,
                ]
                .into_iter()
                .any(|layout| {
                    text::page(&self.doc, *id, &AtomicBool::new(false), layout)
                        .is_ok_and(|(text, _)| text.contains(body))
                }) || self.lopdf_text(page).is_ok_and(|text| text.contains(body))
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
        [Layout::Reading, Layout::Spaced, Layout::Compact]
            .into_iter()
            .any(|layout| self.matches_span(first, last, body, Some(layout)))
            || self.matches_span(first, last, body, None)
    }

    fn lopdf_text(&self, number: usize) -> Result<String, ()> {
        let raw = self
            .doc
            .extract_text_with_limit(&[number as u32], STREAM_LIMIT)
            .map_err(|_| ())?;
        if raw.len() > TEXT_LIMIT || raw.contains('\0') {
            return Err(());
        }
        Ok(raw.trim().to_owned())
    }

    fn matches_span(&self, first: usize, last: usize, body: &str, layout: Option<Layout>) -> bool {
        let mut joined = String::new();
        let mut first_end = 0;
        let mut last_start = 0;
        let cancel = AtomicBool::new(false);
        for (n, id) in self.ids[first - 1..last].iter().enumerate() {
            let res = match layout {
                Some(l) => text::page(&self.doc, *id, &cancel, l).map(|v| v.0),
                None => self.lopdf_text(first + n),
            };
            let Ok(part) = res else {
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
        report: impl FnMut(usize, usize),
    ) -> Result<Extraction, &'static str> {
        self.extract_using(rules, false, cancel, report)
    }

    pub fn extract_using(
        &self,
        rules: &PdfRules,
        use_lopdf: bool,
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
        let mut positions = vec![];
        let mut combined = String::new();
        let mut result = Extraction {
            regions: vec![],
            pages,
            sections: vec![],
            empty: vec![],
            contents: vec![],
            failed: vec![],
            columns: vec![],
        };
        report(0, total);
        let mut outline = chapters::outline(&self.doc, &self.ids);
        let toc_pages: std::collections::HashSet<_> = outline
            .iter()
            .filter(|e| chapters::contents_title(&e.title))
            .map(|e| e.page)
            .collect();
        if rules.sentences {
            outline.retain(|e| !chapters::contents_title(&e.title));
        }
        let mut remaining = TEXT_LIMIT;
        let mut chapter = grouping::Group::default();
        for (i, number) in selected.into_iter().enumerate() {
            check()?;
            let id = self.ids[number - 1];
            let mut images = vec![];
            let layout = text::inspect(&self.doc, id, cancel, Layout::Reading, Some(&mut images));
            let result_page = if use_lopdf {
                // lopdf decodes text in content-stream order. Keep geometry only
                // for locating figures, never reuse byte offsets in different text.
                self.lopdf_text(number).and_then(|body| {
                    if body.is_empty() && !layout.as_ref().is_ok_and(|v| v.0.is_empty()) {
                        return Err(());
                    }
                    let len = layout.as_ref().map_or(0, |v| v.0.len());
                    for (at, _) in &mut images {
                        *at = at.saturating_mul(body.len()).checked_div(len).unwrap_or(0);
                        *at = body.floor_char_boundary((*at).min(body.len()));
                    }
                    Ok((body, false))
                })
            } else {
                layout
            };
            match result_page {
                Ok((body, _)) if body.is_empty() && images.is_empty() => result.empty.push(number),
                Ok((body, _))
                    if rules.sentences
                        && chapters::printed_contents(
                            &body,
                            result.contents.last() == Some(&(number - 1)),
                            toc_pages.contains(&number),
                        ) =>
                {
                    chapter.finish(&mut result.sections)?;
                    result.contents.push(number);
                }
                Ok((mut body, columns)) => {
                    if body.is_empty() {
                        body = format!("〔第 {number} 页 · 整页插图〕");
                        images = vec![(0, [0., 0., 1., 1.])];
                    }
                    if !images.is_empty() && rules.sentences {
                        // A heading with only an illustration still owns a section.
                        let offsets: Vec<_> = chapters::titles(&outline, number, &body)
                            .anchors
                            .iter()
                            .map(|t| t.0)
                            .chain(std::iter::once(body.len()))
                            .collect();
                        for pair in offsets.windows(2).rev() {
                            let (start, end) = (pair[0], pair[1]);
                            if body[start..end].trim_end().lines().count() == 1
                                && images.iter().any(|(at, _)| *at > start && *at <= end)
                            {
                                let note = "\n〔插图〕\n";
                                body.insert_str(end, note);
                                for (at, _) in &mut images {
                                    if *at > end {
                                        *at += note.len();
                                    }
                                }
                            }
                        }
                    }
                    if positions.len() + images.len() > 20000 {
                        return Err(LARGE);
                    }
                    for (at, rect) in images {
                        positions.push((combined.len() + at, number, rect));
                    }
                    combined.push_str(&body);
                    combined.push('\n');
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
        if !positions.is_empty() {
            let mut cursor = 0;
            let mut spans = Vec::new();
            for (i, part) in result.sections.iter().enumerate() {
                if let Some(start) = combined[cursor..].find(&part.body) {
                    let offset = cursor + start;
                    cursor = offset + part.body.len();
                    spans.push((offset, cursor, i));
                }
            }
            // Suppress a small, repeated header/footer at exactly the same
            // location. Page-sized scans and ordinary inline figures survive.
            let decoration = |rect: [f32; 4]| {
                let [x, y, w, h] = rect;
                (w < 0.3 && h < 0.1 && (y + h < 0.12 || y > 0.88))
                    .then_some([x, y, w, h].map(|v| (v * 1000.).round() as i32))
            };
            let mut repeated = std::collections::HashMap::new();
            for &(_, page, rect) in &positions {
                if let Some(k) = decoration(rect) {
                    repeated
                        .entry(k)
                        .or_insert_with(std::collections::HashSet::new)
                        .insert(page);
                }
            }
            for (pos, page, rect) in positions {
                if decoration(rect)
                    .is_some_and(|k| repeated[&k].len() >= 3 && repeated[&k].len() * 2 >= total)
                {
                    continue;
                }
                let n = spans.partition_point(|s| s.0 < pos);
                let Some(&(start, end, section)) = spans
                    .get(n.saturating_sub(1))
                    .filter(|s| {
                        (pos <= s.1 || combined[s.1..pos].trim().is_empty())
                            && feedlearn_core::pdf::page_span(&result.sections[s.2].trail)
                                .is_some_and(|(a, b)| page >= a && page <= b)
                    })
                    .or_else(|| spans.get(n).filter(|s| s.0 == pos))
                else {
                    continue;
                };
                let anchor = pos.clamp(start, end) - start;
                result.regions.push(Region {
                    section,
                    anchor,
                    page,
                    rect,
                });
            }
        }
        if result.sections.is_empty() {
            if !result.contents.is_empty() {
                return Err("所选页面仅含目录或无可读正文，请调整页码或使用固定字数切分");
            }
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
