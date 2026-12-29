//! Seed a synthetic legacy profile or verify a packaged app's database read-only.
use rusqlite::{Connection, OpenFlags};

fn main() -> rusqlite::Result<()> {
    let path = std::env::args_os().nth(1).expect("expected test database");
    let mode = std::env::args_os().nth(2).unwrap_or_default();
    if mode == "--seed-legacy" {
        std::fs::File::create_new(&path).expect("only seed a new test file");
        let mut library = feedlearn_core::Library::open(path).unwrap();
        let id = library.import("smoke.txt", "migration marker", 0).unwrap();
        library
            .mark(id, feedlearn_core::Action::Favorite, true)
            .unwrap();
        return Ok(());
    }
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let integrity: String = db.query_row("PRAGMA quick_check", [], |row| row.get(0))?;
    assert_eq!(integrity, "ok");
    let version: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
    assert_eq!(
        version, 17,
        "Reading position and shelf migrations must be installed"
    );
    let count: i64 = db.query_row(
        "SELECT count(*) FROM card c JOIN document d ON c.document_id=d.id
         JOIN card_state s ON s.card_id=c.id WHERE d.sample=1 AND c.archived=0",
        [],
        |row| row.get(0),
    )?;
    assert_eq!(count, 6, "expected all six initial cards and their states");
    if mode == "--migrated" {
        let marked: i64 = db.query_row(
            "SELECT count(*) FROM document d JOIN card c ON c.document_id=d.id
             JOIN card_state s ON s.card_id=c.id WHERE d.name='smoke.txt' AND s.favorite=1",
            [],
            |row| row.get(0),
        )?;
        assert_eq!(marked, 1, "must preserve the legacy note and its favorite");
    }
    Ok(())
}
