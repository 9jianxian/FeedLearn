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
        let due = now.checked_add(delay).ok_or(Error::InvalidDecision)?;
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
