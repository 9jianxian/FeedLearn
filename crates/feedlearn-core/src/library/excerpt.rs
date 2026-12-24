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
        let boundary = fence.is_none() && (s.is_empty() || (!markdown && line.ends_with('\n')));
        if boundary && end >= target && end <= target + 512 {
            return text[..end].trim_end().to_owned();
        }
        if end <= target {
            if boundary {
                last_block = end;
            }
            if line.ends_with('\n') {
                last_row = end;
            }
        }
        if end >= target
            && fence.is_none()
            && markdown
            && (s.starts_with("~~~") || s.starts_with("```"))
        {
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
    fn keep_whole_paragraphs_and_respect_budget() {
        let intro = "示例".repeat(300);
        let body = format!("{intro}\n\n{}", "正文".repeat(2500));
        assert_eq!(summary(&body, "a.md", false), intro);
        let body = format!("{}。{}", "文".repeat(700), "字".repeat(1200));
        assert_eq!(summary(&body, "a.txt", false).chars().count(), 701);
    }
}
