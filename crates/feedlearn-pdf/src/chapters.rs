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
