use super::{LARGE, MAX_CARDS, PdfRules, Section, chapters::Headings, split};

// Retain at most one unfinished chapter. Newlines are the only added text;
// the same separator is used to verify the original across physical pages.
#[derive(Default)]
pub(super) struct Group {
    first: usize,
    last: usize,
    title: String,
    parents: String,
    text: String,
}

impl Group {
    pub fn push(
        &mut self,
        out: &mut Vec<Section>,
        page: usize,
        body: &str,
        rules: &PdfRules,
        titles: &Headings<'_>,
    ) -> Result<(), &'static str> {
        // Explicit fixed-size imports retain their original page-based behavior.
        if !rules.sentences {
            return split(out, page, body, rules, titles);
        }
        if self.last + 1 != page || titles.unresolved {
            self.finish(out)?;
        }
        let end = titles.anchors.first().map_or(body.len(), |entry| entry.0);
        let prefix = body[..end].trim_end();
        if !prefix.is_empty() {
            if self.text.is_empty() {
                // Front matter, unrecognized outlines and disjoint page ranges.
                split(out, page, prefix, rules, titles)?;
            } else {
                self.text.push('\n');
                self.text.push_str(prefix);
                self.last = page;
            }
        }
        for (i, &(start, bookmark)) in titles.anchors.iter().enumerate() {
            self.finish(out)?;
            let end = titles
                .anchors
                .get(i + 1)
                .map_or(body.len(), |entry| entry.0);
            self.first = page;
            self.last = page;
            self.title.clone_from(&bookmark.title);
            self.parents.clone_from(&bookmark.parents);
            self.text = body[start..end].trim_end().to_owned();
        }
        Ok(())
    }

    pub fn finish(&mut self, out: &mut Vec<Section>) -> Result<(), &'static str> {
        let section = std::mem::take(self);
        // Like Markdown, structural parents with no prose do not get empty cards.
        if !section
            .text
            .lines()
            .skip(1)
            .any(|line| !line.trim().is_empty())
        {
            return Ok(());
        }
        if out.len() >= MAX_CARDS {
            return Err(LARGE);
        }
        let pages = if section.first == section.last {
            section.first.to_string()
        } else {
            format!("{}–{}", section.first, section.last)
        };
        let mut trail = format!("PDF · 第 {pages} 页 · 章节");
        if !section.parents.is_empty() {
            trail.push_str(" / ");
            trail.push_str(&section.parents);
        }
        out.push(Section {
            title: section.title,
            trail,
            body: section.text,
        });
        Ok(())
    }
}
