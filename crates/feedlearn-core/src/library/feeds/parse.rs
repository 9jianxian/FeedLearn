use crate::{Error, Result};
use chrono::DateTime;
use html5ever::tokenizer::{BufferQueue, StartTag, Token, TokenSink, TokenSinkResult, Tokenizer};
use roxmltree::{Document, Node, ParsingOptions};
use std::collections::HashSet;
use url::Url;

pub const MAX_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug)]
pub struct Feed {
    pub title: String,
    pub items: Vec<Item>,
}

#[derive(Debug)]
pub struct Item {
    pub identity: String,
    pub title: String,
    pub summary: String,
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

fn web_url(s: &str) -> Option<Url> {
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

pub(super) fn valid_link(link: String) -> Option<String> {
    web_url(&link).map(Into::into)
}

// Extract text only. No DOM, embedded resources, or executable Markdown.
#[derive(Default)]
struct TextOnly {
    text: String,
    blocked: Option<String>,
}
impl TokenSink for TextOnly {
    type Handle = ();
    fn process_token(&mut self, token: Token, _: u64) -> TokenSinkResult<()> {
        match token {
            Token::CharacterTokens(s) if self.blocked.is_none() => self.text.push_str(&s),
            Token::TagToken(t) => {
                let tag = t.name.as_ref();
                if t.kind == StartTag
                    && matches!(
                        tag,
                        "script" | "style" | "iframe" | "noscript" | "template" | "svg"
                    )
                    && self.blocked.is_none()
                {
                    self.blocked = Some(tag.to_owned());
                } else if t.kind != StartTag && self.blocked.as_deref() == Some(tag) {
                    self.blocked = None;
                }
                if matches!(
                    tag,
                    "p" | "br" | "li" | "div" | "section" | "h1" | "h2" | "h3"
                ) {
                    self.text.push(' ');
                }
            }
            _ => {}
        }
        TokenSinkResult::Continue
    }
}

fn plain(s: &str, max: usize) -> String {
    let mut input = BufferQueue::default();
    input.push_back(s.into());
    let mut tokenizer = Tokenizer::new(TextOnly::default(), Default::default());
    let _ = tokenizer.feed(&mut input);
    tokenizer.end();
    tokenizer
        .sink
        .text
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max)
        .collect()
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
        let mut title = plain(&value(n, "title"), 300);
        let mut summary = plain(
            &value(n, if atom { "summary" } else { "description" }),
            1500,
        );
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
        items.push(Item {
            identity,
            title,
            summary,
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
