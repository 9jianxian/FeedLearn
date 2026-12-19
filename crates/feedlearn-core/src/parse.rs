use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use serde::Serialize;

use crate::{Error, Result};

#[derive(Debug, Serialize, PartialEq)]
pub struct Section {
    pub title: String,
    pub trail: String,
    pub body: String,
}

pub fn parse(name: &str, text: &str) -> Result<Vec<Section>> {
    if name.trim().is_empty() || name.chars().count() > 240 || name.contains(['/', '\\', '\0']) {
        return Err(Error::Name);
    }
    if text.len() > 5 * 1024 * 1024 || text.contains('\0') {
        return Err(Error::InvalidFile);
    }
    let (stem, ext) = name.rsplit_once('.').ok_or(Error::Name)?;
    let text = text.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let mut cards = Vec::new();
    match ext.to_ascii_lowercase().as_str() {
        "md" | "markdown" => {
            let mut path: Vec<(u8, String)> = Vec::new();
            let mut start = 0;
            let mut events =
                Parser::new_ext(&text, Options::ENABLE_TABLES | Options::ENABLE_TASKLISTS)
                    .into_offset_iter();
            let mut depth = 0;
            while let Some((event, range)) = events.next() {
                match event {
                    Event::Start(Tag::Heading { level, .. }) if depth == 0 => {
                        add(&mut cards, stem, &path, &text[start..range.start])?;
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
            add(&mut cards, stem, &path, &text[start..])?;
        }
        "txt" => {
            let mut paragraph = Vec::new();
            for line in text.lines().chain(std::iter::once("")) {
                if !line.trim().is_empty() {
                    paragraph.push(line);
                } else if let Some(first) = paragraph.first() {
                    let title = first.trim().chars().take(36).collect::<String>();
                    add(&mut cards, &title, &[], &paragraph.join("\n"))?;
                    paragraph.clear();
                }
            }
        }
        _ => return Err(Error::Name),
    }
    if cards.is_empty() {
        return Err(Error::Empty);
    }
    Ok(cards)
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
