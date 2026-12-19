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
        .find(|e| e.file_name().to_string_lossy().contains("pre-v2"))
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
    assert_eq!(version(&Connection::open(&path).unwrap()), 2);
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
    db.execute_batch("PRAGMA user_version=3").unwrap();
    assert!(matches!(Library::open(&path), Err(Error::Version)));
}
