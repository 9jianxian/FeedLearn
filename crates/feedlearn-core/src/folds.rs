//! Recognize only paired disclosure elements. Markdown code, escaped tags and
//! arbitrary HTML attributes cannot turn into interactive content.
use pulldown_cmark::{Event, Parser};
use std::ops::Range;

pub struct Fold<'a> {
    pub span: Range<usize>,
    pub open: bool,
    pub title: &'a str,
    pub body: &'a str,
}

pub fn outer(text: &str) -> Vec<Fold<'_>> {
    if !text.contains('<') || !text.contains('>') {
        return vec![];
    }
    let mut depth = 0;
    let mut folds = Vec::new();
    let mut first = 0;
    let mut start = 0;
    let mut open = false;
    for (event, range) in Parser::new(text).into_offset_iter() {
        if !matches!(event, Event::Html(_) | Event::InlineHtml(_)) {
            continue;
        }
        let mut chunk = &text[range.clone()];
        let mut at = range.start;
        while let Some(i) = chunk.find('<') {
            at += i;
            chunk = &chunk[i..];
            let Some(j) = chunk.find('>') else {
                break;
            };
            let tag = &chunk[..=j];
            if tag.eq_ignore_ascii_case("<details>")
                || tag.eq_ignore_ascii_case("<details open>")
                || tag.eq_ignore_ascii_case("<details open=\"\">")
            {
                if depth == 0 {
                    first = at;
                    start = at + tag.len();
                    open = tag.len() > 9;
                }
                depth += 1;
            } else if depth > 0 && tag.eq_ignore_ascii_case("</details>") {
                depth -= 1;
                if depth == 0 {
                    let mut body = text[start..at].trim_matches(['\n', '\r']);
                    let mut title = "";
                    if let Some(rest) = body.trim_start().strip_prefix("<summary>")
                        && let Some((label, content)) = rest.split_once("</summary>")
                    {
                        title = label.trim();
                        body = content.trim_matches(['\n', '\r']);
                    }
                    folds.push(Fold {
                        span: first..at + tag.len(),
                        open,
                        title,
                        body,
                    });
                }
            }
            at += tag.len();
            chunk = &chunk[tag.len()..];
        }
    }
    folds
}
