//! Document-scoped data. Only scalar, explicitly authored fields are displayed.
use pulldown_cmark::{Event, Options, Parser, Tag};
use serde::Serialize;
use std::{borrow::Cow, collections::BTreeMap};

#[derive(Default, Serialize, serde::Deserialize)]
#[serde(default, deny_unknown_fields)]
pub(crate) struct Metadata {
    fields: BTreeMap<String, String>,
    footnotes: BTreeMap<String, String>,
    pub(crate) refs: String,
}

fn field(key: &str) -> Option<&'static str> {
    Some(match key.trim().to_ascii_lowercase().as_str() {
        "title" | "标题" => "标题",
        "author" | "作者" => "作者",
        "version" | "software_version" | "software-version" | "版本" | "软件版本" => {
            "软件版本"
        }
        "system" | "os" | "platform" | "系统" | "适用系统" | "平台" => "适用系统",
        "environment" | "env" | "环境" | "实验环境" | "运行环境" => "实验环境",
        "date" | "created" | "created_at" | "日期" | "创建日期" => "日期",
        "updated" | "modified" | "lastmod" | "更新日期" | "修改日期" => "作者更新日期",
        "tags" | "标签" => "标签",
        _ => return None,
    })
}
fn header<'a>(text: &'a str, meta: &mut Metadata) -> &'a str {
    let mut rest = text;
    if let Some(head) = text.strip_prefix("---\n") {
        let mut fields = BTreeMap::new();
        let mut has_key = false;
        let mut end = 4;
        for raw in head.split_inclusive('\n') {
            end += raw.len();
            if end > 65536 {
                break;
            }
            let row = raw.trim_end();
            if matches!(row, "---" | "...") {
                if has_key {
                    rest = &text[end..];
                    meta.fields = fields;
                }
                break;
            }
            if row.trim().is_empty() || row.trim_start().starts_with('#') {
                continue;
            }
            if has_key && row.starts_with(char::is_whitespace) {
                continue;
            }
            let Some((key, value)) = row.split_once(':') else {
                break;
            };
            // A URL between horizontal rules is prose, not a YAML mapping.
            if (!value.is_empty()
                && !value.starts_with(char::is_whitespace)
                && field(key).is_none())
                || key.is_empty()
                || !key
                    .chars()
                    .all(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | '.'))
            {
                break;
            }
            has_key = true;
            let value = value.trim();
            let value = if value.starts_with(['\'', '"']) {
                let quote = value.chars().next().unwrap();
                let Some(inner) = value[1..].strip_suffix(quote) else {
                    break;
                };
                inner
            } else {
                value.split_once(" #").map_or(value, |p| p.0).trim()
            };
            if let Some(k) = field(key)
                && !value.is_empty()
                && value.len() <= 512
                && !value.starts_with(['!', '&', '*', '|', '>', '{'])
            {
                fields.insert(k.to_owned(), value.to_owned());
            }
        }
    }
    // Only consume a short, contiguous introduction; never remove lines inside a section.
    let mut pos = 0;
    for raw in rest.split_inclusive('\n').take(16) {
        let row = raw.trim_end();
        if row.is_empty() {
            pos += raw.len();
            continue;
        }
        let Some((key, value)) = row.split_once([':', '：']) else {
            break;
        };
        let Some(k) = field(key) else { break };
        let value = value.trim();
        if key.starts_with(char::is_whitespace)
            || value.is_empty()
            || value.len() > 512
            || meta.fields.contains_key(k)
        {
            break;
        }
        meta.fields.insert(k.into(), value.into());
        pos += raw.len();
    }
    &rest[pos..]
}

pub(crate) fn extract(source: &str) -> (Cow<'_, str>, Metadata) {
    let mut meta = Metadata::default();
    let text = header(source, &mut meta);
    if !text.contains("]:") {
        return (Cow::Borrowed(text), meta);
    }
    let parser = Parser::new_ext(text, Options::ENABLE_FOOTNOTES | Options::ENABLE_TABLES);
    let mut spans = Vec::new();
    for (_, def) in parser.reference_definitions().iter() {
        spans.push((def.span.clone(), true));
    }
    for (event, span) in parser.into_offset_iter() {
        if let Event::Start(Tag::FootnoteDefinition(label)) = event {
            let Some((_, body)) = text[span.clone()].split_once("]:") else {
                continue;
            };
            let body = body.trim();
            if !body.is_empty() {
                meta.footnotes
                    .entry(label.to_string().to_lowercase())
                    .or_insert_with(|| body.to_owned());
                spans.push((span, false));
            }
        }
    }
    if spans.is_empty() {
        return (Cow::Borrowed(text), meta);
    }
    spans.sort_unstable_by_key(|s| s.0.start);
    let mut body = String::with_capacity(text.len());
    let mut at = 0;
    for (span, link) in spans {
        if span.start < at {
            continue;
        }
        body.push_str(&text[at..span.start]);
        body.push('\n');
        if link {
            meta.refs.push_str(&text[span.clone()]);
            meta.refs.push('\n');
        }
        at = span.end;
    }
    body.push_str(&text[at..]);
    (Cow::Owned(body), meta)
}
