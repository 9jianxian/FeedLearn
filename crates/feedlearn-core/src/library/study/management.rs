//! One reversible card-list edit, scoped to the live connection. Only changed
//! cards are included. Existing memberships and review plans must survive undo.
use super::{Error, Result};
use rusqlite::{Transaction, params};

fn valid(field: &str) -> bool {
    matches!(field, "favorite" | "later" | "mastered" | "dismissed")
}

pub(super) fn apply(
    tx: &Transaction<'_>,
    ids: &[i64],
    field: &str,
    label: Option<i64>,
    value: bool,
) -> Result<i64> {
    if ids.is_empty() || !(valid(field) && label.is_none() || field == "label" && label.is_some()) {
        return Err(Error::InvalidDecision);
    }
    tx.execute_batch(
        "CREATE TEMP TABLE IF NOT EXISTS manage_ids(id INTEGER PRIMARY KEY);
         CREATE TEMP TABLE IF NOT EXISTS manage_before(id INTEGER PRIMARY KEY, favorite, stamp, rating, due, streak);
         CREATE TEMP TABLE IF NOT EXISTS manage_folders(card_id, label_id);
         CREATE TEMP TABLE IF NOT EXISTS manage_op(field, label, value, version, token);
         DELETE FROM manage_ids; DELETE FROM manage_before;
         DELETE FROM manage_folders; DELETE FROM manage_op;",
    )?;
    let mut insert = tx.prepare("INSERT INTO manage_ids VALUES(?1)")?;
    for id in ids {
        insert.execute([id])?;
    }
    // A stale selection, including a card already at the requested value, must
    // roll back the whole edit. Updating mastery unnecessarily clears recall.
    let predicate = if label.is_some() {
        "EXISTS(SELECT 1 FROM study_member m WHERE m.card_id=i.id AND m.label_id=?2)".to_owned()
    } else {
        format!("s.{field}")
    };
    let count = tx.execute(
        &format!("INSERT INTO manage_before
            SELECT i.id,s.favorite,CASE WHEN ?3='later' THEN d.later ELSE d.favorite END,r.rating,p.due,p.streak
            FROM manage_ids i JOIN card c ON c.id=i.id AND c.archived=0
            JOIN card_state s ON i.id=s.card_id LEFT JOIN flag_dates d ON d.card_id=i.id
            LEFT JOIN recall r ON r.card_id=i.id LEFT JOIN review_plan p ON p.card_id=i.id
            WHERE ({predicate})<>?1"),
        params![value, label, field],
    )?;
    if count != ids.len() {
        return Err(Error::Stale);
    }
    if let Some(id) = label {
        let folder: bool = tx.query_row(
            "SELECT kind='folder' FROM study_label WHERE id=?1",
            [id],
            |r| r.get(0),
        )?;
        membership(tx, id, value)?;
        if folder && value {
            tx.execute("UPDATE card_state SET favorite=1 WHERE card_id IN (SELECT id FROM manage_before WHERE favorite=0)", [])?;
        }
    } else {
        if field == "favorite" && !value {
            tx.execute("INSERT INTO manage_folders SELECT m.card_id,m.label_id FROM study_member m
                JOIN study_label l ON m.label_id=l.id WHERE l.kind='folder' AND m.card_id IN manage_ids", [])?;
        }
        tx.execute(
            &format!("UPDATE card_state SET {field}=?1 WHERE card_id IN manage_ids"),
            [value],
        )?;
    }
    // The guard row itself adds one change. Reject subsequent writes on this
    // connection and commits by other connections, even if the IDs still exist.
    tx.execute("INSERT INTO manage_op SELECT ?1,?2,?3,data_version,total_changes()+1 FROM pragma_data_version",
        params![field, label, value])?;
    Ok(tx.query_row("SELECT token FROM manage_op", [], |r| r.get(0))?)
}

fn membership(tx: &Transaction<'_>, id: i64, add: bool) -> Result<()> {
    let sql = if add {
        "INSERT INTO study_member(card_id,label_id) SELECT id,?1 FROM manage_ids"
    } else {
        "DELETE FROM study_member WHERE label_id=?1 AND card_id IN manage_ids"
    };
    tx.execute(sql, [id])?;
    Ok(())
}

pub(super) fn undo(tx: &Transaction<'_>, token: i64) -> Result<()> {
    use rusqlite::OptionalExtension;
    let (field, label, value): (String, Option<i64>, bool) = tx
        .query_row(
            "SELECT field,label,value FROM manage_op,pragma_data_version
         WHERE token=?1 AND token=total_changes() AND version=data_version",
            [token],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?
        .ok_or(Error::Stale)?;
    if let Some(id) = label {
        membership(tx, id, !value)?;
        if value {
            tx.execute(
                "UPDATE card_state SET favorite=0 WHERE favorite=1 AND card_id IN
                (SELECT id FROM manage_before WHERE favorite=0)",
                [],
            )?;
        }
    } else if valid(&field) {
        tx.execute(
            &format!("UPDATE card_state SET {field}=?1 WHERE card_id IN manage_ids"),
            [!value],
        )?;
        if !value && matches!(field.as_str(), "favorite" | "later") {
            tx.execute(
                &format!(
                    "UPDATE flag_dates SET {field}=coalesce(
                (SELECT stamp FROM manage_before WHERE id=card_id),0) WHERE card_id IN manage_ids"
                ),
                [],
            )?;
            tx.execute(
                "DELETE FROM flag_dates WHERE card_id IN manage_ids AND favorite=0 AND later=0",
                [],
            )?;
            tx.execute(
                "INSERT INTO study_member(card_id,label_id) SELECT * FROM manage_folders",
                [],
            )?;
        }
        if field == "mastered" {
            tx.execute_batch("INSERT INTO recall SELECT id,rating FROM manage_before WHERE rating IS NOT NULL;
                INSERT INTO review_plan SELECT id,due,streak FROM manage_before WHERE due IS NOT NULL;")?;
        }
    } else {
        return Err(Error::Stale);
    }
    tx.execute_batch(
        "DELETE FROM manage_op; DELETE FROM manage_ids;
        DELETE FROM manage_before; DELETE FROM manage_folders;",
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::{Change, Library};

    #[test]
    fn merging_tags_preserves_shared_and_archived_memberships() {
        let mut db = Library::open(":memory:").unwrap();
        let cards = db.index().unwrap().cards;
        db.0.execute_batch(
            "INSERT INTO study_label VALUES(1,'tag','Old',1),(2,'tag','New',2),(3,'folder','Saved',3);",
        )
        .unwrap();
        let first = cards[0].0;
        let second = cards[1].0;
        db.0.execute(
            "INSERT INTO study_member(card_id,label_id) VALUES(?1,1),(?1,2),(?2,1)",
            [first, second],
        )
        .unwrap();
        db.0.execute("UPDATE card SET archived=1 WHERE id=?1", [second])
            .unwrap();
        for target in [1, 3, 99] {
            assert!(
                db.study_change(Change::MergeTags { id: 1, target })
                    .is_err()
            );
        }
        db.study_change(Change::MergeTags { id: 1, target: 2 })
            .unwrap();
        let count: i64 =
            db.0.query_row(
                "SELECT count(*) FROM study_member WHERE label_id=2 AND card_id IN (?1,?2)",
                [first, second],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 2);
    }

    #[test]
    fn undo_only_affected_cards_and_reject_stale_groups() {
        let mut db = Library::open(":memory:").unwrap();
        let cards = db.index().unwrap().cards;
        let ids = vec![cards[0].0, cards[1].0];
        db.0.execute_batch("INSERT INTO study_label VALUES(1,'folder','Read',1);")
            .unwrap();
        let edit = |field: &str, label, value| Change::Manage {
            ids: ids.clone(),
            field: field.into(),
            label,
            value,
        };
        db.study_change(edit("label", Some(1), true)).unwrap();
        let dates = db.flag_dates().unwrap();
        let token = db.study_change(edit("favorite", None, false)).unwrap();
        db.study_change(Change::UndoManagement { token }).unwrap();
        assert_eq!(dates, db.flag_dates().unwrap());
        assert_eq!(
            db.0.query_row(
                "SELECT count(*) FROM study_member WHERE label_id=1",
                [],
                |r| r.get::<_, i32>(0)
            )
            .unwrap(),
            2
        );
        assert!(db.study_change(Change::UndoManagement { token }).is_err());
        db.record_review(ids[0], 0, "2026-01-01", 300).unwrap();
        let token = db.study_change(edit("mastered", None, true)).unwrap();
        db.study_change(Change::UndoManagement { token }).unwrap();
        assert_eq!(
            db.0.query_row("SELECT count(*) FROM review_plan", [], |r| r
                .get::<_, i32>(0))
                .unwrap(),
            1
        );
        let token = db.study_change(edit("later", None, true)).unwrap();
        db.study_change(edit("later", None, false)).unwrap();
        assert!(db.study_change(Change::UndoManagement { token }).is_err());
        assert!(
            db.study_change(Change::Manage {
                ids: vec![ids[0], -1],
                field: "dismissed".into(),
                label: None,
                value: true,
            })
            .is_err()
        );
        assert_eq!(
            db.0.query_row(
                "SELECT count(*) FROM card_state WHERE dismissed=1",
                [],
                |r| r.get::<_, i32>(0)
            )
            .unwrap(),
            0
        );
    }
}
