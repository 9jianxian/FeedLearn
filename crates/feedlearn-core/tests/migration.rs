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
        .find(|e| e.file_name().to_string_lossy().contains("pre-v6"))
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
    assert_eq!(version(&Connection::open(&path).unwrap()), 6);
    assert_eq!(
        Library::open(path).unwrap().index().unwrap().documents[0].0,
        8
    );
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
    db.execute_batch("PRAGMA user_version=7").unwrap();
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
        .filter(|e| e.file_name().to_string_lossy().contains("pre-v6"))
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
        .find(|e| e.file_name().to_string_lossy().contains("pre-v6"))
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
    assert_eq!(version(&Connection::open(&path).unwrap()), 6);
}
