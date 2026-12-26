//! Display only. Never feed an excerpt into matching, indexing or import.
pub(super) fn summary(text: &str, name: &str, rss: bool) -> String {
    let ext = name.rsplit('.').next().unwrap_or_default();
    let limit = |n| text.char_indices().nth(n).map_or(text.len(), |p| p.0);
    let target = limit(800);
    if rss || ext.eq_ignore_ascii_case("pdf") {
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
    let prefix = &text[..target];
    if let Some((at, c)) = prefix
        .rmatch_indices(['。', '！', '？', '.', '!', '?'])
        .next()
        && at >= target / 2
    {
        return prefix[..at + c.len()].to_owned();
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
