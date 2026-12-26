//! Spacing uses UTC instants. Buckets use the reader's local calendar date.
use super::{Error, Library, Result, params};
use rusqlite::OptionalExtension;
use serde::Serialize;

#[derive(Serialize)]
pub struct Activity {
    day: String,
    cards: i64,
    fresh: i64,
    opens: i64,
    seconds: i64,
    ratings: [i64; 3],
}

#[derive(Serialize)]
pub struct Dashboard {
    pub days: Vec<Activity>,
    pub due: i64,
    pub weak: i64,
    pub next: Option<i64>,
    pub totals: [i64; 2],
}

impl Library {
    fn schedule(tx: &rusqlite::Connection, card: i64, rating: u8, now: i64) -> Result<(u8, i64)> {
        let prior: Option<(u8, i64)> = tx
            .query_row(
                "SELECT streak,due FROM review_plan WHERE card_id=?1",
                [card],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let (streak, delay) = match rating {
            0 => (0, 600),
            1 => (0, 86400),
            _ => {
                let level = match prior {
                    Some((s, due)) if s > 0 => (s + u8::from(now >= due)).min(4),
                    _ => 1,
                };
                (level, [0, 3, 7, 15, 30][level as usize] * 86400)
            }
        };
        Ok((streak, delay))
    }

    /// Forecast uses the same due-time and streak rules as a real grade.
    pub fn review_delays(&self, card: i64, now: i64) -> Result<[i64; 3]> {
        Ok([600, 86400, Self::schedule(&self.0, card, 2, now)?.1])
    }

    /// Undo only the most recent compatible grade. Do not overwrite later edits.
    pub fn undo_review(&mut self, id: i64) -> Result<()> {
        let tx = self.0.transaction()?;
        if !tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_temp_master WHERE name='undo_review')",
            [],
            |r| r.get::<_, bool>(0),
        )? {
            return Err(Error::Stale);
        }
        let valid=tx.query_row("SELECT EXISTS(
            SELECT 1 FROM temp.undo_review u JOIN card c ON c.id=u.id JOIN document d ON d.id=c.document_id
            JOIN card_state s ON s.card_id=u.id JOIN recall r ON r.card_id=u.id
            JOIN review_plan p ON p.card_id=u.id JOIN review_day v ON v.card_id=u.id AND v.day=u.day
            WHERE u.id=?1 AND d.revision=u.revision AND c.archived=0 AND s.dismissed=0
            AND r.rating=u.graded AND p.due=u.scheduled AND s.mastered=(u.graded=2)
            AND v.forgot=coalesce(u.forgot,0)+(u.graded=0) AND v.familiar=coalesce(u.familiar,0)+(u.graded=1)
            AND v.learned=coalesce(u.learned,0)+(u.graded=2))",[id],|r|r.get::<_,bool>(0))?;
        if !valid {
            return Err(Error::Stale);
        }
        // The mastery trigger removes the associated recall and plan.
        tx.execute_batch("UPDATE card_state SET mastered=(SELECT mastered FROM temp.undo_review)
            WHERE card_id=(SELECT id FROM temp.undo_review);
            INSERT INTO recall SELECT id,rating FROM temp.undo_review WHERE rating IS NOT NULL;
            INSERT INTO review_plan SELECT id,due,streak FROM temp.undo_review WHERE due IS NOT NULL;
            DELETE FROM review_day WHERE (card_id,day) IN (SELECT id,day FROM temp.undo_review);
            INSERT INTO review_day SELECT id,day,forgot,familiar,learned FROM temp.undo_review WHERE forgot IS NOT NULL;
            DELETE FROM temp.undo_review;")?;
        tx.commit()?;
        Ok(())
    }

    pub fn record_review(&mut self, card: i64, rating: u8, day: &str, now: i64) -> Result<i64> {
        let tx = self.0.transaction()?;
        if rating > 2
            || now < 0
            || day.len() != 10
            || !tx.query_row("SELECT date(?1,'+0 days') IS ?1", [day], |r| {
                r.get::<_, bool>(0)
            })?
        {
            return Err(Error::InvalidDecision);
        }
        let (streak, delay) = Self::schedule(&tx, card, rating, now)?;
        // This snapshot lives on this connection only. A later grade replaces it atomically.
        tx.execute_batch("CREATE TEMP TABLE IF NOT EXISTS undo_review(
            id INTEGER,revision INTEGER,day TEXT,mastered INTEGER,rating INTEGER,due INTEGER,streak INTEGER,
            forgot INTEGER,familiar INTEGER,learned INTEGER,graded INTEGER,scheduled INTEGER);
            DELETE FROM temp.undo_review;")?;
        let due = now.checked_add(delay).ok_or(Error::InvalidDecision)?;
        tx.execute("INSERT INTO temp.undo_review
            SELECT s.card_id,d.revision,?2,s.mastered,r.rating,p.due,p.streak,v.forgot,v.familiar,v.learned,?3,?4
            FROM card_state s JOIN card c ON c.id=s.card_id JOIN document d ON d.id=c.document_id
            LEFT JOIN recall r USING(card_id) LEFT JOIN review_plan p USING(card_id)
            LEFT JOIN review_day v ON v.card_id=s.card_id AND v.day=?2 WHERE s.card_id=?1",
            params![card,day,rating,due])?;
        // clear_rating also removes the old plan. Read it before changing mastery.
        if tx.execute(
            "UPDATE card_state SET mastered=?2 WHERE card_id=?1 AND dismissed=0
            AND EXISTS(SELECT 1 FROM card WHERE id=?1 AND archived=0)",
            params![card, rating == 2],
        )? != 1
        {
            return Err(Error::Stale);
        }
        tx.execute(
            "INSERT INTO recall(card_id,rating) VALUES(?1,?2)",
            params![card, rating],
        )?;
        tx.execute(
            "INSERT INTO review_plan VALUES(?1,?2,?3)",
            params![card, due, streak],
        )?;
        tx.execute(
            "INSERT INTO review_day VALUES(?1,?2,?3=0,?3=1,?3=2)
           ON CONFLICT(day,card_id) DO UPDATE SET forgot=forgot+excluded.forgot,
           familiar=familiar+excluded.familiar, learned=learned+excluded.learned",
            params![card, day, rating],
        )?;
        tx.commit()?;
        Ok(delay)
    }

    pub fn dashboard(&self, day: &str, now: i64) -> Result<Dashboard> {
        let db = &self.0;
        let mut stmt=db.prepare("WITH activity AS (
            SELECT day,count(*) cards,sum(opens) opens,sum(seconds) seconds,0 forgot,0 familiar,0 learned,
              sum(NOT EXISTS(SELECT 1 FROM study_day prior WHERE prior.card_id=s.card_id AND prior.day<s.day)) fresh
            FROM study_day s WHERE day BETWEEN date(?1,'-29 days') AND ?1 GROUP BY day
            UNION ALL
            SELECT day,0,0,0,sum(forgot),sum(familiar),sum(learned),0
            FROM review_day WHERE day BETWEEN date(?1,'-29 days') AND ?1 GROUP BY day
        ) SELECT day,sum(cards),sum(opens),sum(seconds),sum(forgot),sum(familiar),sum(learned),sum(fresh)
          FROM activity GROUP BY day ORDER BY day")?;
        let days = stmt
            .query_map([day], |r| {
                Ok(Activity {
                    day: r.get(0)?,
                    cards: r.get(1)?,
                    fresh: r.get(7)?,
                    opens: r.get(2)?,
                    seconds: r.get(3)?,
                    ratings: [r.get(4)?, r.get(5)?, r.get(6)?],
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let (due, weak, next) = db.query_row(
            "SELECT count(*) FILTER(WHERE p.due<=?1),
            count(*) FILTER(WHERE f.rating<2),min(p.due) FILTER(WHERE p.due>?1)
            FROM recall f JOIN card c ON c.id=f.card_id JOIN card_state s ON s.card_id=c.id
            LEFT JOIN review_plan p ON p.card_id=c.id WHERE c.archived=0 AND s.dismissed=0",
            [now],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )?;
        let totals = db.query_row(
            "SELECT coalesce(sum(opens),0),coalesce(sum(seconds),0) FROM study_day",
            [],
            |r| Ok([r.get(0)?, r.get(1)?]),
        )?;
        Ok(Dashboard {
            days,
            due,
            weak,
            next,
            totals,
        })
    }
}

#[test]
fn reversible_grade_restores_plan_and_exact_daily_totals() {
    let mut db = Library::open(":memory:").unwrap();
    let id = db.import("grade.txt", "one", 0).unwrap();
    let date = "2026-12-01";
    assert!(db.undo_review(id).is_err());
    let table = |lib: &Library| {
        lib.0
            .query_row(
                "SELECT mastered,rating,due,streak,forgot,familiar,learned FROM card_state
        LEFT JOIN recall USING(card_id) LEFT JOIN review_plan USING(card_id)
        LEFT JOIN review_day USING(card_id) WHERE card_id=?1",
                [id],
                |r| {
                    Ok((
                        r.get::<_, bool>(0)?,
                        r.get::<_, Option<i64>>(1)?,
                        r.get::<_, Option<i64>>(2)?,
                        r.get::<_, Option<i64>>(3)?,
                        r.get::<_, Option<i64>>(4)?,
                        r.get::<_, Option<i64>>(5)?,
                        r.get::<_, Option<i64>>(6)?,
                    ))
                },
            )
            .unwrap()
    };
    let empty = table(&db);
    let now = 1_700_000_000;
    let delay = db.record_review(id, 2, date, now).unwrap();
    assert_eq!(db.review_delays(id, now + delay - 1).unwrap()[2], delay);
    assert_eq!(db.review_delays(id, now + delay).unwrap()[2], 7 * 86400);
    db.undo_review(id).unwrap();
    assert_eq!(table(&db), empty);
    assert!(db.undo_review(id).is_err());
    db.record_review(id, 2, date, now).unwrap();
    let prior = table(&db);
    for value in 0..3 {
        db.record_review(id, value, date, now + delay).unwrap();
        assert!(db.undo_review(id + 1).is_err());
        db.undo_review(id).unwrap();
        assert_eq!(table(&db), prior);
    }
    db.record_review(id, 0, date, now).unwrap();
    db.mark(id, super::Action::Mastered, true).unwrap();
    assert!(db.undo_review(id).is_err());
}
