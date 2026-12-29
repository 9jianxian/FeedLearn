//! Resolve Markdown and static HTML image spans without loading a resource.
mod html;
use super::{Error, Library, Result, folder::check_path};
use pulldown_cmark::{CodeBlockKind, Event, Options, Parser, Tag, TagEnd};
use serde::Serialize;
use std::{
    io::Read,
    path::{Path, PathBuf},
};

pub const MAX_BYTES: usize = 8 * 1024 * 1024;

#[derive(Serialize)]
#[serde(untagged)]
pub enum Block {
    Text {
        text: String,
    },
    Diagram {
        mermaid: String,
    },
    Alert {
        alert: String,
        text: String,
    },
    Disclosure {
        details: String,
        open: bool,
        until: usize,
    },
    Picture {
        link: Option<String>,
        width: Option<u16>,
        percent: Option<u8>,
        zoom: Option<u16>,
        alt: String,
        src: String,
        host: Option<String>,
        local: bool,
    },
}

pub fn blocks(body: &str) -> Vec<Block> {
    let mut out = Vec::new();
    append(body, &mut out, 0);
    out
}

fn append(body: &str, out: &mut Vec<Block>, depth: u8) {
    let mut start = 0;
    if depth < 8 {
        for fold in crate::folds::outer(body) {
            if out.len() >= 255 {
                break;
            }
            plain(&body[start..fold.span.start], out);
            if out.len() >= 255 {
                start = fold.span.start;
                break;
            }
            let index = out.len();
            out.push(Block::Disclosure {
                details: fold.title.into(),
                open: fold.open,
                until: 0,
            });
            append(fold.body, out, depth + 1);
            let end = out.len();
            if let Block::Disclosure { until, .. } = &mut out[index] {
                *until = end;
            }
            start = fold.span.end;
        }
    }
    plain(&body[start..], out);
}

fn plain(body: &str, out: &mut Vec<Block>) {
    let mut html = html::Media::default();
    let mut link: Option<(std::ops::Range<usize>, Option<String>)> = None;
    let mut offset = 0;
    let mut alert = None;
    let emit = |out: &mut Vec<Block>, text: &str, alert: &Option<String>| {
        if let Some(kind) = alert {
            let text = text
                .lines()
                .map(|line| {
                    let Some(rest) = line.trim_start().strip_prefix('>') else {
                        return line;
                    };
                    rest.strip_prefix(' ').unwrap_or(rest)
                })
                .collect::<Vec<_>>()
                .join("\n");
            if !text.trim().is_empty() {
                out.push(Block::Alert {
                    alert: kind.clone(),
                    text,
                });
            }
        } else if !text.trim().is_empty() {
            out.push(Block::Text {
                text: text.to_owned(),
            });
        }
    };
    let options = Options::ENABLE_TABLES
        | Options::ENABLE_TASKLISTS
        | Options::ENABLE_GFM
        | Options::ENABLE_MATH;
    let mut events = Parser::new_ext(body, options).into_offset_iter();
    while let Some((event, span)) = events.next() {
        if out.len() >= 256 {
            break;
        }
        match &event {
            Event::Start(Tag::HtmlBlock) | Event::InlineHtml(_) => {
                if matches!(event, Event::Start(Tag::HtmlBlock)) {
                    for (e, _) in events.by_ref() {
                        if matches!(e, Event::End(TagEnd::HtmlBlock)) {
                            break;
                        }
                    }
                }
                for (range, mut picture) in html.scan(body, span, 256 - out.len()) {
                    let mut range = range;
                    if let Some((outer, url)) = &link
                        && outer.start + 1 == range.start
                        && range.end <= outer.end
                        && body[range.end..outer.end].starts_with(']')
                        && let Block::Picture { link: target, .. } = &mut picture
                    {
                        range = outer.clone();
                        target.clone_from(url);
                    }
                    if range.start < offset {
                        continue;
                    }
                    emit(out, &body[offset..range.start], &alert);
                    out.push(picture);
                    offset = range.end;
                    if out.len() >= 256 {
                        break;
                    }
                }
                continue;
            }
            _ if html.inert() => continue,
            Event::Start(Tag::Link { dest_url, .. }) => {
                link = Some((
                    span.clone(),
                    super::feeds::parse::web_url(dest_url).map(String::from),
                ));
            }
            Event::End(TagEnd::Link) => link = None,
            Event::Start(Tag::BlockQuote(Some(kind))) if alert.is_none() => {
                emit(out, &body[offset..span.start], &alert);
                alert = Some(format!("{kind:?}"));
                offset = body[span.clone()]
                    .find('\n')
                    .map_or(span.end, |i| span.start + i + 1);
                continue;
            }
            Event::End(TagEnd::BlockQuote(Some(_))) if alert.is_some() => {
                if span.end >= offset {
                    emit(out, &body[offset..span.end], &alert);
                    offset = span.end;
                }
                alert = None;
                continue;
            }
            Event::Start(Tag::CodeBlock(CodeBlockKind::Fenced(info)))
                if info.split_whitespace().next().is_some_and(|lang| {
                    lang.eq_ignore_ascii_case("mermaid") || lang.eq_ignore_ascii_case("math")
                }) && span.start >= offset =>
            {
                let mut code = String::new();
                for (e, _) in events.by_ref() {
                    match e {
                        Event::End(TagEnd::CodeBlock) => break,
                        Event::Text(t) => code.push_str(&t),
                        _ => {}
                    }
                }
                emit(out, &body[offset..span.start], &alert);
                if info
                    .split_whitespace()
                    .next()
                    .unwrap()
                    .eq_ignore_ascii_case("math")
                {
                    out.push(Block::Text {
                        text: format!("$$\n{}\n$$", code.trim()),
                    });
                } else {
                    out.push(Block::Diagram { mermaid: code });
                }
                offset = span.end;
                continue;
            }
            _ => {}
        }
        let Event::Start(Tag::Image { dest_url, .. }) = event else {
            continue;
        };
        // Strip just the wrapper of an image-only link. Its destination
        // is a user action, never a second image download.
        let (span, target) = match &link {
            Some((outer, target))
                if outer.start + 1 == span.start
                    && outer.end >= span.end
                    && body[span.end..outer.end].starts_with(']') =>
            {
                (outer.clone(), target.clone())
            }
            _ => (span, None),
        };
        if span.start < offset {
            break;
        }
        let mut alt = String::new();
        for (e, _) in events.by_ref() {
            match e {
                Event::End(TagEnd::Image) => break,
                Event::Text(t) | Event::Code(t) => alt.push_str(&t),
                _ => {}
            }
        }
        emit(out, &body[offset..span.start], &alert);
        let src = dest_url.into_string();
        let host = super::feeds::feed_url(&src)
            .ok()
            .and_then(|url| url.host_str().map(str::to_owned));
        let local = relative(&src).is_some();
        out.push(Block::Picture {
            link: target,
            width: None,
            percent: None,
            zoom: None,
            alt,
            src,
            host,
            local,
        });
        offset = span.end;
    }
    if offset < body.len() && !body[offset..].trim().is_empty() {
        out.push(Block::Text {
            text: body[offset..].to_owned(),
        });
    }
}

fn relative(src: &str) -> Option<String> {
    if src.len() > 4096 {
        return None;
    }
    let clean = percent_encoding::percent_decode_str(src.split(['?', '#']).next()?)
        .decode_utf8()
        .ok()?
        .replace('\\', "/");
    if clean.is_empty()
        || clean.starts_with('/')
        || clean.contains(':')
        || clean.chars().any(char::is_control)
    {
        return None;
    }
    Some(clean)
}

impl Library {
    pub fn picture_document(&self, id: i64) -> Result<String> {
        Ok(self.0.query_row("SELECT d.name FROM card c JOIN document d ON d.id=c.document_id
            WHERE c.id=?1 AND c.archived=0 AND (lower(d.name) LIKE '%.md' OR lower(d.name) LIKE '%.markdown')
            AND NOT EXISTS (SELECT 1 FROM rss_source WHERE document_id=d.id)",[id],|row|row.get(0))?)
    }
    pub fn picture_root(&self, id: i64) -> Result<Option<(PathBuf, PathBuf)>> {
        let (root,relative): (Option<String>,Option<String>) = self.0.query_row(
            "SELECT r.path,f.relative FROM card c LEFT JOIN folder_source f ON f.document_id=c.document_id
             LEFT JOIN folder_root r ON r.id=f.root_id WHERE c.id=?1 AND c.archived=0", [id],
            |row| Ok((row.get(0)?,row.get(1)?)))?;
        Ok(root.zip(relative).map(|(root, file)| {
            (
                root.into(),
                Path::new(&file)
                    .parent()
                    .unwrap_or(Path::new(""))
                    .to_owned(),
            )
        }))
    }
}

/// The selected/imported root is the upper bound, including for ../assets.
pub fn relative_path(root: &Path, parent: &Path, src: &str) -> Result<PathBuf> {
    let src = relative(src).ok_or(Error::Folder)?;
    let mut path = root.to_owned();
    for component in parent.components().chain(Path::new(&src).components()) {
        use std::path::Component::*;
        match component {
            CurDir => (),
            ParentDir if path != root => {
                path.pop();
            }
            Normal(name) if !name.to_string_lossy().contains([':', '\\']) => path.push(name),
            _ => return Err(Error::Folder),
        }
    }
    Ok(path)
}

pub fn local_bytes(root: &Path, parent: &Path, src: &str) -> Result<Vec<u8>> {
    let path = relative_path(root, parent, src)?;
    check_path(&path)?;
    if !path.is_file()
        || path.metadata()?.len() > MAX_BYTES as u64
        || !path.canonicalize()?.starts_with(root.canonicalize()?)
    {
        return Err(Error::Folder);
    }
    let mut bytes = vec![];
    std::fs::File::open(path)?
        .take(MAX_BYTES as u64 + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() > MAX_BYTES {
        return Err(Error::InvalidFile);
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn html_pictures_use_the_same_storage_rules_as_markdown() {
        let md = r#"<p align="center"><a href="https://example.org/read"><img src="my image.png" width="120" alt="A &amp; B"></a></p>

图 <IMG alt='next' src='https://example.org/a?i=1&amp;b=2'/> 后

<pre><img src="skip.png"></pre>

<script><img src="hidden.png"></script>

<!-- <img src="comment.png"> -->

`<img src="code.png">`

~~~html
<img src="fence.png">
~~~"#;
        assert_eq!(
            super::super::media::sources(md),
            ["my image.png", "https://example.org/a?i=1&b=2"]
        );
        let parts = blocks(md);
        assert!(parts.iter().any(|b| matches!(b,Block::Picture{local:true,alt,link:Some(url),..} if alt=="A & B" && url=="https://example.org/read")));
    }

    #[test]
    fn linked_pictures_disclosures_and_formulas_keep_original_indices() {
        let md = "# A\n<details open><summary>提示</summary>\n\n## 内部标题\n\n[![图](asset.png)](https://example.org/docs#intro)\n\n<details><summary>更多</summary>\n![图](other.jpg)\n</details>\n</details>\n\n## B\n普通正文";
        let cards = crate::parse("a.md", md).unwrap();
        assert_eq!(cards.len(), 2);
        let parts = blocks(&cards[0].body);
        assert!(
            matches!(&parts[0],Block::Disclosure{details,open:true,until:5} if details=="提示")
        );
        assert!(matches!(&parts[1],Block::Text{text} if text.trim()=="## 内部标题"));
        assert!(
            matches!(&parts[2],Block::Picture{src,link:Some(url),..} if src=="asset.png" && url=="https://example.org/docs#intro")
        );
        assert!(matches!(
            &parts[3],
            Block::Disclosure {
                open: false,
                until: 5,
                ..
            }
        ));
        assert!(matches!(&parts[4],Block::Picture{src,..} if src=="other.jpg"));
        assert_eq!(
            super::super::media::sources(&cards[0].body),
            ["asset.png", "other.jpg"]
        );
        assert!(matches!(
            blocks("[![a](a.png)](javascript:alert%281%29)").as_slice(),
            [Block::Picture { link: None, .. }]
        ));
        assert!(matches!(
            blocks("~~~html\n<details>hidden</details>\n~~~").as_slice(),
            [Block::Text { .. }]
        ));
        assert!(
            matches!(blocks("~~~math\n\\frac{1}{2}\n~~~").as_slice(),[Block::Text{text}] if text.trim()=="$$\n\\frac{1}{2}\n$$")
        );
    }
    #[test]
    fn markdown_spans_keep_text_and_ignore_code() {
        let parts = blocks(
            "前\n\n![本地](img/a%20b.png)\n\n`![代码](skip)`\n\n![图][ref]\n\n[ref]: https://example.org/1.png\n",
        );
        assert!(matches!(&parts[0],Block::Text{text} if text.trim()=="前"));
        assert!(matches!(&parts[1],Block::Picture{alt,local:true,..} if alt=="本地"));
        assert!(matches!(&parts[2],Block::Text{text} if text.contains("代码")));
        assert!(matches!(&parts[3],Block::Picture{host:Some(h),..} if h=="example.org"));
        assert_eq!(blocks("~~~\n![ignore](x)\n~~~\n<img src='x'>").len(), 1);
    }
    #[test]
    fn diagrams_and_github_alerts_preserve_real_image_spans() {
        let md = "前\n\n> [!WARNING]\n> **风险**\n>\n> 第二段\n> ![图](a.png)\n\n~~~Mermaid\nflowchart LR\n A-->B\n~~~\n\n后";
        let parts = blocks(md);
        let json = serde_json::to_string(&parts).unwrap();
        assert_eq!(parts.len(), 5, "{json}");
        assert!(
            matches!(&parts[1],Block::Alert{alert,text} if alert=="Warning" && text.trim()=="**风险**\n\n第二段"),
            "{json}"
        );
        assert!(matches!(&parts[2],Block::Picture{src,..} if src=="a.png"));
        assert!(
            matches!(&parts[3],Block::Diagram{mermaid} if mermaid.trim()=="flowchart LR\n A-->B")
        );
        assert!(matches!(&parts[4],Block::Text{text} if text.trim()=="后"));
        for kind in ["NOTE", "TIP", "IMPORTANT", "WARNING", "CAUTION"] {
            let parts = blocks(&format!("> [!{kind}]\n> 一条提示"));
            assert!(
                matches!(&parts[..], [Block::Alert{alert,text}] if alert.to_uppercase()==kind && text=="一条提示")
            );
        }
        assert!(matches!(
            &blocks("~~~md\n> [!TIP]\n> hi\n```mermaid\n~~~\n\n> 普通引用")[..],
            [Block::Text { .. }]
        ));
        let parts = blocks(
            "> [!WARNING]\n> **请先备份**\n> \n> 修改知识库目录前先备份。\n```mermaid\nflowchart LR\n  输入 --> 整理\n```",
        );
        let json = serde_json::to_string(&parts).unwrap();
        assert!(
            matches!(
                &parts[..],
                [Block::Alert { alert, text }, Block::Diagram { mermaid }]
                    if alert == "Warning"
                        && text == "**请先备份**\n\n修改知识库目录前先备份。"
                        && mermaid.contains("输入 --> 整理")
            ),
            "{json}"
        );
    }

    #[test]
    fn only_relative_images_below_the_selected_root() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("root");
        std::fs::create_dir_all(root.join("notes")).unwrap();
        std::fs::write(root.join("图 1.png"), b"image").unwrap();
        let read = |src: &str| local_bytes(&root, Path::new("notes"), src);
        assert_eq!(read("../图%201.png").unwrap(), b"image");
        for src in [
            "../../test",
            "%2e%2e/%2e%2e/test",
            "file:///C:/a.png",
            r"\\server\share\foo.png",
            "/root.png",
            "C:/a.png",
            "https://example.org/x",
            "x.png:stream",
        ] {
            assert!(read(src).is_err());
        }
    }
}
