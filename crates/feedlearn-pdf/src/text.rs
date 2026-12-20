use super::STREAM_LIMIT;
use lopdf::{Document, Encoding, Object, ObjectId, content::Content};
use std::{
    collections::BTreeMap,
    sync::atomic::{AtomicBool, Ordering},
};

#[derive(Default)]
struct Line {
    text: String,
    point: Option<(f32, f32)>,
}

fn show(encoding: &Encoding<'_>, obj: &Object, line: &mut String) -> Result<(), ()> {
    let values = match obj {
        Object::Array(values) => values.as_slice(),
        _ => std::slice::from_ref(obj),
    };
    for value in values {
        if let Object::String(bytes, _) = value {
            encoding.write_to_string(bytes, line).map_err(|_| ())?;
        } else if value.as_float().is_ok_and(|offset| offset < -150.) && !line.ends_with(' ') {
            line.push(' ');
        }
        if line.len() > super::TEXT_LIMIT {
            return Err(());
        }
    }
    Ok(())
}

pub(super) fn page(
    doc: &Document,
    id: ObjectId,
    cancel: &AtomicBool,
) -> Result<(String, bool), ()> {
    let bytes = doc
        .get_page_content_with_limit(id, STREAM_LIMIT)
        .map_err(|_| ())?;
    let content = Content::decode(&bytes).map_err(|_| ())?;
    let fonts = doc.get_page_fonts(id).map_err(|_| ())?;
    let mut encodings = BTreeMap::new();
    let mut font = None;
    let mut stack = Vec::new();
    let mut lines = vec![];
    let mut line = Line::default();
    let mut size = 0;
    for op in &content.operations {
        if cancel.load(Ordering::Relaxed) {
            return Err(());
        }
        let args = &op.operands;
        let point = |n: usize| -> Option<(f32, f32)> {
            Some((
                args.get(n)?.as_float().ok()?,
                args.get(n + 1)?.as_float().ok()?,
            ))
        };
        let operator = op.operator.as_str();
        let new_line = match operator {
            "Td" | "TD" => point(0).is_some_and(|(_, dy)| dy.abs() > 0.5),
            "Tm" => match (line.point, point(4)) {
                (Some((x, y)), Some((a, b))) => (y - b).abs() > 0.5 || (a - x).abs() > 140.,
                _ => true,
            },
            "BT" | "ET" | "T*" | "'" | "\"" => true,
            _ => false,
        };
        if new_line {
            if !line.text.trim().is_empty() {
                if lines.len() >= 100_000 {
                    return Err(());
                }
                lines.push(std::mem::take(&mut line));
            } else {
                line = Line::default();
            }
        }
        match operator {
            "q" => stack.push(font),
            "Q" => font = stack.pop().unwrap_or(None),
            "Tm" => line.point = point(4),
            "Tf" => font = args.first().and_then(|o| o.as_name().ok()),
            "Tj" | "TJ" | "'" | "\"" => {
                let name = font.ok_or(())?;
                let enc = match encodings.entry(name) {
                    std::collections::btree_map::Entry::Occupied(e) => e.into_mut(),
                    std::collections::btree_map::Entry::Vacant(e) => {
                        let dict = fonts.get(name).ok_or(())?;
                        e.insert(
                            dict.get_font_encoding_with_limit(doc, STREAM_LIMIT)
                                .map_err(|_| ())?,
                        )
                    }
                };
                let before = line.text.len();
                show(enc, args.last().ok_or(())?, &mut line.text)?;
                size += line.text.len() - before;
                if size > super::TEXT_LIMIT {
                    return Err(());
                }
            }
            _ => {}
        }
    }
    if !line.text.trim().is_empty() {
        lines.push(line);
    }
    let columns = order_columns(&mut lines);
    let text = lines
        .iter()
        .map(|l| l.text.trim())
        .collect::<Vec<_>>()
        .join("\n");
    let bad = text
        .chars()
        .filter(|c| {
            *c == '\u{fffd}'
                || (c.is_control() && !c.is_whitespace())
                || ('\u{e000}'..='\u{f8ff}').contains(c)
        })
        .count();
    if text.contains('\0') || bad > 0 && bad * 20 >= text.chars().count() {
        return Err(());
    }
    Ok((text, columns))
}

// Only reorder simple paired rows with two stable origins and a wide gutter.
// Uncertain layouts retain the PDF drawing order for inspection in the preview.
fn order_columns(lines: &mut [Line]) -> bool {
    if lines.len() < 4 || !lines.len().is_multiple_of(2) {
        return false;
    }
    let (Some((left, _)), Some((right, _))) = (lines[0].point, lines[1].point) else {
        return false;
    };
    if right - left < 140. {
        return false;
    }
    let mut last = f32::INFINITY;
    for pair in lines.as_chunks::<2>().0 {
        let (Some((x, y)), Some((a, b))) = (pair[0].point, pair[1].point) else {
            return false;
        };
        if (left - x).abs() > 12. || (right - a).abs() > 12. || (y - b).abs() > 2. || y >= last {
            return false;
        }
        last = y;
    }
    lines.sort_by_key(|l| l.point.is_some_and(|(x, _)| x > left + 70.));
    true
}
