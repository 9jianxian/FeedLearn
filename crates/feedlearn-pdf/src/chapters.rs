use lopdf::{Document, Object, ObjectId, decode_text_string};
use std::collections::{HashMap, HashSet};

/// Follow local page references only. Bound traversal even for cyclic outlines.
pub(super) fn outline(doc: &Document, ids: &[ObjectId]) -> Vec<(usize, usize, String)> {
    let Ok(root) = doc
        .catalog()
        .and_then(|c| doc.get_dict_in_dict(c, b"Outlines"))
    else {
        return vec![];
    };
    let page_map: HashMap<_, _> = ids.iter().enumerate().map(|(i, id)| (*id, i + 1)).collect();
    let mut seen = HashSet::new();
    let mut entries = vec![];
    let mut todo = vec![(root, 0usize)];
    while let Some((parent, depth)) = todo.pop() {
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
            if depth < 24 && node.has(b"First") {
                todo.push((node, depth + 1))
            }
            let Ok(title) = node.get(b"Title").and_then(decode_text_string) else {
                continue;
            };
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
            let title: String = title
                .trim()
                .chars()
                .filter(|c| !c.is_control())
                .take(100)
                .collect();
            if !title.is_empty() {
                entries.push((*page, depth, title))
            }
        }
    }
    entries.sort_by_key(|e| (e.0, e.1));
    // The next bookmark of equal or shallower depth ends this chapter.
    let mut next = [ids.len() + 1; 25];
    for (start, level, _) in entries.iter_mut().rev() {
        let depth = *level;
        *level = next[..=depth]
            .iter()
            .copied()
            .min()
            .unwrap()
            .saturating_sub(1)
            .max(*start);
        next[depth] = *start;
    }
    entries
}

pub(super) fn marked_heading(line: &str) -> Option<&str> {
    line.strip_prefix("# ")
        .and_then(|s| s.strip_suffix(" #"))
        .or_else(|| line.strip_prefix("## ").and_then(|s| s.strip_suffix(" ##")))
}

fn normalized(title: &str) -> String {
    title.chars().filter(|c| !c.is_whitespace()).collect()
}

// A bookmark destination gives a physical page, not necessarily its first line.
// Keep byte offsets in the original text so title changes never recut cards.
pub(super) fn titles<'a>(
    outline: &'a [(usize, usize, String)],
    page: usize,
    body: &'a str,
) -> Vec<(usize, &'a str)> {
    if outline.is_empty() {
        return Vec::new();
    }
    let start = outline.partition_point(|entry| entry.0 < page);
    let end = outline.partition_point(|entry| entry.0 <= page);
    let here = &outline[start..end];
    let previous = outline[..start].last().map(|entry| entry.2.as_str());
    let mut matches = Vec::new();
    let mut names: HashMap<_, _> = here
        .iter()
        .map(|(_, _, title)| (normalized(title), title.as_str()))
        .collect();
    let mut offset = 0;
    for line in body.lines() {
        if names.is_empty() {
            break;
        }
        if line.len() <= 1024 {
            let key = normalized(marked_heading(line).unwrap_or(line));
            if let Some(name) = names.remove(&key) {
                matches.push((offset, name));
            }
        }
        offset += line.len() + 1;
    }
    if matches.first().is_none_or(|(offset, _)| *offset > 0) {
        let first_heading = body.lines().next().and_then(marked_heading);
        // If the next heading is lower down, the top still belongs to the
        // preceding chapter, including when extracting just this page.
        let fallback = if matches.is_empty() {
            here.first().map(|entry| entry.2.as_str()).or(previous)
        } else {
            previous
        };
        if let Some(name) = first_heading.or(fallback) {
            matches.insert(0, (0, name));
        }
    }
    matches
}
