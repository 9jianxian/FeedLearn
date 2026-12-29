//! Display only. Never feed an excerpt into matching, indexing or import.
pub(super) fn summary(text: &str, name: &str, rss: bool) -> String {
    let ext = name.rsplit('.').next().unwrap_or_default();
    let limit = |n| text.char_indices().nth(n).map_or(text.len(), |p| p.0);
    let target = limit(800);
    if ext.eq_ignore_ascii_case("pdf") && !rss {
        return sentence(text, target);
    }
    if rss {
        return text[..target].to_owned();
    }
    let markdown = !ext.eq_ignore_ascii_case("txt");
    let mut fence: Option<(char, usize)> = None;
    let mut meaningful = false;
    let mut last_block = 0;
    let mut last_row = 0;
    let mut end = 0;
    let max = limit(4096);
    for line in text[..max].split_inclusive('\n') {
        let s = line.trim();
        if markdown && let Some(ch @ ('`' | '~')) = s.chars().next() {
            let count = s.chars().take_while(|&c| c == ch).count();
            if let Some((marker, width)) = fence {
                if ch == marker && count >= width && s.len() == count {
                    fence = None;
                }
            } else if count >= 3 {
                fence = Some((ch, count));
            }
        }
        end += line.len();
        meaningful |= !s.is_empty() && !(markdown && s.starts_with('#'));
        let tail = &text[end..max];
        let next = tail.trim_start();
        let command_follows = markdown && (next.starts_with("```") || next.starts_with("~~~"));
        let boundary = meaningful
            && !command_follows
            && fence.is_none()
            && (s.is_empty() || (!markdown && line.ends_with('\n')));
        if boundary
            && end >= target
            && markdown
            && text[..end].trim_end().ends_with([':', '：'])
            && !next.is_empty()
        {
            continue;
        }
        if boundary && end >= target && end <= target + 512 {
            return text[..end].trim_end().to_owned();
        }
        if boundary
            && markdown
            && end < target
            && text[..end].trim_end().ends_with([':', '：'])
            && !next.is_empty()
        {
            continue;
        }
        if end <= target {
            if boundary {
                last_block = end;
            }
            if meaningful && line.ends_with('\n') {
                last_row = end;
            }
        }
        if end >= target
            && fence.is_none()
            && markdown
            && (s.starts_with("~~~") || s.starts_with("```"))
        {
            // A short command often needs the paragraph immediately after it.
            let rest = next.split_once("\n\n").map_or(next, |v| v.0);
            if tail.starts_with('\n')
                && end <= target + 256
                && !rest.starts_with(['#', '|', '`', '~'])
                && rest.len() <= 256
                && tail.len() - next.len() + rest.len() <= 320
                && (next.len() > rest.len() || max == text.len())
            {
                return text[..end + tail.len() - next.len() + rest.len()]
                    .trim_end()
                    .to_owned();
            }
            return text[..end].trim_end().to_owned();
        }
    }
    if max == text.len()
        && ((max <= target || (text.contains('\n') && max <= target + 512))
            || (markdown
                && text
                    .lines()
                    .next()
                    .is_some_and(|s| s.contains('|') || s.starts_with("- "))))
    {
        return text.to_owned();
    }
    if markdown && fence.is_some() && last_block == 0 && last_row > 0 {
        // Use a synthetic closing marker in the display-only excerpt.
        let (marker, width) = fence.unwrap_or(('`', 3));
        return format!("{}{}", &text[..last_row], marker.to_string().repeat(width));
    }
    if last_block > 0 && !text[..last_block].trim().is_empty() {
        return text[..last_block].trim_end().to_owned();
    }
    if last_row >= target / 2 {
        return text[..last_row].trim_end().to_owned();
    }
    sentence(text, target)
}

// Avoid cutting a sentence at a decimal point, URL, version or English initial.
fn sentence(text: &str, target: usize) -> String {
    if target == text.len() {
        return text.to_owned();
    }
    let complete = |at: usize, c: char| {
        let rest = &text[at + c.len_utf8()..];
        c != '.' || rest.is_empty() || rest.starts_with(char::is_whitespace)
    };
    let prefix = &text[..target];
    if let Some((at, c)) = prefix
        .rmatch_indices(['。', '！', '？', '.', '!', '?'])
        .find(|&(at, c)| c != "." || complete(at, '.'))
        && at >= target / 2
    {
        return prefix[..at + c.len()].to_owned();
    }
    for (i, c) in text[target..].char_indices().take(96) {
        if c == '\n' || matches!(c, '。' | '！' | '？' | '.' | '!' | '?') && complete(target + i, c)
        {
            return text[..target + i + c.len_utf8()].trim_end().to_owned();
        }
    }
    prefix.to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn instruction_keeps_a_short_table_or_list() {
        for block in ["|项|值|\n|---|---|\n|甲|乙|", "1. 先保存\n2. 再退出"] {
            let instructions = format!("{}：", "示".repeat(799));
            let body = format!("{instructions}\n\n{block}\n\n{}", "尾".repeat(5000));
            assert_eq!(
                summary(&body, "read.md", false),
                format!("{instructions}\n\n{block}")
            );
        }
    }

    #[test]
    fn complete_code_and_table_without_touching_plain_or_rss() {
        let body = format!("~~~sh\n{}\n\n  echo end\n~~~\n\nmore", "a".repeat(1100));
        assert!(summary(&body, "a.md", false).ends_with("~~~"));
        let grid = format!("| x | y |\n|---|---|\n{}", "|甲|乙|\n".repeat(250));
        assert_eq!(summary(&grid, "a.md", false), grid);
        assert_eq!(summary(&grid, "a.md", true).chars().count(), 800);
        assert_eq!(
            summary(&"长".repeat(5000), "a.txt", false),
            "长".repeat(800)
        );
        assert_eq!(
            summary(&"长".repeat(5000), "a.pdf", false),
            "长".repeat(800)
        );
    }

    #[test]
    fn keep_explanation_with_command_and_avoid_lone_heading() {
        let body = format!(
            "## 命令\n\n{}\n\n```sh\necho hi\n```\n\n说明\n\n{}",
            "a".repeat(794),
            "x".repeat(5000)
        );
        let view = summary(&body, "a.md", false);
        assert!(view.contains("echo hi") && view.contains("说明"));
        let long = format!("# Example\n\n{}", "长".repeat(5000));
        assert!(summary(&long, "a.md", false).contains("长"));
    }

    #[test]
    fn keep_whole_paragraphs_and_respect_budget() {
        let intro = "示例".repeat(300);
        let body = format!("{intro}\n\n{}", "正文".repeat(2500));
        assert_eq!(summary(&body, "a.md", false), intro);
        let body = format!("{}。{}", "文".repeat(700), "字".repeat(1200));
        assert_eq!(summary(&body, "a.txt", false).chars().count(), 701);
    }
}

// Transient hints only. Never change the imported body or an existing card's identity.
fn hint(title: &str, body: &str) -> (u32, u32, bool) {
    let lines: Vec<_> = body
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.trim_start_matches('#').trim() != title)
        .collect();
    let links = !lines.is_empty()
        && lines.iter().all(|s| {
            let s = s.trim_start_matches(['-', '*', ' ', '>']);
            s.starts_with("https://")
                || s.starts_with("http://")
                || s.starts_with('[') && s.contains("](") && s.ends_with(')')
        });
    let plain: String = lines
        .iter()
        .flat_map(|s| s.chars())
        .filter(|c| c.is_alphanumeric())
        .take(64)
        .flat_map(char::to_lowercase)
        .collect();
    let boilerplate = lines.len() <= 5
        && lines.iter().all(|s| {
            let lower = s.trim_matches([' ', '-', '*', '_']).to_lowercase();
            lower.starts_with("copyright ")
                || lower.starts_with('©')
                || lower.starts_with("版权所有")
                || lower.starts_with("all rights reserved")
                || matches!(
                    lower.as_str(),
                    "返回顶部" | "上一页" | "下一页" | "back to top" | "目录" | "table of contents"
                )
                || (lower.starts_with("page ")
                    && lower[5..]
                        .split(" of ")
                        .all(|x| !x.is_empty() && x.chars().all(|c| c.is_ascii_digit())))
        });
    // A standalone code sample, figure or table can be useful even without prose.
    let structured = body.contains("![")
        || body.contains("~~~")
        || body.contains("```")
        || body.contains('|')
        || body.starts_with("    ");
    let stub = matches!(
        plain.as_str(),
        "如下图所示"
            | "见下图"
            | "见上图"
            | "如图所示"
            | "参考上一章节"
            | "参考上一节"
            | "具体操作如下"
            | "更多内容请参考下一章节"
            | "seebelow"
            | "seeabove"
            | "免责声明"
    );
    let reference = matches!(
        title.trim().to_ascii_lowercase().as_str(),
        "目录"
            | "章节目录"
            | "参考链接"
            | "参考文献"
            | "版权声明"
            | "相关链接"
            | "参考资料"
            | "延伸阅读"
            | "contents"
            | "table of contents"
            | "references"
            | "bibliography"
            | "copyright"
    ) && lines.iter().all(|l| {
        l.contains("://")
            || l.starts_with('[') && l.contains("](#")
            || l.trim_start_matches(['-', '*', ' ']).starts_with('[') && l.contains("](")
            || l.starts_with('©')
            || l.contains("版权所有")
            || l.ends_with(|c: char| c.is_ascii_digit())
    });
    let weak = reference
        || links
        || stub
        || boilerplate
        || matches!(
            plain.as_str(),
            "todo" | "待补充" | "待完善" | "暂无" | "未完待续" | "tbd"
        )
        || (plain.is_empty()
            && !body.contains("![")
            && !body.contains("~~~")
            && !body.contains("\x60\x60\x60")
            && !body.contains('|'))
        || (plain.starts_with('第')
            && plain.ends_with('页')
            && plain
                .trim_matches(['第', '页'])
                .chars()
                .all(|c| c.is_ascii_digit()));
    // Keep a short repeated command or numbered template as a spacing hint.
    // A match here never merges cards or alters search or their stored bodies.
    let command = body
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty() && !line.starts_with(['`', '~', '#']));
    let short = command.is_some_and(|line| {
        [
            "git ", "npm ", "pip ", "python ", "docker ", "cargo ", "curl ", "adb ", "sudo ",
            "kubectl ", "$ ",
        ]
        .iter()
        .any(|v| line.starts_with(v))
    });
    let band = |start| {
        let mut hash = 2166136261u32;
        let mut count = 0;
        let width = if short && start == 0 { 8 } else { 16 };
        for c in plain.chars().skip(start).take(width) {
            let c = if c.is_ascii_digit() { '0' } else { c };
            hash = (hash ^ c as u32).wrapping_mul(16777619);
            count += 1;
        }
        if count == width { hash.max(1) } else { 0 }
    };
    (band(0), band(24), weak && !structured)
}

pub type ReadingHint = (i64, u32, u32, bool, bool);

impl super::Library {
    pub fn reading_hints(&self, after: i64, limit: i32) -> super::Result<Vec<ReadingHint>> {
        let mut stmt = self
            .0
            .prepare("SELECT id,title,substr(body,1,384) FROM card WHERE archived=0 AND id>?1 ORDER BY id LIMIT ?2")?;
        Ok(stmt
            .query_map(rusqlite::params![after, limit.clamp(1, 4096)], |row| {
                let body: String = row.get(2)?;
                let (a, b, weak) = hint(&row.get::<_, String>(1)?, &body);
                let dense = body.len() >= 180
                    && (body.contains("```")
                        || body.contains("~~~")
                        || body
                            .lines()
                            .filter(|l| l.matches('|').count() >= 2)
                            .take(3)
                            .count()
                            == 3);
                Ok((row.get(0)?, a, b, weak, dense))
            })?
            .collect::<rusqlite::Result<_>>()?)
    }
}

#[test]
fn hints_preserve_media_and_match_normalized_text() {
    assert_ne!(hint("", "git status").0, 0);
    assert_eq!(hint("", "git show 23").0, hint("", "git show 54").0);
    assert!(hint("目录", "# 目录\n- [概述](#intro)\n- [示例](#example)").2);
    assert!(hint("配置", "TODO").2);
    assert!(hint("Page", "Page 24 of 50").2);
    assert!(hint("版权", "© 2020\nAll rights reserved").2);
    assert!(!hint("说明", "返回顶部\n实质正文").2);
    assert!(!hint("图片", "![](a.png)").2);
    assert!(!hint("短句", "不").2);
    assert!(hint("方法", "具体操作如下：").2);
    assert!(!hint("方法", "具体操作如下：\n```sh\nip a\n```").2);
    assert!(!hint("工具", "ip a").2);
    assert!(!hint("方法", "见下图\n![figure](demo.png)").2);
    assert_eq!(
        hint("", "Abcdefgh-ijklmnop").0,
        hint("", "abcdefghijklmnop").0
    );
}

#[test]
fn excerpt_prefers_complete_sentences_without_splitting_version_numbers() {
    let text = format!("{} v2.0 {}。下一句", "前".repeat(770), "文".repeat(48));
    for file in ["a.md", "b.txt", "c.pdf"] {
        assert_eq!(
            summary(&text, file, false),
            text.strip_suffix("下一句").unwrap()
        );
    }
    assert_eq!(summary("hello. world", "a.txt", false), "hello. world");
}

#[test]
fn hint_pages_cover_every_active_card_once() {
    let dir = tempfile::tempdir().unwrap();
    let mut library = super::Library::open(dir.path().join("synthetic.db")).unwrap();
    library
        .import("example.md", "# One\n\nHello\n\n# Two\n\nWorld", 0)
        .unwrap();
    let all = library.reading_hints(0, 4096).unwrap();
    assert!(all.len() > 2);
    let mut after = 0;
    for expected in all.chunks(2) {
        let rows = library.reading_hints(after, 2).unwrap();
        assert_eq!(rows, expected);
        after = rows.last().unwrap().0;
    }
    assert!(library.reading_hints(after, 2).unwrap().is_empty());
}
