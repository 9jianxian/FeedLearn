//! Three-way reconciliation works on a verified, disposable download, never the open library.
use super::{Error, Library, Result, params};
use rusqlite::types::ValueRef;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

#[derive(Serialize, Deserialize, PartialEq, Eq, Clone)]
struct Rating {
    mastered: bool,
    rating: Option<u8>,
    due: Option<i64>,
    streak: Option<u8>,
}
#[derive(Serialize, Deserialize)]
struct State {
    favorite: bool,
    later: bool,
    dismissed: bool,
    last: Option<i64>,
    review: Rating,
}
#[derive(Serialize, Deserialize)]
struct Base {
    content: [u8; 32],
    flags: BTreeMap<i64, State>,
    #[serde(default)]
    layout: Option<String>,
    #[serde(default)]
    anchor: Option<(i64, i64, i32, u8)>,
    #[serde(default)]
    progress: BTreeMap<i64, (i64, i64, i32, i32, i32)>,
    #[serde(default)]
    dates: BTreeMap<i64, (i64, i64)>,
    days: Vec<(i64, String, [i64; 5])>,
}
fn field<T: Eq + Clone>(before: &T, here: &T, there: &T) -> Result<T> {
    if here == before {
        Ok(there.clone())
    } else if there == before || here == there {
        Ok(here.clone())
    } else {
        Err(Error::Stale)
    }
}
impl Library {
    // Hash length-prefixed logical rows, independent of SQLite page layout and the search index.
    fn learning_snapshot(&self) -> Result<Base> {
        let db = &self.0;
        let mut h = Sha256::new();
        for table in [
            "document",
            "card",
            "folder_root",
            "folder_source",
            "rss_source",
            "rss_item",
            "rss_rules",
            "pdf_rules",
            "reading_settings",
            "figure",
            "picture_copy",
            "picture_mode",
            "study_label",
            "study_member",
            "annotation",
            "document_arrival",
            "note_context",
            "document_snapshot",
            "passage_check",
        ] {
            h.update(table);
            let mut stmt = db.prepare(&format!("SELECT * FROM {table} ORDER BY rowid"))?;
            let mut rows = stmt.query([])?;
            while let Some(row) = rows.next()? {
                h.update([255]);
                for i in 0..row.as_ref().column_count() {
                    match row.get_ref(i)? {
                        ValueRef::Null => h.update([0]),
                        ValueRef::Integer(v) => {
                            h.update([1]);
                            h.update(v.to_le_bytes());
                        }
                        ValueRef::Real(v) => {
                            h.update([2]);
                            h.update(v.to_le_bytes());
                        }
                        ValueRef::Text(bytes) | ValueRef::Blob(bytes) => {
                            h.update([3]);
                            h.update((bytes.len() as u64).to_le_bytes());
                            h.update(bytes);
                        }
                    }
                }
            }
        }
        let flags=db.prepare("SELECT s.card_id,favorite,later,dismissed,last_read,mastered,rating,due,streak FROM card_state s
           LEFT JOIN recall r ON s.card_id=r.card_id LEFT JOIN review_plan p ON p.card_id=r.card_id")?
            .query_map([],|r|Ok((r.get(0)?,State{favorite:r.get(1)?,later:r.get(2)?,dismissed:r.get(3)?,last:r.get(4)?,review:Rating{
                mastered:r.get(5)?,rating:r.get(6)?,due:r.get(7)?,streak:r.get(8)?}})))?.collect::<rusqlite::Result<_>>()?;
        let days=db.prepare("SELECT card_id,day,sum(a),sum(b),sum(c),sum(d),sum(e) FROM (
            SELECT card_id,day,opens a,seconds b,0 c,0 d,0 e FROM study_day UNION ALL
            SELECT card_id,day,0,0,forgot,familiar,learned FROM review_day) GROUP BY card_id,day ORDER BY card_id,day")?
            .query_map([],|r|Ok((r.get(0)?,r.get(1)?,[r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?,r.get(6)?])))?.collect::<rusqlite::Result<_>>()?;
        Ok(Base {
            content: h.finalize().into(),
            flags,
            layout: self.shelf_layout()?,
            progress: db.prepare("SELECT document_id,updated,card_id,fingerprint,percent,page FROM document_progress")?.query_map([],|r|Ok((r.get(0)?,(r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?))))?.collect::<rusqlite::Result<_>>()?,
            dates: self
                .flag_dates()?
                .into_iter()
                .map(|(id, f, l)| (id, (f, l)))
                .collect(),
            anchor: {
                use rusqlite::OptionalExtension;
                db.query_row(
                    "SELECT updated,card_id,fingerprint,percent FROM reading_anchor",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                )
                .optional()?
            },
            days,
        })
    }
    pub(super) fn learning_base(&self) -> Result<Vec<u8>> {
        serde_json::to_vec(&self.learning_snapshot()?).map_err(|_| Error::Archive)
    }
    /// Only merge identical document identities and content. Conflicting schedules stay separate.
    pub fn reconcile_learning(&mut self, before: &[u8], here: &[u8]) -> Result<()> {
        let parse = |data: &[u8]| serde_json::from_slice::<Base>(data).map_err(|_| Error::Archive);
        let (base, local, remote) = (parse(before)?, parse(here)?, self.learning_snapshot()?);
        if base.content != local.content
            || base.content != remote.content
            || base.flags.len() != remote.flags.len()
            || base.flags.len() != local.flags.len()
        {
            return Err(Error::Stale);
        }
        let tx = self.0.transaction()?;
        let layout = field(&base.layout, &local.layout, &remote.layout)?;
        if layout != remote.layout
            && let Some(value) = layout
        {
            tx.execute("INSERT OR REPLACE INTO shelf_layout VALUES(1,?)", [value])?;
        }
        if local.anchor > remote.anchor
            && let Some((stamp, id, hash, pct)) = local.anchor
        {
            tx.execute(
                "INSERT OR REPLACE INTO reading_anchor VALUES(1,?1,?2,?3,?4)",
                params![id, hash, pct, stamp],
            )?;
        }
        for (doc, point) in &local.progress {
            if remote.progress.get(doc).is_none_or(|v| point > v) {
                let (stamp, id, hash, pct, page) = point;
                tx.execute("INSERT OR REPLACE INTO document_progress SELECT document_id,id,?3,?4,?5,?6 FROM card WHERE id=?1 AND document_id=?2",params![id,doc,hash,pct,page,stamp])?;
            }
        }
        for (id, b) in &base.flags {
            let a = local.flags.get(id).ok_or(Error::Stale)?;
            let r = remote.flags.get(id).ok_or(Error::Stale)?;
            let fav = field(&b.favorite, &a.favorite, &r.favorite)?;
            let later = field(&b.later, &a.later, &r.later)?;
            let dismissed = field(&b.dismissed, &a.dismissed, &r.dismissed)?;
            let last = a.last.max(r.last);
            if (fav, later, dismissed, last) != (r.favorite, r.later, r.dismissed, r.last) {
                tx.execute("UPDATE card_state SET favorite=?2,later=?3,dismissed=?4,last_read=?5 WHERE card_id=?1",params![id,fav,later,dismissed,last])?;
            }
            let (af, al) = local.dates.get(id).copied().unwrap_or_default();
            let (rf, rl) = remote.dates.get(id).copied().unwrap_or_default();
            let dates = (
                if fav { af.max(rf) } else { 0 },
                if later { al.max(rl) } else { 0 },
            );
            if dates != (rf, rl) || fav != r.favorite || later != r.later {
                tx.execute(
                    "INSERT OR REPLACE INTO flag_dates VALUES(?1,?2,?3)",
                    params![id, dates.0, dates.1],
                )?;
            }
            let value = field(&b.review, &a.review, &r.review)?;
            if value != r.review {
                tx.execute(
                    "UPDATE card_state SET mastered=?2 WHERE card_id=?1",
                    params![id, value.mastered],
                )?;
                if let Some(rating) = value.rating {
                    tx.execute("INSERT INTO recall VALUES(?1,?2)", params![id, rating])?;
                    if let (Some(due), Some(streak)) = (value.due, value.streak) {
                        tx.execute(
                            "INSERT INTO review_plan VALUES(?1,?2,?3)",
                            params![id, due, streak],
                        )?;
                    }
                }
            }
        }
        let mut history: BTreeMap<_, _> = base
            .days
            .into_iter()
            .map(|(id, day, v)| ((id, day), v))
            .collect();
        for (id, day, mut inc) in local.days {
            let prev = history.remove(&(id, day.clone())).unwrap_or_default();
            for (n, b) in inc.iter_mut().zip(prev) {
                *n = n.checked_sub(b).filter(|n| *n >= 0).ok_or(Error::Stale)?;
            }
            if inc[0] > 0 || inc[1] > 0 {
                tx.execute("INSERT INTO study_day VALUES(?1,?2,?3,?4) ON CONFLICT(day,card_id) DO UPDATE SET opens=opens+excluded.opens,seconds=seconds+excluded.seconds",params![id,day,inc[0],inc[1]])?;
            }
            if inc[2..].iter().any(|n| *n > 0) {
                tx.execute("INSERT INTO review_day VALUES(?1,?2,?3,?4,?5) ON CONFLICT(day,card_id) DO UPDATE SET forgot=forgot+excluded.forgot,familiar=familiar+excluded.familiar,learned=learned+excluded.learned",params![id,day,inc[2],inc[3],inc[4]])?;
            }
        }
        if !history.is_empty() {
            return Err(Error::Stale);
        }
        tx.commit()?;
        Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn concurrent_progress_is_independent_by_document() {
        let mut a = Library::open(":memory:").unwrap();
        let mut b = Library::open(":memory:").unwrap();
        for db in [&mut a, &mut b] {
            db.import("two.md", "# Second\nhello", 0).unwrap();
        }
        let base = a.learning_base().unwrap();
        let second = a.notes().unwrap()[0].id;
        let id = a.first_active(second).unwrap().unwrap();
        a.save_progress(id, 32, 60, 0).unwrap();
        b.save_progress(1, 23, 50, 2).unwrap();
        b.reconcile_learning(&base, &a.learning_base().unwrap())
            .unwrap();
        assert_eq!(b.progress_for(id).unwrap().unwrap().2, 60);
        assert_eq!(b.progress_for(1).unwrap().unwrap().3, 2);
    }
    #[test]
    fn divergent_layouts_are_kept_for_review_and_one_sided_changes_merge() {
        let mut a = Library::open(":memory:").unwrap();
        let mut b = Library::open(":memory:").unwrap();
        let base = a.learning_base().unwrap();
        let id = a.index().unwrap().cards[0].0;
        a.save_layout("first").unwrap();
        a.save_anchor(id, 45, 55).unwrap();
        b.save_layout("second").unwrap();
        let here = a.learning_base().unwrap();
        assert!(matches!(
            b.reconcile_learning(&base, &here),
            Err(Error::Stale)
        ));
        assert_eq!(b.shelf_layout().unwrap().as_deref(), Some("second"));
        assert_eq!(b.anchor().unwrap(), None);
        b.0.execute("DELETE FROM shelf_layout", []).unwrap();
        b.mark(id, crate::Action::Favorite, true).unwrap();
        b.reconcile_learning(&base, &here).unwrap();
        assert_eq!(b.shelf_layout().unwrap().as_deref(), Some("first"));
        assert_eq!(b.anchor().unwrap(), Some((id, 45, 55)));
        assert!(b.flag_dates().unwrap()[0].1 > 0);
    }
    #[test]
    fn both_devices_keep_flags_and_count_only_new_reviews() {
        let mut a = Library::open(":memory:").unwrap();
        let mut b = Library::open(":memory:").unwrap();
        let day = "2026-06-10";
        let id = a.index().unwrap().cards[0].0;
        let other = a.index().unwrap().cards[1].0;
        for db in [&mut a, &mut b] {
            db.record_review(id, 0, day, 100).unwrap();
        }
        let base = a.learning_base().unwrap();
        a.0.execute("UPDATE card_state SET favorite=1 WHERE card_id=?", [id])
            .unwrap();
        b.0.execute("UPDATE card_state SET later=1 WHERE card_id=?", [id])
            .unwrap();
        a.record_review(id, 2, day, 200).unwrap();
        b.record_review(other, 1, day, 300).unwrap();
        b.reconcile_learning(&base, &a.learning_base().unwrap())
            .unwrap();
        let s = b.learning_snapshot().unwrap();
        assert!(s.flags[&id].favorite && s.flags[&id].later && s.flags[&id].review.mastered);
        assert_eq!(
            s.days
                .iter()
                .map(|(_, _, n)| n.iter().sum::<i64>())
                .sum::<i64>(),
            3
        );
        b.record_review(id, 1, day, 400).unwrap();
        let prior = b.learning_base().unwrap();
        assert!(
            b.reconcile_learning(&base, &a.learning_base().unwrap())
                .is_err()
        );
        assert_eq!(prior, b.learning_base().unwrap());
        b.import("new.txt", "different", 0).unwrap();
        assert!(
            b.reconcile_learning(&base, &a.learning_base().unwrap())
                .is_err()
        );
    }
}
