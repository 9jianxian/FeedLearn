//! Local extraction only. No document actions, links, image decoding or file writes.
mod text;

use feedlearn_core::Section;
use lopdf::{Document, LoadOptions};
use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

pub const MAX_BYTES: usize = 32 * 1024 * 1024;
const MAX_PAGES: usize = 1500;
const STREAM_LIMIT: usize = 8 * 1024 * 1024;
const TEXT_LIMIT: usize = 8 * 1024 * 1024;
const BAD: &str = "无法读取 PDF，请检查文件是否完整";
const LOCKED: &str = "暂不支持加密或需要密码的 PDF，请选择未加密的副本";
const LARGE: &str = "PDF 提取结果超过 8 MiB 或 5000 张卡片，请分卷导入";
const SCAN: &str = "没有提取到可用文字，可能是扫描件或图片。当前版本不支持 OCR 文字识别";

pub struct Extraction {
    pub pages: usize,
    pub sections: Vec<Section>,
    pub empty: Vec<usize>,
    pub failed: Vec<usize>,
    pub columns: Vec<usize>,
}

impl Extraction {
    pub fn incomplete(&self) -> bool {
        !self.empty.is_empty() || !self.failed.is_empty()
    }
}

pub fn extract(
    bytes: &[u8],
    cancel: &AtomicBool,
    mut report: impl FnMut(usize, usize),
) -> Result<Extraction, &'static str> {
    if bytes.len() > MAX_BYTES {
        return Err("PDF 文件超过 32 MiB，请分卷导入");
    }
    if !bytes.starts_with(b"%PDF-") {
        return Err(BAD);
    }
    let start = Instant::now();
    let check = || {
        if cancel.load(Ordering::Relaxed) {
            Err("已取消 PDF 解析")
        } else if start.elapsed() > Duration::from_secs(60) {
            Err("PDF 解析超时，请分卷导入")
        } else {
            Ok(())
        }
    };
    check()?;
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
        return Err("PDF 超过 1500 页，请分卷导入");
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
    let mut result = Extraction {
        pages,
        sections: vec![],
        empty: vec![],
        failed: vec![],
        columns: vec![],
    };
    report(0, pages);
    let mut remaining = TEXT_LIMIT;
    for (i, id) in ids.into_iter().enumerate() {
        check()?;
        let number = i + 1;
        match text::page(&doc, id, cancel) {
            Ok((body, _)) if body.is_empty() => result.empty.push(number),
            Ok((body, columns)) => {
                remaining = remaining.checked_sub(body.len()).ok_or(LARGE)?;
                if columns {
                    result.columns.push(number);
                }
                split(&mut result.sections, number, &body)?;
            }
            Err(()) => result.failed.push(number),
        }
        report(number, pages);
    }
    check()?;
    if result.sections.is_empty() {
        return Err(if result.failed.is_empty() {
            SCAN
        } else {
            "未提取到有效文字，可能是扫描件、字体编码异常或页面损坏。当前版本不支持 OCR 文字识别"
        });
    }
    Ok(result)
}

// Keep pages independent so inserting a page does not recut the rest of a book.
// Prefer paragraph or sentence endings. All offsets are UTF-8 boundaries.
fn split(out: &mut Vec<Section>, page: usize, mut rest: &str) -> Result<(), &'static str> {
    let first = out.len();
    while !rest.is_empty() {
        if out.len() >= 5000 {
            return Err(LARGE);
        }
        let mut end = rest.len();
        let mut boundary = None;
        for (n, (offset, ch)) in rest.char_indices().enumerate() {
            if n >= 1100 {
                end = boundary.unwrap_or(offset);
                break;
            }
            if n >= 550 && matches!(ch, '\n' | '。' | '！' | '？' | '!' | '?' | '.' | '；') {
                boundary = Some(offset + ch.len_utf8());
            }
        }
        let body = rest[..end].trim();
        let title = body.lines().next().unwrap_or("").chars().take(40).collect();
        out.push(Section {
            title,
            trail: format!("PDF · 第 {page} 页"),
            body: body.into(),
        });
        rest = rest[end..].trim_start();
    }
    let total = out.len() - first;
    if total > 1 {
        for (i, part) in out[first..].iter_mut().enumerate() {
            part.trail.push_str(&format!(" · {}/{total}", i + 1));
        }
    }
    Ok(())
}
