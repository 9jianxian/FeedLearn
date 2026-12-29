use feedlearn_core::{Error, Library};
use rusqlite::Connection;
use tempfile::tempdir;

#[test]
fn v1_upgrade_snapshot_and_reopen() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("old.db");
    let db = Connection::open(&path).unwrap();
    db.execute_batch(include_str!("../migrations/001.sql"))
        .unwrap();
    db.execute_batch(
        "PRAGMA journal_mode=WAL; INSERT INTO document(id,name) VALUES(8,'legacy.md');
      INSERT INTO card VALUES(91,8,0,'A','','alpha',0),(92,8,1,'B','','beta',1);
      INSERT INTO card_state(card_id,favorite,last_read) VALUES(91,1,100),(92,1,101);
      INSERT INTO resume VALUES(1,91);",
    )
    .unwrap();
    let upgrade = Library::open(&path).unwrap();
    assert_eq!(upgrade.shelf().unwrap().current, Some(91));
    assert!(upgrade.shelf().unwrap().cards[0].favorite);
    assert_eq!(upgrade.archive_detail(92).unwrap(), "beta");
    drop(upgrade);
    drop(db);
    let copy = std::fs::read_dir(dir.path())
        .unwrap()
        .flatten()
        .find(|e| e.file_name().to_string_lossy().contains("pre-v17"))
        .unwrap()
        .path();
    let snapshot = Connection::open(copy).unwrap();
    assert_eq!(version(&snapshot), 1);
    assert_eq!(
        snapshot
            .query_row(
                "SELECT last_read FROM card_state WHERE card_id=92",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
        101
    );
    assert_eq!(version(&Connection::open(&path).unwrap()), 17);
    assert_eq!(
        Library::open(path).unwrap().index().unwrap().documents[0].0,
        8
    );
}

#[test]
fn v10_upgrade_preserves_unknown_dates_and_records_new_imports() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("before.db");
    let mut old = Library::open(&path).unwrap();
    old.import("before.txt", "one", 0).unwrap();
    drop(old);
    let sql = Connection::open(&path).unwrap();
    sql.execute_batch("DROP INDEX archived_by_document; DROP INDEX document_history; DROP TABLE document_snapshot; DROP TABLE passage_check; DROP TABLE note_context; DROP TABLE import_change; DROP TABLE document_progress; DROP TRIGGER date_flags; DROP TABLE flag_dates; DROP TABLE shelf_layout; DROP TABLE reading_anchor; DROP TRIGGER record_arrival; DROP TABLE document_arrival; PRAGMA user_version=10; CREATE TRIGGER record_arrival AFTER INSERT ON document BEGIN SELECT 1; END;").unwrap();
    drop(sql);
    assert!(Library::open(&path).is_err());
    let sql = Connection::open(&path).unwrap();
    assert_eq!(version(&sql), 10);
    assert!(sql.prepare("SELECT * FROM document_arrival").is_err());
    sql.execute_batch("DROP TRIGGER record_arrival").unwrap();
    drop(sql);
    let mut db = Library::open(&path).unwrap();
    assert!(db.study_index("2026-01-01", 0).unwrap().arrivals.is_empty());
    db.import("after.txt", "two", 0).unwrap();
    drop(db);
    let db = Library::open(&path).unwrap();
    let arrivals = db.study_index("2026-01-01", 0).unwrap().arrivals;
    assert_eq!(arrivals.len(), 1);
    assert_eq!(arrivals[0].0, "after.txt");
    assert!(arrivals[0].1 > 0);
}

#[test]
fn v11_upgrade_failure_rolls_back_then_reopens_and_keeps_dates() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("v11.db");
    let db = feedlearn_core::Library::open(&path).unwrap();
    let id = db.index().unwrap().cards[0].0;
    drop(db);
    let legacy = Connection::open(&path).unwrap();
    legacy.execute_batch("DROP INDEX archived_by_document; DROP INDEX document_history; DROP TABLE document_snapshot; DROP TABLE passage_check; DROP TABLE note_context; DROP TABLE import_change; DROP TABLE document_progress; DROP TRIGGER date_flags; DROP TABLE flag_dates; DROP TABLE shelf_layout; DROP TABLE reading_anchor; PRAGMA user_version=11; CREATE TABLE reading_anchor(bad);").unwrap();
    assert!(feedlearn_core::Library::open(&path).is_err());
    assert_eq!(version(&legacy), 11);
    assert!(legacy.prepare("SELECT * FROM flag_dates").is_err());
    legacy.execute_batch("DROP TABLE reading_anchor").unwrap();
    drop(legacy);
    let mut db = feedlearn_core::Library::open(&path).unwrap();
    assert!(db.flag_dates().unwrap().is_empty());
    db.mark(id, feedlearn_core::Action::Favorite, true).unwrap();
    db.save_layout("book").unwrap();
    db.save_anchor(id, 99, 49).unwrap();
    drop(db);
    let db = feedlearn_core::Library::open(&path).unwrap();
    assert!(db.flag_dates().unwrap()[0].1 > 0);
    assert_eq!(db.shelf_layout().unwrap().as_deref(), Some("book"));
    assert_eq!(db.anchor().unwrap(), Some((id, 99, 49)));
}
fn version(db: &Connection) -> i64 {
    db.query_row("PRAGMA user_version", [], |r| r.get(0))
        .unwrap()
}

#[test]
fn migration_failure_rolls_back_and_newer_versions_are_rejected() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("old.db");
    let db = Connection::open(&path).unwrap();
    db.execute_batch(include_str!("../migrations/001.sql"))
        .unwrap();
    db.execute_batch("CREATE TABLE folder_source(dummy INTEGER);")
        .unwrap();
    assert!(Library::open(&path).is_err());
    assert_eq!(version(&db), 1);
    assert!(db.prepare("SELECT * FROM folder_root").is_err());
    db.execute_batch("PRAGMA user_version=18").unwrap();
    assert!(matches!(Library::open(&path), Err(Error::Version)));
}

#[test]
fn v2_upgrade_indexes_existing_cards_and_keeps_folder_and_resume() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("notes.db");
    let conn = Connection::open(&path).unwrap();
    conn.execute_batch(include_str!("../migrations/001.sql"))
        .unwrap();
    conn.execute_batch(include_str!("../migrations/002.sql"))
        .unwrap();
    conn.execute_batch(
        "INSERT INTO document(id,name) VALUES(1,'a.md');
        INSERT INTO card VALUES(7,1,0,'a','','token_ABC',0);
        INSERT INTO card_state(card_id,mastered) VALUES(7,1);
        INSERT INTO folder_root VALUES(2,'root');
        INSERT INTO folder_source VALUES(1,2,'a.md',zeroblob(32));
        INSERT INTO resume VALUES(1,7);
        CREATE TABLE card_search(dummy INTEGER);",
    )
    .unwrap();
    assert!(Library::open(&path).is_err());
    assert_eq!(version(&conn), 2);
    assert!(conn.prepare("SELECT later FROM card_state").is_err());
    conn.execute_batch("DROP TABLE card_search").unwrap();
    drop(conn);
    let mut db = Library::open(&path).unwrap();
    db.mark(7, feedlearn_core::Action::Later, true).unwrap();
    drop(db);
    let db = Library::open(&path).unwrap();
    assert_eq!(db.folders().unwrap(), ["root"]);
    assert_eq!(db.index().unwrap().current, Some(7));
    assert_eq!(db.index().unwrap().cards[0].4, 10);
    assert_eq!(
        db.search_page(&db.search("token_abc").unwrap(), 0)
            .unwrap()
            .rows[0]
            .id,
        7
    );
    for entry in std::fs::read_dir(dir.path())
        .unwrap()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().contains("pre-v17"))
    {
        let copy = Connection::open(entry.path()).unwrap();
        assert_eq!(version(&copy), 2);
        assert_eq!(
            copy.query_row("SELECT card_id FROM resume", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            7
        );
    }
}

#[test]
fn v3_upgrade_preserves_search_and_rolls_back_failed_schema() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("old.db");
    let db = Connection::open(&path).unwrap();
    db.execute_batch(include_str!("../migrations/001.sql"))
        .unwrap();
    db.execute_batch(include_str!("../migrations/002.sql"))
        .unwrap();
    db.execute_batch(include_str!("../migrations/003.sql"))
        .unwrap();
    db.execute_batch("INSERT INTO document(id,name) VALUES(1,'a.md'); INSERT INTO card VALUES(7,1,0,'a','','全文检索',0);
        INSERT INTO card_state(card_id,later) VALUES(7,1);
        CREATE TABLE rss_item(dummy INTEGER);").unwrap();
    assert!(Library::open(&path).is_err());
    assert_eq!(version(&db), 3);
    assert!(db.prepare("SELECT * FROM rss_source").is_err());
    db.execute_batch("DROP TABLE rss_item").unwrap();
    drop(db);
    drop(Library::open(&path).unwrap());
    let db = Library::open(&path).unwrap();
    assert_eq!(db.index().unwrap().cards[0].4, 8);
    assert_eq!(
        db.search_page(&db.search("全文检索").unwrap(), 0)
            .unwrap()
            .rows[0]
            .id,
        7
    );
    assert!(db.subscriptions().unwrap().is_empty());
    let snapshot = std::fs::read_dir(dir.path())
        .unwrap()
        .flatten()
        .find(|e| e.file_name().to_string_lossy().contains("pre-v17"))
        .unwrap();
    assert_eq!(version(&Connection::open(snapshot.path()).unwrap()), 3);
}

#[test]
fn v4_refreshes_cached_feeds_once_after_upgrade_and_rolls_back_on_error() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("old.db");
    let db = Connection::open(&path).unwrap();
    for migration in [
        include_str!("../migrations/001.sql"),
        include_str!("../migrations/002.sql"),
        include_str!("../migrations/003.sql"),
        include_str!("../migrations/004.sql"),
    ] {
        db.execute_batch(migration).unwrap();
    }
    db.execute_batch("INSERT INTO document(id,name) VALUES(1,'RSS/1 · test');
        INSERT INTO rss_source(document_id,url,title,etag,modified) VALUES(1,'https://example.org/rss','test','etag','date');
        INSERT INTO card VALUES(7,1,0,'a','','旧摘要',0);
        INSERT INTO card_state(card_id,later) VALUES(7,1);
        INSERT INTO rss_item(card_id,source_id,identity,published) VALUES(7,1,'a',0);
        CREATE TABLE rss_rules(dummy INTEGER);").unwrap();
    assert!(Library::open(&path).is_err());
    assert_eq!(version(&db), 4);
    assert!(db.prepare("SELECT content FROM rss_item").is_err());
    db.execute_batch("DROP TABLE rss_rules").unwrap();
    drop(db);
    let mut db = Library::open(&path).unwrap();
    assert_eq!(db.detail(7).unwrap(), "旧摘要");
    let job = db.refresh_requests(None).unwrap().pop().unwrap();
    assert!(job.etag.is_none() && job.modified.is_none());
    let feed = feedlearn_core::feeds::parse_feed(
        b"<feed><title>test</title><entry><id>a</id><content>restored</content></entry></feed>",
        &job.url,
    )
    .unwrap();
    assert_eq!(
        db.apply_refresh(
            &job,
            Ok(feedlearn_core::feeds::Response::Fresh {
                feed,
                etag: Some("again".into()),
                modified: None
            })
        )
        .unwrap(),
        0
    );
    drop(db);
    let db = Library::open(&path).unwrap();
    assert_eq!(db.detail(7).unwrap(), "restored");
    assert_eq!(db.index().unwrap().cards[0].4, 8);
    assert_eq!(
        db.refresh_requests(None).unwrap()[0].etag.as_deref(),
        Some("again")
    );
}

#[test]
fn v5_migration_keeps_cache_and_starts_offline() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("v5.db");
    let conn = Connection::open(&path).unwrap();
    for sql in [
        include_str!("../migrations/001.sql"),
        include_str!("../migrations/002.sql"),
        include_str!("../migrations/003.sql"),
        include_str!("../migrations/004.sql"),
        include_str!("../migrations/005.sql"),
    ] {
        conn.execute_batch(sql).unwrap();
    }
    conn.execute_batch("INSERT INTO document(id,name) VALUES(1,'RSS/1 · test');
       INSERT INTO rss_source(document_id,url,title) VALUES(1,'https://example.org/feed','test');
       INSERT INTO card VALUES(7,1,0,'a','','摘录',0);
       INSERT INTO card_state(card_id,later) VALUES(7,1);
       INSERT INTO rss_item(card_id,source_id,identity,published,content) VALUES(7,1,'a',0,'缓存正文');
       CREATE TABLE refresh_settings(dummy INTEGER);").unwrap();
    assert!(Library::open(&path).is_err());
    assert_eq!(version(&conn), 5);
    conn.execute_batch("DROP TABLE refresh_settings").unwrap();
    drop(conn);
    drop(Library::open(&path).unwrap());
    let db = Library::open(&path).unwrap();
    assert_eq!(db.refresh_interval().unwrap(), 0);
    assert!(db.due_requests().unwrap().is_empty());
    assert_eq!(db.detail(7).unwrap(), "缓存正文");
    assert_eq!(db.index().unwrap().cards[0].4, 8);
    assert_eq!(version(&Connection::open(&path).unwrap()), 17);
}

#[test]
fn v6_pdf_upgrade_rolls_back_preserves_page_and_reopens() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("v6.db");
    let old = Connection::open(&path).unwrap();
    for sql in [
        include_str!("../migrations/001.sql"),
        include_str!("../migrations/002.sql"),
        include_str!("../migrations/003.sql"),
        include_str!("../migrations/004.sql"),
        include_str!("../migrations/005.sql"),
        include_str!("../migrations/006.sql"),
    ] {
        old.execute_batch(sql).unwrap();
    }
    old.execute_batch(
        "PRAGMA journal_mode=WAL;
        INSERT INTO document(id,name) VALUES(1,'book.pdf');
        INSERT INTO card VALUES(2,1,0,'标题','PDF · 第 18 页','中文',0);
        INSERT INTO card_state(card_id,favorite) VALUES(2,1);
        INSERT INTO resume VALUES(1,2);
        CREATE TABLE reading_settings(dummy INTEGER);",
    )
    .unwrap();
    assert!(Library::open(&path).is_err());
    assert_eq!(version(&old), 6);
    assert!(old.prepare("SELECT * FROM pdf_rules").is_err());
    old.execute_batch("DROP TABLE reading_settings").unwrap();
    drop(old);
    let db = Library::open(&path).unwrap();
    assert_eq!(db.pdf_rules("book.pdf").unwrap(), Default::default());
    assert_eq!(db.article_quota().unwrap(), 3);
    assert!(db.set_article_quota(0).is_err());
    assert!(db.set_article_quota(10).is_err());
    db.set_article_quota(6).unwrap();
    drop(db);
    let db = Library::open(&path).unwrap();
    assert_eq!(db.article_quota().unwrap(), 6);
    assert_eq!(db.index().unwrap().current, Some(2));
    assert!(db.shelf().unwrap().cards[0].favorite);
    assert_eq!(
        db.pdf_card(2).unwrap(),
        ("PDF · 第 18 页".into(), "中文".into())
    );
    assert_eq!(version(&Connection::open(&path).unwrap()), 17);
    let copies: Vec<_> = std::fs::read_dir(dir.path())
        .unwrap()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().contains("pre-v17"))
        .collect();
    assert_eq!(copies.len(), 2);
    for copy in copies {
        let old = Connection::open(copy.path()).unwrap();
        assert_eq!(version(&old), 6);
        assert_eq!(
            old.query_row("SELECT body FROM card WHERE id=2", [], |r| r
                .get::<_, String>(0))
                .unwrap(),
            "中文"
        );
    }
}

#[test]
fn v12_progress_upgrade_and_rollback_preserve_old_state() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("book.db");
    let db = Library::open(&path).unwrap();
    drop(db);
    let old = Connection::open(&path).unwrap();
    old.execute_batch(
        "DROP INDEX archived_by_document; DROP INDEX document_history; DROP TABLE document_snapshot; DROP TABLE passage_check; DROP TABLE note_context; DROP TABLE import_change; DROP TABLE document_progress;PRAGMA user_version=12;CREATE TABLE document_progress(bad);",
    )
    .unwrap();
    assert!(Library::open(&path).is_err());
    assert_eq!(version(&old), 12);
    old.execute_batch("DROP TABLE document_progress").unwrap();
    drop(old);
    let mut db = Library::open(&path).unwrap();
    db.save_progress(1, 44, 55, 0).unwrap();
    drop(db);
    let db = Library::open(&path).unwrap();
    assert_eq!(db.progress_for(2).unwrap().unwrap().0, 1);
    assert_eq!(db.anchor().unwrap(), Some((1, 44, 55)));
    assert!(
        std::fs::read_dir(dir.path()).unwrap().flatten().any(|e| e
            .file_name()
            .to_string_lossy()
            .contains("pre-v17")
            && version(&Connection::open(e.path()).unwrap()) == 12)
    );
}

#[test]
fn v13_upgrade_changes_only_include_new_or_edited_text() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("change.db");
    let mut lib = Library::open(&path).unwrap();
    lib.import("notes.md", "# One\nhello\n# Two\nworld", 0)
        .unwrap();
    assert_eq!(lib.import_changes().unwrap().len(), 2);
    drop(lib);
    let conn = Connection::open(&path).unwrap();
    conn.execute_batch(
        "DROP INDEX archived_by_document; DROP INDEX document_history; DROP TABLE document_snapshot; DROP TABLE passage_check; DROP TABLE note_context; DROP TABLE import_change;PRAGMA user_version=13;CREATE TABLE import_change(bad)",
    )
    .unwrap();
    assert!(Library::open(&path).is_err());
    assert_eq!(version(&conn), 13);
    conn.execute_batch("DROP TABLE import_change").unwrap();
    drop(conn);
    let mut db = Library::open(&path).unwrap();
    assert!(db.import_changes().unwrap().is_empty());
    db.import(
        "notes.md",
        "# Two\nworld\n# One\nhello again\n# Three\nthird",
        1,
    )
    .unwrap();
    let changes = db.import_changes().unwrap();
    assert_eq!(changes.len(), 2);
    assert!(!changes[0].1 && changes[1].1);
    assert!(db.import("notes.md", "# Bad\nbad", 1).is_err());
    drop(db);
    assert_eq!(
        Library::open(&path).unwrap().import_changes().unwrap(),
        changes
    );
}

#[test]
fn clips_are_plain_text_and_do_not_replace_the_last_import() {
    let dir = tempdir().unwrap();
    let mut lib = Library::open(dir.path().join("clips.db")).unwrap();
    lib.import("first.md", "# title\nfirst", 0).unwrap();
    let changed = lib.import_changes().unwrap();
    let before = lib.index().unwrap().current;
    let text = "# title\n\n    echo hi\n\nblock 2";
    let id = lib.collect_text(text).unwrap();
    assert_eq!(lib.detail(id).unwrap(), text);
    assert_eq!(before, lib.index().unwrap().current);
    assert_eq!(lib.import_changes().unwrap(), changed);
    assert!(lib.collect_text("   ").is_err());
}

#[test]
fn v16_upgrade_keeps_wal_and_archives_and_rolls_back_both_indexes() {
    for fail in [false, true] {
        let dir = tempdir().unwrap();
        let path = dir.path().join("v16.db");
        let mut db = Library::open(&path).unwrap();
        let id = db.import("old.md", "# Retired\nOriginal", 0).unwrap();
        drop(db);
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            "DROP INDEX archived_by_document;DROP INDEX document_history; PRAGMA user_version=16;",
        )
        .unwrap();
        conn.execute("UPDATE card SET archived=1 WHERE id=?", [id])
            .unwrap();
        conn.execute("UPDATE card_state SET favorite=1 WHERE card_id=?", [id])
            .unwrap();
        if fail {
            conn.execute_batch("CREATE TABLE document_history(bad)")
                .unwrap();
            assert!(Library::open(&path).is_err());
            assert_eq!(version(&conn), 16);
            assert!(
                conn.prepare(
                    "SELECT id FROM card INDEXED BY archived_by_document WHERE archived=1"
                )
                .is_err()
            );
            conn.execute_batch("DROP TABLE document_history").unwrap();
        }
        let archive = Library::open(&path).unwrap();
        assert_eq!(version(&conn), 17);
        assert!(archive.archive_page("", 0).unwrap()[0].favorite);
        assert_eq!(archive.archive_detail(id).unwrap(), "Original");
        drop(archive);
        drop(conn);
        let reopened = Library::open(&path).unwrap();
        assert_eq!(reopened.archive_count().unwrap(), 1);
        let snapshots: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains("pre-v17"))
            .collect();
        assert_eq!(snapshots.len(), if fail { 2 } else { 1 });
        let old = Connection::open(snapshots[0].path()).unwrap();
        assert_eq!(version(&old), 16);
        assert_eq!(old.query_row("SELECT favorite FROM card_state JOIN card ON card.id=card_id WHERE id=? AND archived=1",[id],|r|r.get::<_,i64>(0)).unwrap(),1);
    }
}
