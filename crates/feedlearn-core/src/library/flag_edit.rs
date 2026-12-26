//! One reversible manual action. Dependent rows are captured before SQLite triggers run.
//! The temporary tables never reach a backup or another device.
use super::{Action, Error, Library, Result, params};
impl Library {
    /// Return the number of folders removed by this action, captured before the trigger.
    pub fn edit_flag(&mut self, id: i64, action: Action, value: bool, undo: bool) -> Result<usize> {
        let key = match action {
            Action::Favorite => "favorite",
            Action::Later => "later",
            Action::Mastered => "mastered",
            Action::Dismissed => "dismissed",
            _ => return Err(Error::InvalidDecision),
        };
        let tx = self.0.transaction()?;
        let mut removed = 0;
        if !undo {
            tx.execute_batch("CREATE TEMP TABLE IF NOT EXISTS last_flag(id INTEGER,field TEXT,old INTEGER,stamp INTEGER,rating INTEGER,due INTEGER,streak INTEGER);
                CREATE TEMP TABLE IF NOT EXISTS last_folders(id INTEGER,name TEXT);
                DELETE FROM last_flag; DELETE FROM last_folders;")?;
            let date = if matches!(action, Action::Favorite | Action::Later) {
                format!("coalesce(d.{key},0)")
            } else {
                "0".into()
            };
            tx.execute(&format!("INSERT INTO last_flag SELECT s.card_id,?2,s.{key},{date},r.rating,p.due,p.streak FROM card_state s
            LEFT JOIN flag_dates d ON s.card_id=d.card_id LEFT JOIN recall r ON s.card_id=r.card_id LEFT JOIN review_plan p ON s.card_id=p.card_id
            WHERE s.card_id=?1"),params![id,key])?;
            if matches!(action, Action::Favorite) && !value {
                removed = tx.execute("INSERT INTO last_folders SELECT l.id,l.name FROM study_member m JOIN study_label l ON m.label_id=l.id WHERE m.card_id=?1 AND l.kind='folder'",[id])?;
            }
        } else if !tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM last_flag WHERE id=?1 AND field=?2 AND old=?3)",
            params![id, key, value],
            |r| r.get::<_, bool>(0),
        )? {
            return Err(Error::Stale);
        }
        if tx.execute(&format!("UPDATE card_state SET {key}=?2 WHERE card_id=?1 AND {key}<>?2 AND EXISTS(SELECT 1 FROM card WHERE id=?1 AND archived=0)"),params![id,value])?!=1{return Err(Error::Stale)}
        if undo {
            if matches!(action, Action::Favorite | Action::Later) && value {
                tx.execute(
                    &format!(
                        "UPDATE flag_dates SET {key}=(SELECT stamp FROM last_flag) WHERE card_id=?1"
                    ),
                    [id],
                )?;
            }
            if matches!(action, Action::Favorite) && value {
                tx.execute("INSERT OR IGNORE INTO study_member SELECT ?1,l.id FROM last_folders f JOIN study_label l ON l.id=f.id AND l.name=f.name AND l.kind='folder'",[id])?;
            }
            if matches!(action, Action::Mastered) {
                tx.execute_batch("INSERT INTO recall SELECT id,rating FROM last_flag WHERE rating IS NOT NULL;
                    INSERT INTO review_plan SELECT id,due,streak FROM last_flag WHERE due IS NOT NULL;")?;
            }
            tx.execute_batch("DELETE FROM last_flag; DELETE FROM last_folders;")?;
        }
        tx.commit()?;
        Ok(removed)
    }
}
#[cfg(test)]
#[test]
fn undo_keeps_schedule_folder_and_timestamp() {
    let mut db = Library::open(":memory:").unwrap();
    let id = db.index().unwrap().cards[0].0;
    db.mark(id, Action::Favorite, true).unwrap();
    db.0.execute_batch("INSERT INTO study_label VALUES(1,'folder','Read',1);")
        .unwrap();
    db.0.execute("INSERT INTO study_member VALUES(?,1)", [id])
        .unwrap();
    let date = db.flag_dates().unwrap();
    assert_eq!(db.edit_flag(id, Action::Favorite, false, false).unwrap(), 1);
    db.edit_flag(id, Action::Favorite, true, true).unwrap();
    assert_eq!(date, db.flag_dates().unwrap());
    assert_eq!(
        db.0.query_row("SELECT count(*) FROM study_member", [], |r| r
            .get::<_, i32>(0))
            .unwrap(),
        1
    );
    db.record_review(id, 0, "2026-01-01", 300).unwrap();
    db.edit_flag(id, Action::Mastered, true, false).unwrap();
    db.edit_flag(id, Action::Mastered, false, true).unwrap();
    assert_eq!(
        db.0.query_row("SELECT count(*) FROM review_plan", [], |r| r
            .get::<_, i32>(0))
            .unwrap(),
        1
    );
    assert!(db.edit_flag(id, Action::Mastered, false, true).is_err());
}
