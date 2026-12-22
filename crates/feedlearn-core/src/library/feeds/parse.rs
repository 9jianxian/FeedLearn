use crate::{Error, Result};
use chrono::DateTime;
use html5ever::tokenizer::{BufferQueue, StartTag, Token, TokenSink, TokenSinkResult, Tokenizer};
use roxmltree::{Document, Node, ParsingOptions};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use url::Url;

pub const MAX_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct ParseRules {
    pub title: String,
    pub summary: String,
    pub content: String,
    pub length: u32,
}

impl ParseRules {
    pub(crate) fn validate(&self) -> Result<()> {
        fn valid(name: &str) -> bool {
            name.is_empty()
                || (name.len() <= 128
                    && name.split(':').count() <= 2
                    && name.split(':').all(|part| {
                        let mut chars = part.chars();
                        chars.next().is_some_and(|c| c == '_' || c.is_alphabetic())
                            && chars.all(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | '.'))
                    }))
        }
        if !(1..=800).contains(&self.length)
            || ![&self.title, &self.summary, &self.content]
                .iter()
                .all(|s| valid(s))
        {
            return Err(Error::FeedRules);
        }
        Ok(())
    }
}

impl Default for ParseRules {
    fn default() -> Self {
        Self {
            title: String::new(),
            summary: String::new(),
            content: String::new(),
            length: 320,
        }
    }
}

#[derive(Debug)]
pub struct Feed {
    pub title: String,
    pub items: Vec<Item>,
}

#[derive(Debug)]
pub struct Item {
    pub figures: Vec<crate::media::Figure>,
    pub identity: String,
    pub title: String,
    pub summary: String,
    pub content: Option<String>,
    pub link: Option<String>,
    pub published: Option<i64>,
}

pub fn feed_url(s: &str) -> Result<Url> {
    let mut parsed = web_url(s.trim()).ok_or(Error::FeedUrl)?;
    if parsed.scheme() != "https" {
        return Err(Error::FeedUrl);
    }
    parsed.set_fragment(None);
    Ok(parsed)
}

pub(crate) fn web_url(s: &str) -> Option<Url> {
    if s.len() > 4096 || s.chars().any(char::is_control) {
        return None;
    }
    let u = Url::parse(s).ok()?;
    (matches!(u.scheme(), "https" | "http")
        && u.has_host()
        && u.username().is_empty()
        && u.password().is_none())
    .then_some(u)
}

pub(crate) fn valid_link(link: String) -> Option<String> {
    web_url(&link).map(Into::into)
}

// Only text is ever rendered. Keep paragraph and code boundaries in article detail.
#[derive(Default)]
struct TextOnly {
    pictures: Vec<(usize, String, String)>,
    text: String,
    blocked: Option<String>,
    pre: bool,
    space: bool,
    breaks: usize,
}

impl TextOnly {
    fn push(&mut self, s: &str) {
        for c in s.chars() {
            if !self.pre && c.is_whitespace() {
                self.space = true;
                continue;
            }
            if !self.text.is_empty() {
                if self.breaks > 0 {
                    self.text
                        .push_str(if self.breaks == 2 { "\n\n" } else { "\n" });
                } else if self.space {
                    self.text.push(' ');
                }
            }
            self.breaks = 0;
            self.space = false;
            self.text.push(c);
        }
    }
}

impl TokenSink for TextOnly {
    type Handle = ();
    fn process_token(&mut self, token: Token, _: u64) -> TokenSinkResult<()> {
        match token {
            Token::CharacterTokens(s) if self.blocked.is_none() => self.push(&s),
            Token::TagToken(t) => {
                let tag = t.name.rsplit(':').next().unwrap_or_default();
                if let Some(hidden) = &self.blocked {
                    if t.kind != StartTag && hidden == tag {
                        self.blocked = None;
                    }
                } else if matches!(
                    tag,
                    "script" | "style" | "iframe" | "noscript" | "template" | "svg" | "object"
                ) {
                    if t.kind == StartTag && !t.self_closing {
                        self.blocked = Some(tag.to_owned());
                    }
                } else {
                    match tag {
                        "img" if !self.pre && t.kind == StartTag && self.pictures.len() < 64 => {
                            let attr = |name: &str| {
                                t.attrs
                                    .iter()
                                    .find(|a| a.name.local.as_ref() == name)
                                    .map(|a| a.value.trim())
                                    .unwrap_or("")
                            };
                            let src = attr("src");
                            let src = if src.is_empty() || src.starts_with("data:") {
                                attr("data-src")
                            } else {
                                src
                            };
                            if !src.is_empty() && src.len() <= 4096 {
                                self.pictures.push((
                                    self.text.len(),
                                    src.to_owned(),
                                    attr("alt").chars().take(256).collect(),
                                ));
                            }
                        }
                        "pre" => {
                            self.pre = t.kind == StartTag;
                            self.breaks = 2;
                        }
                        "p" | "div" | "section" | "article" | "blockquote" | "h1" | "h2" | "h3"
                        | "h4" | "h5" | "h6" => self.breaks = 2,
                        "br" | "li" | "tr" | "hr" => self.breaks = self.breaks.max(1),
                        "th" | "td" => self.space = true,
                        _ => {}
                    }
                }
            }
            _ => {}
        }
        TokenSinkResult::Continue
    }
}

fn html_text(s: &str) -> String {
    html_parts(s).text
}
fn html_parts(s: &str) -> TextOnly {
    let mut input = BufferQueue::default();
    input.push_back(s.into());
    let mut tokenizer = Tokenizer::new(TextOnly::default(), Default::default());
    let _ = tokenizer.feed(&mut input);
    tokenizer.end();
    tokenizer.sink
}

fn plain(s: &str, max: usize) -> String {
    html_text(s)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max)
        .collect()
}

const CONTENT_NS: &str = "http://purl.org/rss/1.0/modules/content/";

fn attachment<'a>(node: Node<'a, '_>, entry: Node<'a, '_>, atom: bool) -> Option<&'a str> {
    let tag = node.tag_name();
    let image = node
        .attribute("type")
        .is_some_and(|s| s.to_ascii_lowercase().starts_with("image/"));
    if tag
        .namespace()
        .is_some_and(|s| s.trim_end_matches('/') == "http://search.yahoo.com/mrss")
    {
        if tag.name() == "thumbnail"
            || (tag.name() == "content" && (image || node.attribute("medium") == Some("image")))
        {
            return node.attribute("url");
        }
    } else if image && tag.namespace() == entry.tag_name().namespace() {
        if atom && tag.name() == "link" && node.attribute("rel") == Some("enclosure") {
            return node.attribute("href");
        }
        if !atom && tag.name() == "enclosure" {
            return node.attribute("url");
        }
    }
    None
}

fn field<'a, 'b>(entry: Node<'a, 'b>, name: &str) -> Option<Node<'a, 'b>> {
    if name.is_empty() {
        return None;
    }
    if let Some((prefix, local)) = name.split_once(':') {
        return entry.children().find(|n| {
            n.is_element()
                && n.tag_name().name() == local
                && n.tag_name().namespace().is_some_and(|uri| {
                    n.lookup_namespace_uri(Some(prefix)) == Some(uri)
                        || (prefix == "content" && uri == CONTENT_NS)
                })
        });
    }
    child(entry, name).or_else(|| {
        entry
            .children()
            .find(|n| n.is_element() && n.tag_name().name() == name)
    })
}

fn body_text(node: Node<'_, '_>, atom: bool) -> Option<String> {
    if node.attribute("src").is_some() {
        return None;
    }
    let kind = node
        .attribute("type")
        .unwrap_or("")
        .split(';')
        .next()?
        .trim()
        .to_ascii_lowercase();
    let text = if node.children().any(|n| n.is_element()) {
        // Inline XHTML already contains markup, unlike escaped HTML or CDATA.
        html_text(&node.document().input_text()[node.range()])
    } else {
        let raw = node
            .children()
            .filter(|n| n.is_text())
            .filter_map(|n| n.text())
            .collect::<String>();
        match kind.as_str() {
            "text" | "text/plain" => raw,
            "html" | "text/html" | "xhtml" | "application/xhtml+xml" => html_text(&raw),
            "" if atom && !raw.trim_start().starts_with('<') => raw,
            "" => html_text(&raw),
            _ => return None,
        }
    };
    let text = text.trim();
    (!text.is_empty()).then(|| text.to_owned())
}

fn excerpt(text: &str, limit: usize) -> String {
    let compact = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut chars = compact.chars();
    let mut short = chars.by_ref().take(limit).collect::<String>();
    if chars.next().is_some() {
        if let Some((at, end)) = short
            .char_indices()
            .rev()
            .find(|(_, c)| matches!(c, '。' | '！' | '？' | '.' | '!' | '?' | ' '))
            && at > short.len() * 3 / 4
        {
            short.truncate(at + end.len_utf8());
        }
        short.truncate(short.trim_end().len());
        if short.chars().count() == limit {
            short.pop();
        }
        if limit == 1 {
            return compact.chars().take(1).collect();
        }
        short.push('…');
    }
    short
}

fn child<'a, 'b>(node: Node<'a, 'b>, name: &str) -> Option<Node<'a, 'b>> {
    node.children().find(|n| {
        n.is_element()
            && n.tag_name().name() == name
            && n.tag_name().namespace() == node.tag_name().namespace()
    })
}

fn value(node: Node<'_, '_>, name: &str) -> String {
    let Some(n) = child(node, name) else {
        return String::new();
    };
    n.descendants()
        .filter(|d| {
            d.is_text()
                && !d
                    .ancestors()
                    .any(|a| matches!(a.tag_name().name(), "script" | "style" | "iframe"))
        })
        .filter_map(|d| d.text())
        .collect::<Vec<_>>()
        .join(" ")
        .trim()
        .to_owned()
}

pub fn parse_feed(bytes: &[u8], base: &str) -> Result<Feed> {
    parse_with_rules(bytes, base, &ParseRules::default())
}

pub fn parse_with_rules(bytes: &[u8], base: &str, rules: &ParseRules) -> Result<Feed> {
    rules.validate()?;
    if bytes.len() > MAX_BYTES {
        return Err(Error::InvalidFeed);
    }
    let base = feed_url(base)?;
    let text = std::str::from_utf8(bytes).map_err(|_| Error::InvalidFeed)?;
    let doc = Document::parse_with_options(
        text,
        ParsingOptions {
            allow_dtd: false,
            nodes_limit: 60000,
            ..Default::default()
        },
    )
    .map_err(|_| Error::InvalidFeed)?;
    let root = doc.root_element();
    let (channel, atom) = match root.tag_name().name() {
        "rss" => (child(root, "channel").ok_or(Error::InvalidFeed)?, false),
        "feed" => (root, true),
        _ => return Err(Error::InvalidFeed),
    };
    let title = plain(&value(channel, "title"), 100);
    if title.is_empty() {
        return Err(Error::InvalidFeed);
    }
    let mut seen = HashSet::new();
    let mut items = vec![];
    let mut has_entries = false;
    for n in channel.children().filter(|n| {
        n.is_element()
            && n.tag_name().name() == if atom { "entry" } else { "item" }
            && n.tag_name().namespace() == channel.tag_name().namespace()
    }) {
        has_entries = true;
        let raw_link = if atom {
            n.children()
                .find(|d| {
                    d.is_element()
                        && d.tag_name().name() == "link"
                        && d.attribute("rel").unwrap_or("alternate") == "alternate"
                })
                .and_then(|l| l.attribute("href"))
                .unwrap_or("")
                .trim()
                .to_owned()
        } else {
            value(n, "link")
        };
        let link = if raw_link.is_empty() {
            None
        } else {
            base.join(&raw_link).ok().and_then(|u| valid_link(u.into()))
        };
        let guid = value(n, if atom { "id" } else { "guid" });
        let identity = if guid.is_empty() {
            let Some(url) = link.clone() else { continue };
            url
        } else {
            guid
        };
        if identity.len() > 4096 || !seen.insert(identity.clone()) {
            continue;
        }
        let extract = |node| body_text(node, atom);
        let custom = |key: &str| field(n, key).and_then(extract);
        let content = custom(&rules.content)
            .or_else(|| child(n, "content").and_then(extract))
            .or_else(|| {
                n.children()
                    .find(|k| k.has_tag_name((CONTENT_NS, "encoded")))
                    .and_then(extract)
            });
        let mut title = custom(&rules.title)
            .or_else(|| child(n, "title").and_then(extract))
            .map(|v| {
                v.split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
                    .chars()
                    .take(300)
                    .collect::<String>()
            })
            .unwrap_or_default();
        let mut summary = custom(&rules.summary)
            .or_else(|| child(n, if atom { "summary" } else { "description" }).and_then(extract))
            .or_else(|| child(n, if atom { "description" } else { "summary" }).and_then(extract))
            .map(|v| {
                v.split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
                    .chars()
                    .take(1500)
                    .collect::<String>()
            })
            .or_else(|| {
                content
                    .as_deref()
                    .map(|body| excerpt(body, rules.length as usize))
            })
            .unwrap_or_default();
        if title.is_empty() {
            title = summary.chars().take(64).collect();
        }
        if title.is_empty() {
            title = "无标题条目".into();
        }
        if summary.is_empty() {
            summary = "订阅源未提供摘要。".into();
        }
        let mut date = value(n, if atom { "published" } else { "pubDate" });
        if date.is_empty() && atom {
            date = value(n, "updated");
        }
        let published = DateTime::parse_from_rfc2822(&date)
            .or_else(|_| DateTime::parse_from_rfc3339(&date))
            .ok()
            .map(|d| d.timestamp());
        // Inspect only the chosen text fields, never scripts or external content.
        let mut figures = vec![];
        let origin = link
            .as_deref()
            .and_then(web_url)
            .unwrap_or_else(|| base.clone());
        let detail = content.as_ref().unwrap_or(&summary);
        let mut seen_images = HashSet::new();
        for node in [
            field(n, &rules.content),
            child(n, "content"),
            n.children()
                .find(|k| k.has_tag_name((CONTENT_NS, "encoded"))),
            field(n, &rules.summary),
            child(n, "description"),
            child(n, "summary"),
        ]
        .into_iter()
        .flatten()
        {
            if node.attribute("src").is_some()
                || matches!(node.attribute("type"), Some("text" | "text/plain"))
            {
                continue;
            }
            let raw = if node.children().any(|v| v.is_element()) {
                node.document().input_text()[node.range()].to_string()
            } else {
                node.children()
                    .filter(|v| v.is_text())
                    .filter_map(|v| v.text())
                    .collect::<String>()
            };
            if atom && node.attribute("type").is_none() && !raw.trim_start().starts_with('<') {
                continue;
            }
            let parts = html_parts(&raw);
            let is_detail = parts.text.trim() == detail;
            if !is_detail
                && !parts.text.trim().is_empty()
                && parts
                    .text
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
                    .chars()
                    .take(1500)
                    .collect::<String>()
                    != summary
            {
                continue;
            }
            for (at, src, alt) in parts.pictures {
                let Some(url) = origin
                    .join(&src)
                    .ok()
                    .and_then(|u| feed_url(u.as_str()).ok())
                else {
                    continue;
                };
                if figures.len() >= 64 || !seen_images.insert(url.clone()) {
                    continue;
                }
                let anchor = if is_detail {
                    at.saturating_sub(parts.text.len() - parts.text.trim_start().len())
                        .min(detail.len())
                } else {
                    0
                };
                figures.push(crate::media::Figure {
                    src: url.into(),
                    alt,
                    anchor,
                });
            }
        }
        // Prefer the inline anchor if the same image also occurs as a cover.
        for el in n.children().filter(Node::is_element) {
            let group = el.has_tag_name(("http://search.yahoo.com/mrss/", "group"));
            for image in
                std::iter::once(el).chain(el.children().filter(|v| group && v.is_element()))
            {
                if figures.len() >= 64 {
                    break;
                }
                if let Some(src) = attachment(image, n, atom)
                    && let Ok(url) = origin.join(src)
                    && let Ok(url) = feed_url(url.as_str())
                    && seen_images.insert(url.clone())
                {
                    figures.push(crate::media::Figure {
                        src: url.into(),
                        alt: String::new(),
                        anchor: 0,
                    });
                }
            }
        }
        figures.sort_by_key(|f| f.anchor);
        items.push(Item {
            figures,
            identity,
            title,
            summary,
            content,
            link,
            published,
        });
        if items.len() == 200 {
            break;
        }
    }
    if has_entries && items.is_empty() {
        return Err(Error::InvalidFeed);
    }
    Ok(Feed { title, items })
}
