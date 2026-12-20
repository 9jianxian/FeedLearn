//! Inspect a packaged app's fresh test database without creating or repairing it.
use rusqlite::{Connection, OpenFlags};

fn main() -> rusqlite::Result<()> {
    let path = std::env::args_os().nth(1).expect("expected test database");
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let integrity: String = db.query_row("PRAGMA quick_check", [], |row| row.get(0))?;
    assert_eq!(integrity, "ok");
    let version: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
    assert_eq!(version, 3, "search and review migration must be installed");
    let count: i64 = db.query_row(
        "SELECT count(*) FROM card c JOIN document d ON c.document_id=d.id
         JOIN card_state s ON s.card_id=c.id WHERE d.sample=1 AND c.archived=0",
        [],
        |row| row.get(0),
    )?;
    assert_eq!(count, 6, "expected all six initial cards and their states");
    Ok(())
}
