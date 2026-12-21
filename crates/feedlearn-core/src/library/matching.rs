//! Resolve exact live cards first. For remaining sections, overlapping evidence
//! forms a single decision group, never a first-come-first-served assignment.
use super::{
    ChangeKind, Decision, Error, OldCard, PlannedGroup, PlannedImport, PlannedItem, Result,
    ReviewCounts, Section, matched,
};
use std::collections::{HashMap, VecDeque};

#[derive(Hash, Eq, PartialEq)]
enum Key<'a> {
    Body(&'a str),
    Heading(&'a str, &'a str),
}

#[derive(Default)]
struct Bucket {
    old: Vec<usize>,
    new: Vec<usize>,
}

fn exact(card: &OldCard, section: &Section) -> bool {
    card.title == section.title && card.trail == section.trail && card.body == section.body
}

// A shared heading or body is a single bucket. Visit each bucket once, even
// when thousands of new sections match thousands of old cards.
fn components(
    old: &[OldCard],
    sections: &[Section],
    taken: &[bool],
    items: &[PlannedItem],
) -> Vec<Bucket> {
    let mut keys: HashMap<Key<'_>, Bucket> = HashMap::new();
    for (i, c) in old.iter().enumerate().filter(|(i, _)| !taken[*i]) {
        for k in [Key::Body(&c.body), Key::Heading(&c.trail, &c.title)] {
            keys.entry(k).or_default().old.push(i);
        }
    }
    for (i, s) in sections
        .iter()
        .enumerate()
        .filter(|(i, _)| items[*i].old.is_none())
    {
        for k in [Key::Body(&s.body), Key::Heading(&s.trail, &s.title)] {
            if let Some(bucket) = keys.get_mut(&k) {
                bucket.new.push(i);
            }
        }
    }
    keys.retain(|_, b| !b.new.is_empty());
    let mut new_group = vec![None; sections.len()];
    let mut old_group = vec![None; old.len()];
    let mut groups = Vec::new();
    for start in 0..sections.len() {
        if items[start].old.is_some() || new_group[start].is_some() {
            continue;
        }
        let g = groups.len();
        let mut queue = vec![(false, start)];
        new_group[start] = Some(g);
        let mut connected = false;
        while let Some((is_old, i)) = queue.pop() {
            let (body, trail, title) = if is_old {
                let c = &old[i];
                (&c.body, &c.trail, &c.title)
            } else {
                let s = &sections[i];
                (&s.body, &s.trail, &s.title)
            };
            for k in [Key::Body(body), Key::Heading(trail, title)] {
                let Some(bucket) = keys.remove(&k) else {
                    continue;
                };
                connected = true;
                for j in bucket.old {
                    if old_group[j].replace(g).is_none() {
                        queue.push((true, j));
                    }
                }
                for j in bucket.new {
                    if new_group[j].replace(g).is_none() {
                        queue.push((false, j));
                    }
                }
            }
        }
        if connected {
            groups.push(Bucket::default());
        } else {
            new_group[start] = None;
        }
    }
    // Preserve file order and database order regardless of hash iteration.
    let mut leftovers = Bucket::default();
    for (i, group) in new_group.into_iter().enumerate() {
        if let Some(g) = group {
            groups[g].new.push(i);
        } else if items[i].old.is_none() {
            leftovers.new.push(i);
        }
    }
    for (i, group) in old_group.into_iter().enumerate() {
        if let Some(g) = group {
            groups[g].old.push(i);
        } else if !taken[i] && !old[i].archived {
            leftovers.old.push(i);
        }
    }
    if !leftovers.new.is_empty() && !leftovers.old.is_empty() {
        groups.push(leftovers);
    }
    groups
}

fn reason(group: &Bucket, old: &[OldCard], sections: &[Section]) -> String {
    let s = &sections[group.new[0]];
    if group.old.iter().any(|&i| old[i].archived) {
        return "存在归档候选，请确认是否继承。内容或路径不同时仅复制学习状态，原归档保留。".into();
    }
    if group.old.len() > 1
        && group
            .old
            .iter()
            .all(|&i| old[i].title == s.title && old[i].trail == s.trail)
        && group
            .new
            .iter()
            .all(|&i| sections[i].title == s.title && sections[i].trail == s.trail)
    {
        return format!(
            "“{}”有 {} 张候选旧卡，无法可靠确定应由哪一张继承",
            s.title,
            group.old.len()
        );
    }
    format!(
        "{} 个新章节与 {} 张旧卡无法唯一对应，请核对标题和正文后选择。",
        group.new.len(),
        group.old.len()
    )
}

// The old extractor omitted blank rows and parent bookmarks. Only a unique
// live counterpart can inherit identity. The original text still changes.
fn match_spacing(
    old: &[OldCard],
    sections: &[Section],
    taken: &mut [bool],
    items: &mut [PlannedItem],
) {
    let mut keys = HashMap::<_, Bucket>::new();
    let compact = |body: &str| {
        body.split('\n')
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("\n")
    };
    for (j, c) in old.iter().enumerate() {
        if !c.archived && !taken[j] {
            keys.entry((&c.title, compact(&c.body)))
                .or_default()
                .old
                .push(j);
        }
    }
    for (i, s) in sections.iter().enumerate() {
        if items[i].old.is_none()
            && let Some(bucket) = keys.get_mut(&(&s.title, compact(&s.body)))
        {
            bucket.new.push(i);
        }
    }
    for bucket in keys.values() {
        if let ([i], [j]) = (bucket.new.as_slice(), bucket.old.as_slice())
            && old[*j].body != sections[*i].body
            && added_spacing(&old[*j].body, &sections[*i].body)
        {
            taken[*j] = true;
            items[*i] = matched(old, *j, *i);
        }
    }
}

pub(super) fn added_spacing(before: &str, after: &str) -> bool {
    let mut lines = before.split('\n').peekable();
    for line in after.split('\n') {
        if lines.peek() == Some(&line) {
            lines.next();
        } else if !line.is_empty() {
            return false;
        }
    }
    lines.next().is_none()
}

pub(super) fn plan_import(
    old: &[OldCard],
    sections: &[Section],
    decisions: &[Decision],
    pdf: bool,
) -> Result<PlannedImport> {
    let mut items = vec![
        PlannedItem {
            old: None,
            change: ChangeKind::Added,
            moved: false,
            resolved: true,
            inherit_id: None,
            group: None
        };
        sections.len()
    ];
    let mut taken = vec![false; old.len()];
    let mut live = HashMap::<_, VecDeque<usize>>::new();
    for (i, c) in old.iter().enumerate().filter(|(_, c)| !c.archived) {
        live.entry((&c.trail, &c.title, &c.body))
            .or_default()
            .push_back(i);
    }
    for (i, s) in sections.iter().enumerate() {
        if let Some(j) = live
            .get_mut(&(&s.trail, &s.title, &s.body))
            .and_then(VecDeque::pop_front)
        {
            taken[j] = true;
            items[i] = matched(old, j, i);
            items[i].change = ChangeKind::Unchanged;
        }
    }

    let mut groups = Vec::new();
    if pdf && !live.is_empty() {
        match_spacing(old, sections, &mut taken, &mut items);
    }
    let mut candidates = HashMap::new();
    for group in components(old, sections, &taken, &items) {
        if let ([i], [j]) = (group.new.as_slice(), group.old.as_slice()) {
            let c = &old[*j];
            let s = &sections[*i];
            if exact(c, s)
                || (!c.archived && (s.body == c.body || (s.title == c.title && s.trail == c.trail)))
            {
                items[*i] = matched(old, *j, *i);
                taken[*j] = true;
                continue;
            }
        }
        let g = groups.len();
        let reason = reason(&group, old, sections);
        for &j in &group.old {
            candidates.insert(old[j].id, (g, j));
        }
        for i in group.new {
            items[i].group = Some(g);
            items[i].resolved = false;
            items[i].change = ChangeKind::Conflict;
        }
        groups.push(PlannedGroup {
            reason,
            candidates: group.old,
        });
    }
    for decision in decisions {
        let i = decision.index;
        let item = items.get_mut(i).ok_or(Error::InvalidDecision)?;
        if item.resolved {
            return Err(Error::InvalidDecision);
        }
        item.resolved = true;
        item.change = ChangeKind::Added;
        if let Some(id) = decision.old_id {
            let &(g, j) = candidates.get(&id).ok_or(Error::InvalidDecision)?;
            if item.group != Some(g) {
                return Err(Error::InvalidDecision);
            }
            if taken[j] {
                return Err(Error::DuplicateInherit);
            }
            taken[j] = true;
            item.inherit_id = Some(id);
            item.old = Some(j);
            if !old[j].archived || exact(&old[j], &sections[i]) {
                item.change = if old[j].archived {
                    ChangeKind::Restored
                } else {
                    ChangeKind::Modified
                };
                item.moved = old[j].position != i as i64;
            }
        }
    }
    let mut counts = ReviewCounts::default();
    let mut unresolved = vec![false; groups.len()];
    for item in &items {
        match item.change {
            ChangeKind::Added => counts.added += 1,
            ChangeKind::Modified => counts.modified += 1,
            ChangeKind::Restored => counts.restored += 1,
            ChangeKind::Unchanged => counts.unchanged += 1,
            ChangeKind::Conflict => {
                counts.conflicts += 1;
                unresolved[item.group.expect("conflict group")] = true;
            }
        }
    }
    let pending: Vec<_> = old
        .iter()
        .enumerate()
        .filter(|(i, c)| !taken[*i] && !c.archived)
        .map(|(i, c)| {
            (
                i,
                candidates.get(&c.id).is_some_and(|&(g, _)| unresolved[g]),
            )
        })
        .collect();
    counts.to_archive = pending.len();
    Ok(PlannedImport {
        items,
        groups,
        counts,
        pending,
    })
}
