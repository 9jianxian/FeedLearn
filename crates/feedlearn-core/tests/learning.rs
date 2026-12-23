use feedlearn_core::{Action, Library, study::Change};
use rusqlite::Connection;
use tempfile::tempdir;
const DAY: &str = "2026-04-01";
const NOW: i64 = 1_800_000_000;

#[test]
fn due_boundaries_and_adaptive_intervals_survive_reopen_and_restore() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("plan.db");
    let mut db = Library::open(&path).unwrap();
    let id = db.index().unwrap().cards[0].0;
    assert_eq!(db.record_review(id, 0, DAY, NOW).unwrap(), 600);
    assert_eq!(db.dashboard(DAY, NOW).unwrap().next, Some(NOW + 600));
    assert_eq!(db.review_order(NOW + 599, 1, "due").unwrap().len(), 0);
    drop(db);
    let mut db = Library::open(&path).unwrap();
    assert_eq!(db.review_order(NOW + 600, 1, "due").unwrap()[0].0, id);
    assert_eq!(db.record_review(id, 1, DAY, NOW + 600).unwrap(), 86400);
    assert_eq!(db.dashboard(DAY, NOW + 600).unwrap().weak, 1);
    let mut now = NOW + 600 + 86400;
    for days in [3, 7, 15, 30, 30] {
        assert_eq!(db.record_review(id, 2, DAY, now).unwrap(), days * 86400);
        assert_eq!(db.record_review(id, 2, DAY, now).unwrap(), days * 86400);
        now += days * 86400;
    }
    let mut copy = Library::open(":memory:").unwrap();
    let plan = copy.preview_json(&db.export_json().unwrap()).unwrap();
    copy.restore_json(plan, &dir.path().join("before.db"))
        .unwrap();
    assert_eq!(copy.dashboard(DAY, now).unwrap().due, 1);
    assert_eq!(copy.dashboard(DAY, now).unwrap().weak, 0);
    copy.mark(id, Action::Mastered, false).unwrap();
    assert_eq!(copy.dashboard(DAY, now).unwrap().due, 0);
    let data = serde_json::to_value(copy.dashboard(DAY, now).unwrap()).unwrap();
    assert_eq!(data["days"][0]["ratings"], serde_json::json!([1, 1, 10]));
}

#[test]
fn priority_and_diversity_preserve_scopes_and_exclude_hidden_cards() {
    let mut db = Library::open(":memory:").unwrap();
    db.import(
        "a.md",
        "# Alpha\nabc\n# Beta\ndef\n# Gamma\nghi\n# Delta\njkl",
        0,
    )
    .unwrap();
    let cards = db.index().unwrap().cards;
    let id = |i: usize| cards[i].0;
    // Both documents have at least three cards and fit within the lookahead.
    // No seed should yield an opening run of three from one source.
    for seed in 0..32 {
        let order = db.recommendations(NOW, seed).unwrap();
        let first_sources = order
            .iter()
            .take(3)
            .map(|r| cards.iter().find(|c| c.0 == r.0).unwrap().1)
            .collect::<std::collections::HashSet<_>>();
        assert_eq!(first_sources.len(), 2);
    }
    db.record_review(id(0), 0, DAY, NOW).unwrap();
    db.record_review(id(1), 2, DAY, NOW).unwrap();
    db.mark(id(2), Action::Favorite, true).unwrap();
    db.mark(id(3), Action::Dismissed, true).unwrap();
    db.mark(id(0), Action::Read, true).unwrap();
    assert_eq!(db.review_order(NOW, 5, "weak").unwrap()[0].0, id(0));
    assert_eq!(db.review_order(NOW, 5, "favorites").unwrap()[0].0, id(2));
    assert_eq!(
        db.review_order(NOW, 5, "fresh").unwrap().len(),
        cards.len() - 3
    );
    for seed in 0..32 {
        let order = db.recommendations(NOW + 600, seed).unwrap();
        assert_eq!(order[0].0, id(0));
        assert_eq!(order.last().unwrap().0, id(1));
        assert_eq!(
            order
                .iter()
                .map(|r| r.0)
                .collect::<std::collections::HashSet<_>>()
                .len(),
            cards.len() - 1
        );
        assert!(order.iter().all(|r| r.0 != id(3)));
        assert_eq!(order, db.recommendations(NOW + 600, seed).unwrap());
    }
    db.mark(id(0), Action::Dismissed, true).unwrap();
    assert_eq!(db.dashboard(DAY, NOW + 601).unwrap().due, 0);
    assert!(db.review_order(NOW + 601, 5, "weak").unwrap().is_empty());
    assert!(db.record_review(id(0), 2, DAY, NOW).is_err());
    assert!(db.review_order(NOW, 5, "invalid").is_err());
}

#[test]
fn history_keeps_review_only_days_and_ignores_invalid_decisions() {
    let mut db = Library::open(":memory:").unwrap();
    let id = db.index().unwrap().cards[0].0;
    for day in ["2026-03-02", "2026-03-03", DAY] {
        db.study_change(Change::Read {
            card: id,
            day: day.into(),
            opened: true,
            seconds: 12,
        })
        .unwrap();
    }
    db.record_review(id, 1, "2026-03-04", NOW).unwrap();
    assert!(db.record_review(id, 3, DAY, NOW).is_err());
    assert!(db.record_review(id, 2, "2026-02-30", NOW).is_err());
    let d = db.dashboard(DAY, NOW).unwrap();
    assert_eq!(d.days.len(), 3);
    assert_eq!(d.totals, [3, 36]);
    assert_eq!(d.weak, 1);
    let days = serde_json::to_value(d.days).unwrap();
    assert_eq!(days[0]["day"], "2026-03-03");
    let earlier = serde_json::to_value(db.dashboard("2026-03-02", NOW).unwrap()).unwrap();
    assert_eq!(earlier["days"][0]["fresh"], 1);
    assert_eq!(days[0]["fresh"], 0); // Prior read is outside the chart.
    assert_eq!(days[1]["seconds"], 0);
    assert_eq!(days[1]["ratings"][1], 1);
}

#[test]
fn v9_migration_failure_is_atomic_and_retry_keeps_undated_feedback() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("previous.db");
    let db = Connection::open(&path).unwrap();
    for sql in [
        include_str!("../migrations/001.sql"),
        include_str!("../migrations/002.sql"),
        include_str!("../migrations/003.sql"),
        include_str!("../migrations/004.sql"),
        include_str!("../migrations/005.sql"),
        include_str!("../migrations/006.sql"),
        include_str!("../migrations/007.sql"),
        include_str!("../migrations/008.sql"),
        include_str!("../migrations/009.sql"),
    ] {
        db.execute_batch(sql).unwrap();
    }
    db.execute_batch(
        "INSERT INTO document(id,name) VALUES(1,'old.txt');
        INSERT INTO card VALUES(12,1,0,'original','','keep',0);
        INSERT INTO card_state(card_id) VALUES(12);
        INSERT INTO recall VALUES(12,0);CREATE TABLE review_day(dummy INT);",
    )
    .unwrap();
    drop(db);
    assert!(Library::open(&path).is_err());
    let db = Connection::open(&path).unwrap();
    assert_eq!(
        db.pragma_query_value(None, "user_version", |r| r.get::<_, u32>(0))
            .unwrap(),
        9
    );
    assert!(db.prepare("SELECT * FROM review_plan").is_err());
    db.execute_batch("DROP TABLE review_day").unwrap();
    drop(db);
    let db = Library::open(&path).unwrap();
    assert_eq!(db.detail(12).unwrap(), "keep");
    assert_eq!(db.dashboard(DAY, NOW).unwrap().weak, 1);
    assert_eq!(db.dashboard(DAY, NOW).unwrap().due, 0);
    drop(db);
    assert_eq!(
        Library::open(&path)
            .unwrap()
            .dashboard(DAY, NOW)
            .unwrap()
            .days
            .len(),
        0
    );
}
