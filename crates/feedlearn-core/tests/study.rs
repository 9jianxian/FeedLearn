use feedlearn_core::{Action, Library, study::Change};
use rusqlite::Connection;
use tempfile::tempdir;
const DAY: &str = "2026-12-01";
fn label(db: &mut Library, kind: &str, name: &str) -> i64 {
    db.study_change(Change::Label {
        id: 0,
        kind: kind.into(),
        name: name.into(),
        color: 2,
    })
    .unwrap()
}

#[test]
fn study_preserves_quotes_through_import_archive_restore_and_json() {
    let dir = tempdir().unwrap();
    let mut db = Library::open(dir.path().join("live.db")).unwrap();
    db.import("plan.md", "# Items\nRed apples\n# To keep\nOriginal", 0)
        .unwrap();
    let shelf = db.shelf().unwrap();
    let id = shelf.cards.iter().find(|c| c.title == "Items").unwrap().id;
    let other = shelf
        .cards
        .iter()
        .find(|c| c.title == "To keep")
        .unwrap()
        .id;
    let tag = label(&mut db, "tag", "fruit");
    let folder = label(&mut db, "folder", "Food/Fruits");
    for label in [tag, folder] {
        db.study_change(Change::Assign {
            ids: vec![id, other],
            label,
            add: true,
        })
        .unwrap();
    }
    db.study_change(Change::Annotate {
        id: 0,
        card: id,
        quote: "apples".into(),
        memo: "favorite".into(),
        anchor: "md-0".into(),
        start: 4,
    })
    .unwrap();
    db.study_change(Change::Rate {
        card: id,
        rating: 0,
    })
    .unwrap();
    db.study_change(Change::Read {
        card: id,
        day: DAY.into(),
        seconds: 13,
        opened: true,
    })
    .unwrap();
    db.import("plan.md", "# Items\nRed apples and pears", 1)
        .unwrap();
    assert_eq!(db.study_index(DAY, 0).unwrap().members.len(), 2);
    let shelf = db.study_index(DAY, -1).unwrap();
    assert_eq!(shelf.members.len(), 2);
    assert!(shelf.marks.is_empty());
    assert_eq!(shelf.total, (0, 0));
    assert_eq!(db.study_index(DAY, id).unwrap().marks[0].memo, "favorite");
    db.restore(other).unwrap();
    let bytes = db.export_json().unwrap();
    let mut copy = Library::open(dir.path().join("other.db")).unwrap();
    let plan = copy.preview_json(&bytes).unwrap();
    copy.restore_json(plan, &dir.path().join("before.db"))
        .unwrap();
    let s = copy.study_index(DAY, 0).unwrap();
    assert_eq!(s.members.len(), 4);
    assert_eq!(s.marks[0].quote, "apples");
    assert_eq!(s.today, (1, 1, 13));
    assert_eq!(s.total, (1, 13));
    assert_eq!(
        copy.recommendations(100, 22)
            .unwrap()
            .into_iter()
            .find(|r| r.0 == id)
            .unwrap()
            .1,
        "忘记了 · 优先回顾"
    );
    copy.mark(id, Action::Favorite, false).unwrap();
    assert_eq!(copy.study_index(DAY, 0).unwrap().members.len(), 3);
    copy.remove_notes(&copy.notes().unwrap()).unwrap();
    let empty = copy.study_index(DAY, 0).unwrap();
    assert!(empty.members.is_empty() && empty.marks.is_empty());
    assert_eq!(empty.total, (0, 0));
}

#[test]
fn study_rolls_back_stale_batches_and_scopes_search_before_paging() {
    let mut db = Library::open(":memory:").unwrap();
    let id = db.import("source.txt", "needle in a haystack", 0).unwrap();
    let label = label(&mut db, "tag", "topic");
    assert!(
        db.study_change(Change::Assign {
            ids: vec![id, -1],
            label,
            add: true
        })
        .is_err()
    );
    assert!(db.study_index(DAY, 0).unwrap().members.is_empty());
    assert!(
        db.study_change(Change::Flag {
            ids: vec![id, -1],
            field: "favorite".into(),
            value: true
        })
        .is_err()
    );
    let count = |db: &Library, scope: &str| {
        db.search_page(&db.search_in("needle", scope).unwrap(), 0)
            .unwrap()
            .total
    };
    assert_eq!(count(&db, "favorite"), 0);
    assert_eq!(count(&db, "rss"), 0);
    assert_eq!(count(&db, "file:source.txt"), 1);
    db.study_change(Change::Flag {
        ids: vec![id],
        field: "favorite".into(),
        value: true,
    })
    .unwrap();
    assert_eq!(count(&db, "favorite"), 1);
    assert_eq!(count(&db, "notes"), 1);
}

#[test]
fn version_eight_rolls_back_and_reopens_with_its_prior_data() {
    for fail in [true, false] {
        let dir = tempdir().unwrap();
        let path = dir.path().join("test.db");
        let sql = Connection::open(&path).unwrap();
        for migration in [
            include_str!("../migrations/001.sql"),
            include_str!("../migrations/002.sql"),
            include_str!("../migrations/003.sql"),
            include_str!("../migrations/004.sql"),
            include_str!("../migrations/005.sql"),
            include_str!("../migrations/006.sql"),
            include_str!("../migrations/007.sql"),
            include_str!("../migrations/008.sql"),
        ] {
            sql.execute_batch(migration).unwrap();
        }
        sql.execute_batch("INSERT INTO document(id,name) VALUES(1,'old.txt');INSERT INTO card VALUES(12,1,0,'old','','keep',0);INSERT INTO card_state(card_id,favorite) VALUES(12,1);").unwrap();
        if fail {
            sql.execute_batch("CREATE TABLE annotation(dummy INT)")
                .unwrap();
        }
        drop(sql);
        if fail {
            assert!(Library::open(&path).is_err());
            let sql = Connection::open(&path).unwrap();
            assert_eq!(
                sql.pragma_query_value(None, "user_version", |r| r.get::<_, i32>(0))
                    .unwrap(),
                8
            );
            assert!(sql.prepare("SELECT * FROM study_label").is_err());
        } else {
            let mut db = Library::open(&path).unwrap();
            label(&mut db, "folder", "Books/A");
            drop(db);
            let db = Library::open(&path).unwrap();
            assert_eq!(db.detail(12).unwrap(), "keep");
            assert!(db.shelf().unwrap().cards[0].favorite);
            assert_eq!(db.study_index(DAY, 0).unwrap().labels.len(), 1);
        }
        let snapshots = std::fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .filter(|f| f.file_name().to_string_lossy().contains("pre-v17"))
            .collect::<Vec<_>>();
        assert_eq!(snapshots.len(), 1);
        let old = Connection::open(snapshots[0].path()).unwrap();
        assert_eq!(
            old.pragma_query_value(None, "user_version", |r| r.get::<_, i32>(0))
                .unwrap(),
            8
        );
    }
}

#[test]
fn repeated_highlights_are_idempotent_and_memos_survive_unhighlight() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("study.db");
    let mut db = Library::open(&path).unwrap();
    let card = db.shelf().unwrap().cards[0].id;
    let mark = |start, memo: &str| Change::Annotate {
        id: 0,
        card,
        quote: "same".into(),
        memo: memo.into(),
        start,
        anchor: "md-0".into(),
    };
    let id = db.study_change(mark(0, "")).unwrap();
    assert_eq!(db.study_change(mark(0, "")).unwrap(), id);
    assert_eq!(db.study_change(mark(0, "my note")).unwrap(), id);
    let other = db.study_change(mark(20, "")).unwrap();
    // Simulate a duplicate from a previous version.
    Connection::open(&path).unwrap().execute(
        "INSERT INTO annotation(card_id,anchor,start,quote,memo) VALUES (?1,'md-0',0,'same','')",[card]).unwrap();
    assert_eq!(db.study_index(DAY, card).unwrap().marks.len(), 2);
    db.study_change(Change::Unhighlight { id, card }).unwrap();
    drop(db);
    let mut db = Library::open(&path).unwrap();
    let marks = db.study_index(DAY, 0).unwrap().marks;
    assert_eq!(marks.len(), 2);
    assert!(
        marks
            .iter()
            .any(|m| m.id == id && m.anchor.is_empty() && m.memo == "my note" && m.quote == "same")
    );
    assert!(marks.iter().any(|m| m.id == other && m.anchor == "md-0"));
    db.study_change(Change::Unhighlight { id: other, card })
        .unwrap();
    assert_eq!(db.study_index(DAY, card).unwrap().marks.len(), 1);
}

#[test]
fn create_and_apply_color_tag_is_atomic_and_scoped() {
    let dir = tempdir().unwrap();
    let mut db = Library::open(dir.path().join("tags.db")).unwrap();
    let cards = db.shelf().unwrap().cards;
    let id = cards[0].id;
    let create = |card, color| Change::CreateTag {
        card,
        color,
        name: "Review".into(),
    };
    assert!(db.study_change(create(-1, 1)).is_err());
    assert!(db.study_change(create(id, 6)).is_err());
    assert!(db.tags().unwrap().is_empty());
    let tag = db.study_change(create(id, 2)).unwrap();
    assert_eq!(db.tags().unwrap(), vec![(tag, "Review".into(), 2)]);
    assert!(db.study_change(create(cards[1].id, 3)).is_err());
    assert!(db.study_index(DAY, cards[1].id).unwrap().labels.is_empty());
    assert_eq!(
        db.study_index(DAY, id).unwrap().labels,
        vec![(tag, "tag".into(), "Review".into(), 2)]
    );
    db.study_change(Change::Assign {
        ids: vec![id],
        label: tag,
        add: false,
    })
    .unwrap();
    assert!(db.study_index(DAY, id).unwrap().labels.is_empty());
    assert_eq!(db.tags().unwrap().len(), 1);
}

#[test]
fn related_cards_use_tags_text_and_valid_backlinks_only() {
    let mut db = Library::open(":memory:").unwrap();
    db.import("one.md", "# Network\nTCP handshake", 0).unwrap();
    db.import("two.md", "# Other\n传输控制协议 TCP", 0).unwrap();
    let cards = db.shelf().unwrap().cards;
    let id = cards.iter().find(|c| c.title == "Network").unwrap().id;
    let other = cards.iter().find(|c| c.title == "Other").unwrap().id;
    let tag = label(&mut db, "tag", "Examples");
    db.study_change(Change::Assign {
        ids: vec![id, other],
        label: tag,
        add: true,
    })
    .unwrap();
    let link = |name: &str| Change::Annotate {
        id: 0,
        card: other,
        quote: String::new(),
        memo: format!("[[{id}|one.md · {name}]]"),
        anchor: String::new(),
        start: 0,
    };
    db.study_change(link("Wrong")).unwrap();
    assert!(db.related_cards(id, &[]).unwrap().incoming.is_empty());
    db.study_change(link("Network")).unwrap();
    let r = db
        .related_cards(id, &["TCP".into(), "控制协议".into()])
        .unwrap();
    assert_eq!(r.tags, vec![other]);
    assert_eq!(r.incoming, vec![other]);
    assert_eq!(r.hits, vec![vec![other], vec![other]]);
    assert!(db.related_cards(id, &["abc OR".into()]).is_err());
    db.study_change(Change::Flag {
        ids: vec![other],
        field: "dismissed".into(),
        value: true,
    })
    .unwrap();
    let hidden = db.related_cards(id, &["TCP".into()]).unwrap();
    assert!(hidden.tags.is_empty() && hidden.incoming.is_empty() && hidden.hits[0].is_empty());
}

#[test]
fn answer_cover_is_independent_of_highlights_and_survives_reopen() {
    let dir = tempdir().unwrap();
    let file = dir.path().join("study.db");
    let mut db = Library::open(&file).unwrap();
    db.import("one.md", "# Cards\nTCP handshake", 0).unwrap();
    let id = db
        .shelf()
        .unwrap()
        .cards
        .iter()
        .find(|c| c.title == "Cards")
        .unwrap()
        .id;
    let mark = |anchor: &str, memo: &str| Change::Annotate {
        id: 0,
        card: id,
        quote: "TCP".into(),
        memo: memo.into(),
        start: 0,
        anchor: anchor.into(),
    };
    let note = db.study_change(mark("md-0", "Keep")).unwrap();
    let cover = db.study_change(mark("cover:1:md-0", "")).unwrap();
    assert_ne!(note, cover);
    assert_eq!(db.study_change(mark("cover:1:md-0", "")).unwrap(), cover);
    db.study_change(Change::Unhighlight { card: id, id: note })
        .unwrap();
    drop(db);
    let mut db = Library::open(&file).unwrap();
    let rows = db.study_index(DAY, id).unwrap().marks;
    assert!(
        rows.iter()
            .any(|m| m.id == cover && m.anchor == "cover:1:md-0")
    );
    db.study_change(Change::Remove {
        card: id,
        id: cover,
    })
    .unwrap();
    let saved = db.study_index(DAY, id).unwrap().marks;
    assert_eq!(saved.len(), 1);
    assert_eq!(saved[0].memo, "Keep");
}

#[test]
fn relink_preserves_memos_and_rejects_stale_or_foreign_selections() {
    let mut db = Library::open(":memory:").unwrap();
    let id = db
        .import("guide.md", "# Intro\nport 1234\n# More\nport 4567", 0)
        .unwrap();
    for (prefix, memo) in [("", "local only"), ("cover:1:", "")] {
        let key = format!("{prefix}md-0");
        let mark = db
            .study_change(Change::Annotate {
                id: 0,
                card: id,
                quote: "1234".into(),
                memo: memo.into(),
                anchor: key.clone(),
                start: 5,
            })
            .unwrap();
        let move_to = |card, anchor: String| Change::Relink {
            id: mark,
            card,
            previous: (key.clone(), 5, "1234".into()),
            quote: "4567".into(),
            anchor,
            start: 7,
        };
        assert!(db.study_change(move_to(id + 1, key.clone())).is_err());
        assert!(
            db.study_change(move_to(
                id,
                if prefix.is_empty() {
                    "cover:1:md-0".into()
                } else {
                    "md-0".into()
                }
            ))
            .is_err()
        );
        assert!(db.study_change(move_to(id, key.clone())).is_ok());
        assert!(db.study_change(move_to(id, key.clone())).is_err());
        let saved = db
            .study_index(DAY, id)
            .unwrap()
            .marks
            .into_iter()
            .find(|v| v.id == mark)
            .unwrap();
        assert_eq!(
            (
                saved.memo.as_str(),
                saved.quote.as_str(),
                saved.start,
                saved.anchor
            ),
            (memo, "4567", 7, key)
        );
    }
}
