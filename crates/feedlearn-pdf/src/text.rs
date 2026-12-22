use super::STREAM_LIMIT;
use lopdf::{Document, Encoding, Object, ObjectId, content::Content};
use std::{
    collections::BTreeMap,
    sync::atomic::{AtomicBool, Ordering},
};

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Layout {
    Reading,
    Grid,
    Previous,
    DrawingOrder,
    Compact,
    Spaced,
}

#[derive(Default)]
struct Line {
    text: String,
    point: Option<(f32, f32)>,
    height: f32,
    mono: bool,
    bold: bool,
    blank_before: usize,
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
        if line.len() > STREAM_LIMIT {
            return Err(());
        }
    }
    Ok(())
}

pub(super) fn page(
    doc: &Document,
    id: ObjectId,
    cancel: &AtomicBool,
    layout: Layout,
) -> Result<(String, bool), ()> {
    inspect(doc, id, cancel, layout, None)
}

pub(super) fn inspect(
    doc: &Document,
    id: ObjectId,
    cancel: &AtomicBool,
    layout: Layout,
    regions: Option<&mut Vec<(usize, [f32; 4])>>,
) -> Result<(String, bool), ()> {
    let reading = matches!(layout, Layout::Reading | Layout::Grid | Layout::Previous);
    let legacy = layout == Layout::DrawingOrder;
    let mut advances = 0usize;
    let bytes = doc
        .get_page_content_with_limit(id, STREAM_LIMIT)
        .map_err(|_| ())?;
    let content = Content::decode(&bytes).map_err(|_| ())?;
    let fonts = doc.get_page_fonts(id).map_err(|_| ())?;
    let mut encodings = BTreeMap::new();
    let mut font = None;
    let mut stack = Vec::new();
    let mut matrix = (1f32, 1f32, 0f32, 0f32);
    let mut position = None;
    let mut scale = (1f32, 1f32);
    let mut leading = 0f32;
    let mut font_size = 0f32;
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
        match operator {
            "T*" | "'" | "\"" => advances += 1,
            "BT" | "ET" | "Tm" | "Td" | "TD" => advances = 0,
            _ => {}
        }
        let new_line = match operator {
            "Tm" if !legacy => true,
            "Td" | "TD" => {
                point(0).is_some_and(|(dx, dy)| dy.abs() > 0.5 || (reading && dx.abs() > 0.5))
            }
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
            "q" => stack.push((font, font_size, matrix, leading)),
            "Q" => {
                if let Some(state) = stack.pop() {
                    (font, font_size, matrix, leading) = state;
                }
            }
            "cm" => {
                let ((a, b), (c, d), (x, y)) = (
                    point(0).ok_or(())?,
                    point(2).ok_or(())?,
                    point(4).ok_or(())?,
                );
                let (sx, sy, tx, ty) = matrix;
                matrix = if b != 0. || c != 0. {
                    (0., 0., 0., 0.)
                } else {
                    (sx * a, sy * d, tx + sx * x, ty + sy * y)
                };
            }
            "BT" => {
                position = None;
                scale = (1., 1.);
            }
            "Tm" => {
                if legacy {
                    line.point = point(4);
                }
                let ((a, b), (c, d)) = (point(0).ok_or(())?, point(2).ok_or(())?);
                scale = if b != 0. || c != 0. { (0., 0.) } else { (a, d) };
                position = point(4);
            }
            "TL" => leading = args.first().and_then(|v| v.as_float().ok()).unwrap_or(0.),
            "Td" | "TD" => {
                let (dx, dy) = point(0).ok_or(())?;
                let (x, y) = position.unwrap_or((0., 0.));
                position = Some((x + scale.0 * dx, y + scale.1 * dy));
                if operator == "TD" {
                    leading = -dy;
                }
            }
            "T*" => position = advance(position, leading * scale.1),
            "Tf" => {
                font = args.first().and_then(|o| o.as_name().ok());
                font_size = args.get(1).and_then(|o| o.as_float().ok()).unwrap_or(0.);
            }
            "Tj" | "TJ" | "'" | "\"" => {
                let name = font.ok_or(())?;
                if !legacy && line.text.is_empty() {
                    if matches!(operator, "'" | "\"") {
                        position = advance(position, leading * scale.1);
                    }
                    let (sx, sy, tx, ty) = matrix;
                    line.height = (font_size * scale.1 * sy).abs();
                    line.point =
                        position
                            .map(|(x, y)| (tx + sx * x, ty + sy * y))
                            .filter(|(x, y)| {
                                x.is_finite()
                                    && y.is_finite()
                                    && sx > 0.
                                    && scale.0 > 0.
                                    && (0.1..=1000.).contains(&line.height)
                            });
                    if let Some(base) = fonts
                        .get(name)
                        .and_then(|f| f.get(b"BaseFont").ok())
                        .and_then(|v| v.as_name().ok())
                    {
                        let family = String::from_utf8_lossy(base).to_ascii_lowercase();
                        line.mono = ["mono", "courier", "consol", "menlo", "fixedsys"]
                            .iter()
                            .any(|s| family.contains(s));
                        line.bold = family.contains("bold");
                    }
                }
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
                if !line.text[before..].trim().is_empty() {
                    line.blank_before = line.blank_before.max(advances.saturating_sub(1).min(3));
                    advances = 0;
                }
                size += line.text.len() - before;
                if size > STREAM_LIMIT {
                    return Err(());
                }
            }
            _ => {}
        }
    }
    if !line.text.trim().is_empty() {
        lines.push(line);
    }
    if !legacy {
        lines = visual_rows(
            lines,
            reading,
            matches!(layout, Layout::Reading | Layout::Grid),
        );
        if reading {
            lines = table_rows(lines);
        }
    }
    let columns = order_columns(&mut lines);
    if layout == Layout::Reading && !columns {
        code_indents(&mut lines);
    }
    if !legacy {
        style_rows(&mut lines, reading && !columns);
    }
    let mut text = String::new();
    let mut anchors = Vec::new();
    for (i, line) in lines.iter().enumerate() {
        if i > 0 {
            let blanks = if line.text.contains('\t') && lines[i - 1].text.contains('\t') {
                0
            } else if reading || layout == Layout::Spaced {
                line.blank_before
                    .max(if columns { 0 } else { geometric_gap(&lines, i) })
            } else {
                0
            };
            for _ in 0..=blanks {
                text.push('\n');
            }
        }
        if regions.is_some()
            && let Some((x, y)) = line.point
        {
            anchors.push((text.len(), x, y));
        }
        text.push_str(if !legacy && (line.mono || line.text.starts_with('　')) {
            line.text.trim_end()
        } else {
            line.text.trim()
        });
    }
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
    if let Some(out) = regions {
        *out = super::figures::regions(doc, id, &content, &anchors, text.len(), columns);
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

// PDF exporters often leave only a gap between baselines. Compare with
// nearby ordinary lines of comparable size, avoiding headings and column resets.
fn baseline_step(a: &Line, b: &Line) -> Option<f32> {
    let dy = a.point?.1 - b.point?.1;
    if (a.point?.0 - b.point?.0).abs() > 6. * a.height.max(b.height) {
        return None;
    }
    let height = a.height.max(b.height);
    if dy <= 0. || height > 1.18 * a.height.min(b.height) {
        return None;
    }
    Some(dy / height)
}

fn geometric_gap(lines: &[Line], i: usize) -> usize {
    let Some(step) = baseline_step(&lines[i - 1], &lines[i]) else {
        return 0;
    };
    if !(1.85..=7.).contains(&step) {
        return 0;
    }
    let nearby = &lines[i.saturating_sub(5)..(i + 5).min(lines.len())];
    let mut ordinary: Vec<_> = nearby
        .windows(2)
        .filter_map(|pair| baseline_step(&pair[0], &pair[1]))
        .filter(|n| (0.9..=2.1).contains(n))
        .collect();
    ordinary.sort_by(f32::total_cmp);
    let pitch = ordinary
        .get(ordinary.len().saturating_sub(1) / 2)
        .copied()
        .unwrap_or(1.4);
    let ratio = step / pitch;
    if ratio < 1.75 {
        return 0;
    }
    (ratio.round() as usize).saturating_sub(1).min(3)
}

fn advance(point: Option<(f32, f32)>, distance: f32) -> Option<(f32, f32)> {
    if distance == 0. {
        None
    } else {
        point.map(|(x, y)| (x, y - distance))
    }
}

// PDF writers often position the first glyph instead of emitting spaces.
// Preserve the left edge of each code block independently. A wrapped line
// may use a proportional fallback font and start back at the margin.
fn code_indents(rows: &mut [Line]) {
    fn marker(text: &str) -> Option<char> {
        let mut chars = text.trim().chars();
        let mark = chars.next()?;
        if !matches!(mark, '\'' | '’' | '‘' | '"' | '“' | '”' | '`' | '~')
            || chars.next() != Some(mark)
            || chars.next() != Some(mark)
            || !chars.all(|ch| {
                ch == mark || ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-' | '+' | '.')
            })
        {
            return None;
        }
        Some(match mark {
            '’' | '‘' => '\'',
            '“' | '”' => '"',
            other => other,
        })
    }
    let mut i = 0;
    while i < rows.len() {
        let row = &rows[i];
        let Some((left, _)) = row.point else {
            i += 1;
            continue;
        };
        let fence = marker(&row.text);
        if !row.mono && fence.is_none() {
            i += 1;
            continue;
        }
        let size = row.height;
        let mut end = i + 1;
        while end < rows.len() {
            let next = &rows[end];
            let Some((x, y)) = next.point else {
                break;
            };
            let gap = rows[end - 1].point.unwrap().1 - y;
            if gap <= 0.
                || gap > size * 5.
                || (next.height / size - 1.).abs() > 0.22
                || next.text.contains('\t')
                || (x - left).abs() > size * 24.
            {
                break;
            }
            let close = marker(&next.text);
            if fence.is_none() && (!next.mono || close.is_some()) {
                break;
            }
            end += 1;
            if fence.is_some() && close == fence {
                break;
            }
        }
        // A lone closing marker at the top of a continuation page must
        // not turn the following ordinary paragraphs into code.
        if fence.is_some() && end > i + 1 && marker(&rows[end - 1].text) != fence {
            end = i + 1 + rows[i + 1..end].iter().take_while(|r| r.mono).count();
        }
        if end > i + 1 {
            let group = &mut rows[i..end];
            let margin = group
                .iter()
                .map(|r| r.point.unwrap().0)
                .fold(left, f32::min);
            for line in group {
                let offset = ((line.point.unwrap().0 - margin) / (size * 0.6)).round() as usize;
                if offset > 0 {
                    line.text.insert_str(0, &" ".repeat(offset.min(48)));
                }
                line.mono = true;
            }
        }
        i = end;
    }
}

fn display_cells(s: &str) -> usize {
    s.chars().map(|ch| if ch.is_ascii() { 1 } else { 2 }).sum()
}

fn code_row(runs: &[Line], start: usize, end: usize, previous: Option<&Line>) -> bool {
    let row = &runs[start..end];
    let unit = row[0].height;
    let (x, y) = row[0].point.unwrap();
    // Preserve the wide gutter between independent columns. Ignore ordinary
    // adjacent glyph runs without a substantial gap.
    if (row.len() == 2 && row[1].point.unwrap().0 - x >= 140.)
        || !row.windows(2).any(|pair| {
            let gap = pair[1].point.unwrap().0 - pair[0].point.unwrap().0;
            gap > unit * (display_cells(&pair[0].text) as f32 * 0.6 + 1.1)
        })
    {
        return false;
    }
    if row.iter().any(|l| l.mono) {
        return true;
    }
    let near = &runs[end..(end + 16).min(runs.len())];
    row.len() >= 3
        && near.iter().chain(previous).any(|l| {
            let (a, b) = l.point.unwrap();
            l.mono && (b - y).abs() <= 2.2 * unit && (a - x).abs() <= unit
        })
}

// Several fonts often draw on one baseline. Keep unpositioned or rotated
// pages in drawing order rather than guessing a horizontal reading order.
fn visual_rows(mut runs: Vec<Line>, reading: bool, code_grid: bool) -> Vec<Line> {
    if runs.iter().any(|r| r.point.is_none()) {
        return runs;
    }
    runs.sort_by(|a, b| b.point.unwrap().1.total_cmp(&a.point.unwrap().1));
    let mut rows: Vec<Line> = Vec::new();
    let mut start = 0;
    while start < runs.len() {
        let y = runs[start].point.unwrap().1;
        let tolerance = (runs[start].height * 0.15).clamp(0.5, 3.);
        let mut end = start + 1;
        while end < runs.len() && (runs[end].point.unwrap().1 - y).abs() <= tolerance {
            end += 1;
        }
        runs[start..end].sort_by(|a, b| a.point.unwrap().0.total_cmp(&b.point.unwrap().0));
        // A tab stop in a code sample often produces a separate text object.
        // Keep CJK fallback headers if adjacent code shares their column starts.
        if code_grid && end - start >= 2 && code_row(&runs, start, end, rows.last()) {
            let mut row = std::mem::take(&mut runs[start]);
            row.mono = true;
            let origin = row.point.unwrap().0;
            let mut cells = display_cells(&row.text);
            for part in &runs[start + 1..end] {
                let column =
                    ((part.point.unwrap().0 - origin) / (row.height * 0.6)).round() as usize;
                let padding = column.saturating_sub(cells).min(64);
                row.text.extend(std::iter::repeat_n(' ', padding));
                row.text.push_str(&part.text);
                cells += padding + display_cells(&part.text);
            }
            rows.push(row);
            start = end;
            continue;
        }
        let mut right = f32::NEG_INFINITY;
        for part in &mut runs[start..end] {
            let x = part.point.unwrap().0;
            let gap = x - right;
            let width = part
                .text
                .chars()
                .map(|c| if c.is_ascii() { 0.55 } else { 1. })
                .sum::<f32>()
                * part.height;
            if gap > part.height * (if reading { 1.65 } else { 2.5 }) {
                rows.push(std::mem::take(part));
            } else if let Some(row) = rows.last_mut() {
                if gap > part.height * (if reading { 0.14 } else { 0.22 })
                    && !row.text.ends_with(' ')
                    && !part.text.starts_with(' ')
                {
                    row.text.push(' ');
                }
                row.text.push_str(&part.text);
                row.height = row.height.max(part.height);
                row.bold |= part.bold;
                row.mono |= part.mono;
            }
            right = x + width;
        }
        start = end;
    }
    rows
}

// Aligned text columns with repeated cell origins. Leave an ambiguous pair
// of newspaper columns to order_columns. Tabs stay inert in storage.
fn table_rows(lines: Vec<Line>) -> Vec<Line> {
    if lines.iter().any(|l| l.point.is_none()) {
        return lines;
    }
    let mut groups = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let y = lines[i].point.unwrap().1;
        let start = i;
        while i < lines.len() && (lines[i].point.unwrap().1 - y).abs() <= 1.5 {
            i += 1;
        }
        groups.push(start..i);
    }
    let mut table = vec![false; groups.len()];
    let mut start = 0;
    while start < groups.len() {
        let first = &lines[groups[start].clone()];
        let mut end = start + 1;
        if (2..=12).contains(&first.len()) && !first.iter().any(|l| l.mono) {
            while end < groups.len() {
                let row = &lines[groups[end].clone()];
                if row.len() != first.len()
                    || row.iter().zip(first).any(|(a, b)| {
                        a.mono || (a.point.unwrap().0 - b.point.unwrap().0).abs() > 6.
                    })
                    || lines[groups[end - 1].start].point.unwrap().1 - row[0].point.unwrap().1
                        > row[0].height * 4.
                {
                    break;
                }
                end += 1;
            }
            if end - start >= 2
                && (first.len() >= 3
                    || end - start >= 3
                    || first[0].bold
                    || first[1].point.unwrap().0 - first[0].point.unwrap().0 < 140.)
            {
                table[start..end].fill(true);
            }
        }
        start = end;
    }
    let mut iter = lines.into_iter();
    let mut out = Vec::new();
    for (group, is_table) in groups.into_iter().zip(table) {
        let mut parts = iter.by_ref().take(group.len());
        if !is_table {
            out.extend(parts);
            continue;
        }
        let mut row = parts.next().unwrap();
        for part in parts {
            row.text.push('\t');
            row.text.push_str(part.text.trim());
        }
        out.push(row);
    }
    out
}

fn style_rows(rows: &mut [Line], reading: bool) {
    let mut base = rows
        .iter()
        .filter(|r| r.point.is_some() && !r.bold)
        .map(|r| r.height)
        .filter(|v| *v >= 5.)
        .reduce(f32::min)
        .unwrap_or(0.);
    // Small page numbers and footnotes must not set the body font size.
    if reading {
        let mut sizes = rows
            .iter()
            .filter(|l| l.point.is_some() && !l.bold && !l.mono && l.height >= 5.)
            .map(|l| (l.height, l.text.chars().count().min(100)))
            .collect::<Vec<_>>();
        sizes.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut weight = sizes.iter().map(|s| s.1).sum::<usize>() / 2;
        if sizes.len() >= 4 {
            for (height, len) in sizes {
                if weight < len {
                    base = height;
                    break;
                }
                weight -= len;
            }
        }
    }
    let margin = rows
        .iter()
        .filter(|l| !l.mono && (l.height - base).abs() < base * 0.15)
        .filter_map(|l| l.point.map(|p| p.0))
        .reduce(f32::min);
    for row in rows {
        if row.point.is_none() {
            continue;
        }
        if reading && row.text.contains('\t') {
            continue;
        }
        if row.mono {
            row.text.insert_str(0, "    ");
        } else if row.text.chars().take(101).count() <= 100 && base > 0. {
            if row.height >= base * 1.85 {
                row.text.insert_str(0, "# ");
                row.text.push_str(" #");
            } else if row.height >= base * 1.3 || row.bold && row.height >= base * 1.08 {
                row.text.insert_str(0, "## ");
                row.text.push_str(" ##");
            }
        }
        if reading
            && !row.mono
            && (row.height - base).abs() < base * 0.15
            && let Some(left) = margin
            && (1.25..=2.85).contains(&((row.point.unwrap().0 - left) / base))
            && !row.text.starts_with('#')
            && !row.text.starts_with('　')
        {
            row.text.insert_str(0, "　　");
        }
    }
}
