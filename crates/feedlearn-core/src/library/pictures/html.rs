//! Extract only actual HTML images from Markdown HTML events. The reader
//! renders text separately, with automatic image loading disabled.
use html5ever::tokenizer::{
    BufferQueue, StartTag, Tag, Token, TokenSink, TokenSinkResult, Tokenizer,
};
use std::ops::Range;

use super::{Block, relative};

#[derive(Default)]
struct SingleTag(Option<Tag>);
impl TokenSink for SingleTag {
    type Handle = ();
    fn process_token(&mut self, t: Token, _: u64) -> TokenSinkResult<()> {
        if let Token::TagToken(tag) = t {
            self.0 = Some(tag);
        }
        TokenSinkResult::Continue
    }
}
fn parse(raw: &str) -> Option<Tag> {
    let mut input = BufferQueue::default();
    input.push_back(raw.into());
    let mut parser = Tokenizer::new(SingleTag::default(), Default::default());
    let _ = parser.feed(&mut input);
    parser.end();
    parser.sink.0
}

#[derive(Default)]
pub(super) struct Media {
    blocked: Vec<String>,
    link: Option<String>,
}
impl Media {
    pub fn inert(&self) -> bool {
        !self.blocked.is_empty()
    }

    pub fn scan(
        &mut self,
        body: &str,
        span: Range<usize>,
        limit: usize,
    ) -> Vec<(Range<usize>, Block)> {
        let mut out = vec![];
        let mut cursor = span.start;
        while cursor < span.end && out.len() < limit {
            let Some(at) = body[cursor..span.end].find('<') else {
                break;
            };
            let start = cursor + at;
            let rest = &body[start..span.end];
            if rest.starts_with("<!--") {
                let Some(end) = rest.find("-->") else {
                    break;
                };
                cursor = start + end + 3;
                continue;
            }
            // Locate the original byte span without splitting quoted attributes.
            let mut quote = None;
            let Some(end) = rest.bytes().position(|b| {
                match quote {
                    Some(q) if q == b => quote = None,
                    None if matches!(b, b'\'' | b'"') => quote = Some(b),
                    None if b == b'>' => return true,
                    _ => {}
                }
                false
            }) else {
                break;
            };
            cursor = start + end + 1;
            let Some(tag) = parse(&body[start..cursor]) else {
                continue;
            };
            let name = tag.name.as_ref();
            if tag.kind != StartTag {
                if self.blocked.last().is_some_and(|s| s == name) {
                    self.blocked.pop();
                }
                if name == "a" && !self.inert() {
                    self.link = None;
                }
                continue;
            }
            if matches!(
                name,
                "pre"
                    | "code"
                    | "script"
                    | "style"
                    | "textarea"
                    | "template"
                    | "noscript"
                    | "iframe"
                    | "svg"
                    | "object"
                    | "video"
                    | "audio"
                    | "math"
            ) {
                if !tag.self_closing {
                    self.blocked.push(name.into());
                }
                continue;
            }
            if self.inert() {
                continue;
            }
            let attr = |key: &str| {
                tag.attrs
                    .iter()
                    .find(|a| a.name.local.as_ref() == key)
                    .map(|a| a.value.trim())
                    .unwrap_or_default()
            };
            if name == "a" {
                self.link = crate::feeds::parse::web_url(attr("href")).map(String::from);
                continue;
            }
            if name != "img" {
                continue;
            }
            let src = attr("src");
            let host = crate::feeds::feed_url(src)
                .ok()
                .and_then(|url| url.host_str().map(str::to_owned));
            let local = relative(src).is_some_and(|file| {
                file.rsplit_once('.').is_some_and(|(_, ext)| {
                    matches!(
                        ext.to_ascii_lowercase().as_str(),
                        "png" | "jpeg" | "jpg" | "gif" | "webp"
                    )
                })
            });
            if !local && host.is_none() {
                continue;
            }
            let style = |key: &str| {
                attr("style")
                    .split(';')
                    .filter_map(|pair| pair.split_once(':'))
                    .find(|(name, _)| name.trim().eq_ignore_ascii_case(key))
                    .map(|(_, value)| value.trim())
                    .unwrap_or_default()
            };
            let width = if !style("width").is_empty() {
                style("width")
            } else {
                attr("width")
            };
            let percent = width
                .strip_suffix('%')
                .and_then(|n| n.trim().parse::<u8>().ok())
                .filter(|n| (1..=100).contains(n));
            let width = width
                .trim_end_matches("px")
                .trim()
                .parse::<u16>()
                .ok()
                .filter(|n| *n > 0);
            let zoom = style("zoom")
                .strip_suffix('%')
                .and_then(|n| n.parse::<u16>().ok())
                .filter(|n| (1..=400).contains(n));
            out.push((
                start..cursor,
                Block::Picture {
                    src: src.to_string(),
                    host,
                    local,
                    alt: attr("alt").chars().take(256).collect(),
                    link: self.link.clone(),
                    width,
                    percent,
                    zoom,
                },
            ));
        }
        out
    }
}
