use lopdf::{Document, Object, ObjectId, decode_text_string};
use std::collections::{HashMap, HashSet, VecDeque};

pub(super) struct Bookmark {
    pub page: usize,
    pub end: usize,
    pub title: String,
    pub parents: String,
}

/// Follow local page references only. Bound traversal even for cyclic outlines.
pub(super) fn outline(doc: &Document, ids: &[ObjectId]) -> Vec<Bookmark> {
    let Ok(root) = doc
        .catalog()
        .and_then(|c| doc.get_dict_in_dict(c, b"Outlines"))
    else {
        return vec![];
    };
    let page_map: HashMap<_, _> = ids.iter().enumerate().map(|(i, id)| (*id, i + 1)).collect();
    let mut seen = HashSet::new();
    let mut entries = vec![];
    let mut todo = vec![(root, 0usize, String::new())];
    while let Some((parent, depth, parents)) = todo.pop() {
        if seen.len() >= 12000 {
            break;
        }
        let Some(id) = parent.get(b"First").and_then(Object::as_reference).ok() else {
            continue;
        };
        let mut current = Some(id);
        while let Some(id) = current {
            if seen.len() >= 12000 || !seen.insert(id) {
                break;
            }
            let Ok(node) = doc.get_dictionary(id) else {
                break;
            };
            current = node.get(b"Next").and_then(Object::as_reference).ok();
            let title: String = node
                .get(b"Title")
                .and_then(decode_text_string)
                .unwrap_or_default()
                .trim()
                .chars()
                .filter(|c| !c.is_control())
                .take(100)
                .collect();
            // A grouping bookmark need not have a page destination of its own.
            if depth < 24 && node.has(b"First") {
                let mut path = parents.clone();
                if !title.is_empty() && path.len() + title.len() + 3 <= 1900 {
                    if !path.is_empty() {
                        path.push_str(" / ");
                    }
                    path.push_str(&title);
                }
                todo.push((node, depth + 1, path));
            }
            let dest = node.get(b"Dest").or_else(|_| {
                let action = doc.get_dict_in_dict(node, b"A")?;
                if action.get(b"S")?.as_name()? != b"GoTo" {
                    return node.get(b"Dest");
                }
                action.get(b"D")
            });
            let Some(page) = dest
                .ok()
                .and_then(|d| doc.dereference(d).ok())
                .and_then(|(_, d)| d.as_array().ok())
                .and_then(|v| v.first())
                .and_then(|o| o.as_reference().ok())
                .and_then(|id| page_map.get(&id))
            else {
                continue;
            };
            if !title.is_empty() {
                entries.push((
                    depth,
                    Bookmark {
                        page: *page,
                        end: *page,
                        title,
                        parents: parents.clone(),
                    },
                ))
            }
        }
    }
    entries.sort_by_key(|(level, entry)| (entry.page, *level));
    // The next bookmark of equal or shallower depth ends this chapter.
    let mut next = [ids.len() + 1; 25];
    for (level, entry) in entries.iter_mut().rev() {
        let depth = *level;
        entry.end = next[..=depth]
            .iter()
            .copied()
            .min()
            .unwrap()
            .saturating_sub(1)
            .max(entry.page);
        next[depth] = entry.page;
    }
    entries.into_iter().map(|(_, entry)| entry).collect()
}

pub(super) fn marked_heading(line: &str) -> Option<&str> {
    line.strip_prefix("# ")
        .and_then(|s| s.strip_suffix(" #"))
        .or_else(|| line.strip_prefix("## ").and_then(|s| s.strip_suffix(" ##")))
}

fn normalized(title: &str) -> String {
    title.chars().filter(|c| !c.is_whitespace()).collect()
}

pub(super) fn contents_title(text: &str) -> bool {
    matches!(
        normalized(text)
            .trim_matches([':', '：'])
            .to_ascii_lowercase()
            .as_str(),
        "目录" | "目錄" | "contents" | "tableofcontents" | "目录(续)" | "目录（续）"
    )
}

// Printed contents often have separate text objects for labels, leaders and
// page numbers. Require repeated references so a chapter about directories
// or an ordinary page with a running header is not discarded.
pub(super) fn printed_contents(body: &str, continuation: bool, bookmarked: bool) -> bool {
    let mut title = bookmarked;
    let (mut refs, mut leaders, mut lines, mut separate) = (0, 0, 0, 0);
    for raw in body.lines().filter(|s| !s.trim().is_empty()) {
        let line = marked_heading(raw).unwrap_or(raw).trim();
        if lines < 3 && contents_title(line) {
            title = true;
            continue;
        }
        lines += 1;
        let label = line.trim_end_matches(|c: char| c.is_ascii_digit());
        if label.len() == line.len() || line.len() - label.len() > 5 {
            continue;
        }
        if label.is_empty() {
            separate += 1;
            continue;
        }
        let leader = label.contains("..")
            || label.contains("…")
            || label.contains("··")
            || label.contains("．．");
        if leader || label.ends_with(char::is_whitespace) {
            refs += 1;
            if leader {
                leaders += 1;
            }
        }
    }
    let pairs = refs + separate.min(lines - refs - separate);
    (title && pairs >= 2 && pairs * 3 >= lines)
        || (continuation
            && pairs >= 3
            && pairs * 2 >= lines
            && (leaders > 0 || body.contains('\t') || separate >= 3))
        || (leaders >= 3 && leaders * 2 >= lines)
}

// Only exact heading lines on the bookmarked physical page are boundaries.
// A title inferred for a page fragment is not evidence of a new chapter.
#[derive(Default)]
pub(super) struct Headings<'a> {
    pub anchors: Vec<(usize, &'a Bookmark)>,
    pub fallback: Option<&'a str>,
    pub unresolved: bool,
}

pub(super) fn titles<'a>(outline: &'a [Bookmark], page: usize, body: &'a str) -> Headings<'a> {
    if outline.is_empty() {
        return Headings::default();
    }
    let start = outline.partition_point(|entry| entry.page < page);
    let end = outline.partition_point(|entry| entry.page <= page);
    let here = &outline[start..end];
    let previous = outline[..start].last().map(|entry| entry.title.as_str());
    let mut matches = Vec::new();
    // Two parents may have identically named children on one page.
    let mut names: HashMap<String, VecDeque<&Bookmark>> = HashMap::new();
    for entry in here {
        names
            .entry(normalized(&entry.title))
            .or_default()
            .push_back(entry);
    }
    let mut offset = 0;
    for line in body.lines() {
        if matches.len() == here.len() {
            break;
        }
        if line.len() <= 1024 {
            let key = normalized(marked_heading(line).unwrap_or(line));
            if let Some(name) = names.get_mut(&key).and_then(VecDeque::pop_front) {
                matches.push((offset, name));
            }
        }
        offset += line.len() + 1;
    }
    let unresolved = !here.is_empty() && matches.is_empty();
    let fallback = body.lines().next().and_then(marked_heading).or_else(|| {
        if unresolved {
            here.first().map(|entry| entry.title.as_str())
        } else {
            previous
        }
    });
    Headings {
        anchors: matches,
        fallback,
        unresolved,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repeated_headings_keep_their_parent_and_page() {
        let entries = ["第一章", "第二章"].map(|parent| Bookmark {
            page: 1,
            end: 1,
            title: "练习".into(),
            parents: parent.into(),
        });
        let headings = titles(&entries, 1, "## 练习 ##\n甲\n## 练习 ##\n乙");
        assert_eq!(headings.anchors.len(), 2);
        assert_eq!(headings.anchors[0].1.parents, "第一章");
        assert_eq!(headings.anchors[1].1.parents, "第二章");
        assert_eq!(
            feedlearn_core::pdf::page_span("PDF · 第 1–2 页 · 章节 / 第一章 / 基础"),
            Some((1, 2))
        );
    }
}
