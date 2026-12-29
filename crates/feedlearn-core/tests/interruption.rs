//! Every fault is confined to a newly created synthetic library.
use feedlearn_core::{Action, Library};
use rusqlite::Connection;
use std::process::Command;

fn check_recovery(path: &std::path::Path) {
    let _library = Library::open(path).unwrap();
    let db = Connection::open(path).unwrap();
    let check: String = db
        .query_row("PRAGMA quick_check", [], |r| r.get(0))
        .unwrap();
    assert_eq!(check, "ok");
    let saved: i64 = db
        .query_row(
            "SELECT count(*) FROM card_state s JOIN card c ON s.card_id=c.id
         JOIN document d ON c.document_id=d.id WHERE d.name='wal.txt' AND s.favorite=1",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(saved, 1);
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM sqlite_master WHERE name='uncommitted'",
            [],
            |r| r.get::<_, i64>(0)
        )
        .unwrap(),
        0
    );
}

fn seed(path: &std::path::Path) -> Library {
    std::fs::File::create_new(path).unwrap();
    let mut lib = Library::open(path).unwrap();
    let id = lib.import("wal.txt", "keep the committed mark", 0).unwrap();
    lib.mark(id, Action::Favorite, true).unwrap();
    lib
}

#[test]
fn interrupted_write_keeps_only_committed_changes() {
    const CHILD: &str = "FEEDLEARN_TEST_WAL_DIRECTORY";
    if let Some(dir) = std::env::var_os(CHILD) {
        let path = std::path::Path::new(&dir).join("crash.db");
        let _library = seed(&path);
        let db = Connection::open(path).unwrap();
        let mode: String = db
            .query_row("PRAGMA journal_mode", [], |r| r.get(0))
            .unwrap();
        assert_eq!(mode, "wal");
        db.execute_batch(
            "PRAGMA cache_size=8; BEGIN IMMEDIATE;
            UPDATE card_state SET favorite=0;
            CREATE TABLE uncommitted AS SELECT zeroblob(1048576) AS payload;",
        )
        .unwrap();
        // Skip destructors and leave real WAL pages for the next process.
        std::process::exit(73);
    }
    let dir = tempfile::tempdir().unwrap();
    let status = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "interrupted_write_keeps_only_committed_changes"])
        .env(CHILD, dir.path())
        .status()
        .unwrap();
    assert_eq!(status.code(), Some(73));
    assert!(dir.path().join("crash.db-wal").metadata().unwrap().len() > 0);
    check_recovery(&dir.path().join("crash.db"));
}

#[test]
fn full_database_rolls_back_and_reopens() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("full.db");
    {
        let _library = seed(&path);
        let db = Connection::open(&path).unwrap();
        let pages: i64 = db.query_row("PRAGMA page_count", [], |r| r.get(0)).unwrap();
        db.execute_batch(&format!(
            "PRAGMA max_page_count={}; BEGIN IMMEDIATE;
            UPDATE card_state SET favorite=0; CREATE TABLE uncommitted(payload BLOB);",
            pages + 4
        ))
        .unwrap();
        let err = db
            .execute("INSERT INTO uncommitted VALUES(zeroblob(1048576))", [])
            .unwrap_err();
        assert_eq!(err.sqlite_error_code(), Some(rusqlite::ErrorCode::DiskFull));
        assert!(db.is_autocommit());
    }
    check_recovery(&path);
    let mut lib = Library::open(&path).unwrap();
    lib.import("recovered.txt", "new content", 0).unwrap();
    drop(lib);
    check_recovery(&path);
}
