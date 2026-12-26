use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use serde::Serialize;

use crate::{Error, Result};

#[derive(Debug, Serialize, PartialEq)]
pub struct Section {
    pub title: String,
    pub trail: String,
    pub body: String,
}

pub const MAX_TEXT_BYTES: usize = 5 * 1024 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DocumentFormat {
    Markdown,
    PlainText,
}

impl DocumentFormat {
    pub fn from_extension(ext: &str) -> Option<Self> {
        if ext.eq_ignore_ascii_case("txt") {
            Some(Self::PlainText)
        } else if ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("markdown") {
            Some(Self::Markdown)
        } else {
            None
        }
    }
}

#[derive(Debug, PartialEq)]
pub struct ParsedDocument {
    pub format: DocumentFormat,
    pub sections: Vec<Section>,
}

/// Text formats share validation and normalization. Binary extractors can
/// produce the same section model without decoding the source file as UTF-8.
pub fn parse_document(name: &str, text: &str) -> Result<ParsedDocument> {
    document_at(name, text, 1)
}

pub(crate) fn with_level(name: &str, text: &str, level: u8) -> Result<Vec<Section>> {
    Ok(document_at(name, text, level)?.sections)
}

fn document_at(name: &str, text: &str, level: u8) -> Result<ParsedDocument> {
    if name.trim().is_empty() || name.chars().count() > 240 || name.contains(['/', '\\', '\0']) {
        return Err(Error::Name);
    }
    if text.len() > MAX_TEXT_BYTES || text.contains('\0') {
        return Err(Error::InvalidFile);
    }
    let (stem, ext) = name.rsplit_once('.').ok_or(Error::Name)?;
    let format = DocumentFormat::from_extension(ext).ok_or(Error::Name)?;
    let text = text.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let mut sections = Vec::new();
    match format {
        DocumentFormat::Markdown => markdown(stem, &text, &mut sections, level)?,
        DocumentFormat::PlainText => plain_text(&text, &mut sections)?,
    }
    if sections.is_empty() {
        return Err(Error::Empty);
    }
    Ok(ParsedDocument { format, sections })
}

/// Compatibility entry point for callers that only need the sections.
pub fn parse(name: &str, text: &str) -> Result<Vec<Section>> {
    Ok(parse_document(name, text)?.sections)
}

// CommonMark consumes a block such as <table> up to a blank line. Insert
// the separator for ATX headings immediately following a closed block.
fn separate_html(text: &str) -> std::borrow::Cow<'_, str> {
    if !text.contains("</") || !text.contains("\n#") {
        return text.into();
    }
    let mut fixed = String::new();
    let mut from = 0;
    for (event, span) in Parser::new(text).into_offset_iter() {
        if !matches!(event, Event::Start(Tag::HtmlBlock)) {
            continue;
        }
        let raw = &text[span.clone()];
        let tag = raw
            .trim_start()
            .trim_start_matches('<')
            .split([' ', '\t', '>', '\n'])
            .next()
            .unwrap_or("")
            .to_ascii_lowercase();
        if !matches!(
            tag.as_str(),
            "table"
                | "p"
                | "div"
                | "blockquote"
                | "ul"
                | "ol"
                | "details"
                | "section"
                | "figure"
                | "pre"
                | "h1"
                | "h2"
                | "h3"
                | "h4"
                | "h5"
                | "h6"
        ) {
            continue;
        }
        let end_tag = format!("</{tag}>");
        for (n, _) in raw.match_indices("\n#") {
            let rest = &raw[n + 1..];
            let hashes = rest.bytes().take_while(|b| *b == b'#').take(7).count();
            if hashes > 6 || !rest[hashes..].starts_with([' ', '\t']) {
                continue;
            }
            let line = raw[..n].trim_end_matches([' ', '\t']);
            if line
                .get(line.len().saturating_sub(end_tag.len())..)
                .is_some_and(|tail| tail.eq_ignore_ascii_case(&end_tag))
            {
                let at = span.start + n + 1;
                fixed.push_str(&text[from..at]);
                fixed.push('\n');
                from = at;
            }
        }
    }
    if from == 0 {
        return text.into();
    }
    fixed.push_str(&text[from..]);
    fixed.into()
}

fn markdown(stem: &str, text: &str, cards: &mut Vec<Section>, mut minimum: u8) -> Result<()> {
    let separated = separate_html(text);
    let text = separated.as_ref();
    let mut path: Vec<(u8, String)> = Vec::new();
    let mut levels = Vec::new();
    let mut h1 = 0;
    let mut start = 0;
    let mut events = Parser::new_ext(text, Options::ENABLE_TABLES | Options::ENABLE_TASKLISTS)
        .into_offset_iter();
    let folds = crate::folds::outer(text);
    let mut fold = 0;
    let mut depth = 0;
    while let Some((event, range)) = events.next() {
        while fold < folds.len() && folds[fold].span.end <= range.start {
            fold += 1;
        }
        let folded = folds
            .get(fold)
            .is_some_and(|f| f.span.contains(&range.start));
        match event {
            Event::Start(Tag::Heading { level, .. }) if depth == 0 && !folded => {
                if level as u8 == 1 {
                    h1 += 1;
                }
                add(cards, stem, &path, &text[start..range.start])?;
                if levels.len() < cards.len() {
                    levels.push(path.last().map_or(0, |p| p.0));
                }
                let mut heading = String::new();
                start = range.end;
                for (part, span) in events.by_ref() {
                    match part {
                        Event::End(TagEnd::Heading(_)) => {
                            start = span.end;
                            break;
                        }
                        Event::Text(s) | Event::Code(s) => heading.push_str(&s),
                        _ => {}
                    }
                }
                path.retain(|(old, _)| *old < level as u8);
                let heading = heading.trim();
                path.push((
                    level as u8,
                    if heading.is_empty() { stem } else { heading }.to_owned(),
                ));
            }
            Event::Start(_) => depth += 1,
            Event::End(_) => depth -= 1,
            _ => {}
        }
    }
    add(cards, stem, &path, &text[start..])?;
    if levels.len() < cards.len() {
        levels.push(path.last().map_or(0, |p| p.0));
    }
    let auto = minimum == 0;
    if auto {
        minimum = if h1 == 1 { 2 } else { 1 };
    }
    // Carry introductory prose to a descendant only. A branch without
    // children keeps its own card so no text leaks into a sibling chapter.
    if minimum > 1 || auto {
        let mut index = cards.len();
        while index > 1 {
            index -= 1;
            let level = levels[index - 1];
            // A short instruction ending in a colon belongs with its first
            // worked example. Manual heading levels always take precedence.
            let lead = cards[index - 1].body.trim();
            let next = cards[index].body.trim_start();
            let example = auto
                && lead.chars().take(101).count() <= 100
                && lead.lines().count() <= 2
                && (lead.ends_with([':', '：'])
                    || (lead.chars().count() <= 80
                        && !lead.starts_with(['!', '<', '|', '`', '~'])
                        && (next.starts_with("```")
                            || next.starts_with("~~~")
                            || next.starts_with('|')
                            || next.starts_with("![")
                            || next.starts_with("    "))));
            if level == 0 || (level >= minimum && !example) || levels[index] <= level {
                continue;
            }
            let parent = &cards[index - 1];
            let branch = if parent.trail.is_empty() {
                parent.title.clone()
            } else {
                format!("{} / {}", parent.trail, parent.title)
            };
            if cards[index].trail == branch
                || cards[index].trail.starts_with(&format!("{branch} / "))
            {
                let mut intro = cards.remove(index - 1).body;
                levels.remove(index - 1);
                intro.push_str("\n\n");
                intro.push_str(&cards[index - 1].body);
                cards[index - 1].body = intro;
            }
        }
    }
    if auto {
        split_long(cards)?;
    }
    // Preserve document-wide reference definitions when headings separate them.
    if text.contains("![") && text.contains("]:") {
        let parser = Parser::new(text);
        let defs = parser.reference_definitions();
        let mut remaining = MAX_TEXT_BYTES;
        for card in cards.iter_mut().filter(|s| s.body.contains("![")) {
            let mut extra = String::new();
            let mut used = std::collections::HashSet::new();
            let mut resolve = |link: pulldown_cmark::BrokenLink<'_>| {
                if let Some(def) = defs.get(&link.reference)
                    && card
                        .body
                        .get(link.span.start..)
                        .is_some_and(|s| s.starts_with("![") || s.starts_with("[!["))
                    && used.insert(link.reference.to_string())
                {
                    let d = &text[def.span.clone()];
                    if d.len() + 2 <= remaining {
                        remaining -= d.len() + 2;
                        extra.push_str("\n\n");
                        extra.push_str(d);
                    }
                }
                None
            };
            Parser::new_with_broken_link_callback(&card.body, Options::empty(), Some(&mut resolve))
                .for_each(drop);
            card.body.push_str(&extra);
        }
    }
    Ok(())
}

// Only cut between complete blocks, never inside tables, fenced examples or lists.
fn split_long(cards: &mut Vec<Section>) -> Result<()> {
    let mut result = Vec::new();
    for card in cards.drain(..) {
        let text = &card.body;
        if text.len() < 3200
            || text.chars().take(3201).count() <= 3200
            || text.contains("<details")
            || text.contains("]:")
        {
            result.push(card);
            continue;
        }
        let mut cuts = vec![0];
        let mut depth = 0usize;
        let mut previous = 0;
        let mut count = 0;
        for (event, span) in Parser::new_ext(text, Options::ENABLE_TABLES).into_offset_iter() {
            match event {
                Event::Start(tag) => {
                    if depth == 0 {
                        let at = span.start;
                        count += text[previous..at].chars().count();
                        previous = at;
                        if count >= 2000
                            && text[at..].chars().take(500).count() == 500
                            && matches!(tag, Tag::Paragraph | Tag::List(_))
                            && !text[..at].trim_end().ends_with([':', '：', '`', '~'])
                        {
                            cuts.push(at);
                            count = 0;
                        }
                    }
                    depth += 1;
                }
                Event::End(_) => depth -= 1,
                _ => {}
            }
        }
        cuts.push(text.len());
        for (i, pair) in cuts.windows(2).enumerate() {
            let title = if i == 0 {
                card.title.clone()
            } else {
                format!("{} · {}", card.title, i + 1)
            };
            if title.len() > 2048 || result.len() >= 5000 {
                return Err(Error::TooComplex);
            }
            result.push(Section {
                title,
                trail: card.trail.clone(),
                body: text[pair[0]..pair[1]].trim_end_matches('\n').to_owned(),
            });
        }
    }
    if result.len() > 5000 {
        return Err(Error::TooComplex);
    }
    *cards = result;
    Ok(())
}
#[test]
fn automatic_blocks_preserve_examples_and_manual_boundaries() {
    let body = format!(
        "# Topic\n{}\n说明：\n\n~~~sh\necho 123\n~~~\n\n结果 123\n\n{}",
        "paragraph length\n\n".repeat(150),
        "最后一段\n\n".repeat(350)
    );
    let rows = with_level("test.md", &body, 0).unwrap();
    assert!(rows.len() > 1);
    assert!(rows.iter().any(|s| {
        s.body
            .contains("说明：\n\n~~~sh\necho 123\n~~~\n\n结果 123")
    }));
    assert_eq!(with_level("test.md", &body, 1).unwrap().len(), 1);
}

fn plain_text(text: &str, cards: &mut Vec<Section>) -> Result<()> {
    let mut paragraph = Vec::new();
    for line in text.lines().chain(std::iter::once("")) {
        if !line.trim().is_empty() {
            paragraph.push(line);
        } else if let Some(first) = paragraph.first() {
            let title = first.trim().chars().take(36).collect::<String>();
            add(cards, &title, &[], &paragraph.join("\n"))?;
            paragraph.clear();
        }
    }
    Ok(())
}

fn add(cards: &mut Vec<Section>, fallback: &str, path: &[(u8, String)], body: &str) -> Result<()> {
    // Only trim blank lines. Indentation and trailing spaces carry Markdown syntax.
    let Some(start) = body.find(|c: char| !c.is_whitespace()) else {
        return Ok(());
    };
    let start = body[..start].rfind('\n').map_or(0, |i| i + 1);
    let end = body.trim_end().len();
    let end = body[end..].find('\n').map_or(body.len(), |i| end + i);
    let body = &body[start..end];
    let (title, parents) = match path.split_last() {
        Some(((_, title), parents)) => (title.as_str(), parents),
        None => (fallback, &[][..]),
    };
    if cards.len() >= 5000 || title.len() > 2048 || parents.iter().any(|(_, t)| t.len() > 2048) {
        return Err(Error::TooComplex);
    }
    cards.push(Section {
        title: title.to_owned(),
        trail: parents
            .iter()
            .map(|(_, t)| t.as_str())
            .collect::<Vec<_>>()
            .join(" / "),
        body: body.to_owned(),
    });
    Ok(())
}

#[cfg(test)]
mod reading_tests {
    use super::*;
    #[test]
    fn automatic_split_carries_instruction_into_its_example_only() {
        let text = "# 手册\n## 配置\n先检查当前用户权限：\n### 终端\n```sh\nwhoami\n```\n## 排错\n单独一节";
        let cards = with_level("note.md", text, 0).unwrap();
        assert_eq!(cards.len(), 2);
        assert_eq!(cards[0].trail, "手册 / 配置");
        assert!(cards[0].body.starts_with("先检查当前用户权限：\n\n```"));
        assert_eq!(cards[1].body, "单独一节");
        assert_eq!(with_level("note.md", text, 2).unwrap().len(), 3);
        let other = "# 甲\n## 说明\n短句。\n### 乙\n详细说明\n## 丙\n另一个标题：\n## 丁\n内容";
        assert_eq!(with_level("n.md", other, 0).unwrap().len(), 4);
    }
}
