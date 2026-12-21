//! Locate actually painted image objects. Keep text and image coordinates in PDF
//! user space until ordering, then convert the crop to the rotated visible page.
use super::STREAM_LIMIT;
use lopdf::{Dictionary, Document, Object, ObjectId, content::Content};

#[derive(Clone, Debug)]
pub struct Region {
    pub section: usize,
    pub anchor: usize,
    pub page: usize,
    pub rect: [f32; 4],
}

type Matrix = [f32; 6];
type Box4 = [f32; 4];
const UNIT: Matrix = [1., 0., 0., 1., 0., 0.];

fn array<const N: usize>(args: &[Object]) -> Option<[f32; N]> {
    let mut out = [0.; N];
    for (i, v) in out.iter_mut().enumerate() {
        *v = args.get(i)?.as_float().ok()?;
        if !v.is_finite() {
            return None;
        }
    }
    Some(out)
}
fn concat([a, b, c, d, e, f]: Matrix, [x, y, u, v, t, s]: Matrix) -> Matrix {
    [
        a * x + c * y,
        b * x + d * y,
        a * u + c * v,
        b * u + d * v,
        a * t + c * s + e,
        b * t + d * s + f,
    ]
}
fn bounds([a, b, c, d, e, f]: Matrix, [l, t, r, s]: Box4) -> Box4 {
    let mut out = [
        f32::INFINITY,
        f32::INFINITY,
        f32::NEG_INFINITY,
        f32::NEG_INFINITY,
    ];
    for (x, y) in [(l, t), (r, s), (l, s), (r, t)] {
        let (x, y) = (a * x + c * y + e, b * x + d * y + f);
        out = [out[0].min(x), out[1].min(y), out[2].max(x), out[3].max(y)];
    }
    out
}
fn intersect(a: Box4, b: Box4) -> Box4 {
    [
        a[0].max(b[0]),
        a[1].max(b[1]),
        a[2].min(b[2]),
        a[3].min(b[3]),
    ]
}
fn lookup<'a>(doc: &'a Document, d: &'a Dictionary, key: &[u8]) -> Option<&'a Object> {
    doc.dereference(d.get(key).ok()?).ok().map(|v| v.1)
}
fn property<'a>(doc: &'a Document, id: ObjectId, key: &[u8]) -> Option<&'a Object> {
    let mut d = doc.get_dictionary(id).ok()?;
    for _ in 0..32 {
        if let Some(value) = lookup(doc, d, key) {
            return Some(value);
        }
        d = lookup(doc, d, b"Parent")?.as_dict().ok()?;
    }
    None
}

struct Walker<'a> {
    doc: &'a Document,
    found: Vec<Box4>,
    budget: usize,
    forms: usize,
}
impl Walker<'_> {
    fn walk(
        &mut self,
        content: &Content,
        resources: Option<&Dictionary>,
        mut matrix: Matrix,
        mut clip: Box4,
        depth: usize,
    ) {
        let mut stack = vec![];
        let mut path = None;
        for op in &content.operations {
            if self.found.len() >= 256 || self.budget == 0 {
                return;
            }
            self.budget -= 1;
            let args = &op.operands;
            match op.operator.as_str() {
                "q" => stack.push((matrix, clip)),
                "Q" => {
                    if let Some(v) = stack.pop() {
                        (matrix, clip) = v;
                    }
                }
                "cm" => {
                    if let Some(m) = array(args) {
                        matrix = concat(matrix, m)
                    }
                }
                "re" => {
                    if let Some([x, y, w, h]) = array(args) {
                        path = Some(bounds(matrix, [x, y, x + w, y + h]))
                    }
                }
                "W" | "W*" => {
                    if let Some(b) = path {
                        clip = intersect(clip, b)
                    }
                }
                "n" | "S" | "f" | "f*" | "m" => path = None,
                "Do" | "BI" => {
                    let stream = args.first().and_then(|arg| {
                        lookup(self.doc, resources?, b"XObject")
                            .and_then(|x| lookup(self.doc, x.as_dict().ok()?, arg.as_name().ok()?))?
                            .as_stream()
                            .ok()
                    });
                    if let Some(s) = stream
                        && s.dict
                            .get(b"Subtype")
                            .and_then(Object::as_name)
                            .is_ok_and(|v| v == b"Form")
                    {
                        if depth >= 6 || self.forms == 0 {
                            continue;
                        }
                        self.forms -= 1;
                        let m = s
                            .dict
                            .get(b"Matrix")
                            .ok()
                            .and_then(|v| array(v.as_array().ok()?))
                            .unwrap_or(UNIT);
                        let m = concat(matrix, m);
                        let area = s
                            .dict
                            .get(b"BBox")
                            .ok()
                            .and_then(|v| array(v.as_array().ok()?))
                            .map_or(clip, |b| intersect(clip, bounds(m, b)));
                        let child = lookup(self.doc, &s.dict, b"Resources")
                            .and_then(|o| o.as_dict().ok())
                            .or(resources);
                        if let Ok(bytes) = s.get_plain_content_with_limit(STREAM_LIMIT)
                            && let Ok(inner) = Content::decode(&bytes)
                        {
                            let before = self.found.len();
                            self.walk(&inner, child, m, area, depth + 1);
                            if before == self.found.len()
                                && inner
                                    .operations
                                    .iter()
                                    .filter(|op| matches!(op.operator.as_str(), "l" | "c"))
                                    .count()
                                    >= 6
                                && !inner.operations.iter().any(|op| op.operator == "BT")
                            {
                                self.found.push(area);
                            }
                        }
                    } else if op.operator == "BI"
                        || stream.is_some_and(|s| {
                            s.dict
                                .get(b"Subtype")
                                .and_then(Object::as_name)
                                .is_ok_and(|v| v == b"Image")
                        })
                    {
                        self.found
                            .push(intersect(clip, bounds(matrix, [0., 0., 1., 1.])));
                    }
                }
                _ => {}
            }
        }
    }
}

pub(super) fn regions(
    doc: &Document,
    id: ObjectId,
    content: &Content,
    lines: &[(usize, f32, f32)],
    len: usize,
    columns: bool,
) -> Vec<(usize, Box4)> {
    let get = |k: &[u8]| property(doc, id, k).and_then(|o| array::<4>(o.as_array().ok()?));
    let Some(media) = get(b"MediaBox") else {
        return vec![];
    };
    let area = get(b"CropBox").map_or(media, |crop| intersect(media, crop));
    let [left, bottom, right, top] = area;
    let (w, h) = (right - left, top - bottom);
    if w <= 0. || h <= 0. {
        return vec![];
    }
    let rotate = property(doc, id, b"Rotate")
        .and_then(|v| v.as_i64().ok())
        .unwrap_or(0)
        .rem_euclid(360);
    let mut worker = Walker {
        doc,
        found: vec![],
        budget: 400_000,
        forms: 48,
    };
    worker.walk(
        content,
        property(doc, id, b"Resources").and_then(|o| o.as_dict().ok()),
        UNIT,
        area,
        0,
    );
    worker
        .found
        .sort_by(|a, b| b[3].total_cmp(&a[3]).then(a[0].total_cmp(&b[0])));
    let mut merged: Vec<Box4> = vec![];
    for [x, y, r, t] in worker.found {
        if ![x, y, r, t].iter().all(|v| v.is_finite()) || r - x < 4. || t - y < 4. {
            continue;
        }
        if let Some(b) = merged.last_mut() {
            if *b == [x, y, r, t] {
                continue;
            }
            if (b[0] - x).abs() < 1. && (b[2] - r).abs() < 1. && (t - b[1]).abs() < 1. {
                b[1] = y;
                continue;
            }
            if (b[1] - y).abs() < 1. && (b[3] - t).abs() < 1. && (x - b[2]).abs() < 1. {
                b[2] = r;
                continue;
            }
        }
        merged.push([x, y, r, t]);
    }
    let mut result = vec![];
    for [x, y, r, t] in merged {
        if r - x < 12. || t - y < 12. || (len != 0 && (r - x) * (t - y) > 0.92 * w * h) {
            continue;
        }
        let mid = left + w / 2.;
        let anchor = lines
            .iter()
            .find(|(_, lx, ly)| {
                *ly < (y + t) / 2. && (!columns || (*lx > mid) == ((x + r) / 2. > mid))
            })
            .map_or(len, |v| v.0);
        let (x, y, a, b) = ((x - left) / w, (top - t) / h, (r - x) / w, (t - y) / h);
        let rect = match rotate {
            90 => [1. - y - b, x, b, a],
            180 => [1. - x - a, 1. - y - b, a, b],
            270 => [y, 1. - x - a, b, a],
            _ => [x, y, a, b],
        };
        result.push((anchor, rect));
    }
    result.sort_by_key(|v| v.0);
    result
}
