//! Per-library, per-Windows-user addresses. No credentials or access policy.
//! The archive and sync writers only include feedlearn.db and managed assets.
use rusqlite::{Connection, OpenFlags, OptionalExtension, params};
use std::path::{Path, PathBuf};

const FAILED: &str = "无法保存本机原件位置，请检查知识库目录的写入权限";
const NAME: &str = "originals-local.db";

fn slot(key: &str) -> String {
    let user = std::env::var_os("USERPROFILE").unwrap_or_default();
    feedlearn_core::media::digest(format!("FeedLearn:original:v1:{user:?}:{key}").as_bytes())
}

fn open(root: &Path, write: bool) -> Result<Connection, String> {
    let path = root.join(NAME);
    if !root.is_absolute()
        || !super::storage::local_entry(root, true)
        || path.try_exists().unwrap_or(true) && !super::storage::local_entry(&path, false)
    {
        return Err(FAILED.into());
    }
    let mode = if write {
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE
    } else {
        OpenFlags::SQLITE_OPEN_READ_ONLY
    };
    let db = Connection::open_with_flags(path, mode | OpenFlags::SQLITE_OPEN_NOFOLLOW)
        .map_err(|_| FAILED)?;
    db.execute_batch("PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON;")
        .map_err(|_| FAILED)?;
    if write {
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS original(slot TEXT PRIMARY KEY, address BLOB NOT NULL);",
        )
        .map_err(|_| FAILED)?;
    }
    Ok(db)
}

pub fn lookup(root: &Path, key: &str) -> Option<PathBuf> {
    let slot = slot(key);
    let db = open(root, false).ok()?;
    let sealed: Vec<u8> = db
        .query_row(
            "SELECT address FROM original WHERE slot=? AND length(address)<=262144",
            [&slot],
            |r| r.get(0),
        )
        .optional()
        .ok()??;
    let plain = super::dav::protect(&sealed, false).ok()?;
    let (owner, path): (String, PathBuf) = serde_json::from_slice(&plain).ok()?;
    (owner == slot).then_some(path)
}

pub fn save(root: &Path, key: &str, path: &Path) -> Result<(), String> {
    let slot = slot(key);
    let data = serde_json::to_vec(&(&slot, path)).map_err(|_| FAILED)?;
    let sealed = super::dav::protect(&data, true).map_err(|_| FAILED)?;
    open(root, true)?
        .execute(
            "INSERT OR REPLACE INTO original(slot,address) VALUES(?1,?2)",
            params![slot, sealed.as_slice()],
        )
        .map_err(|_| FAILED)?;
    Ok(())
}
pub fn forget(root: &Path, keys: &[String]) -> Result<(), String> {
    if !root.join(NAME).is_file() {
        return Ok(());
    }
    let mut db = open(root, true)?;
    let tx = db.transaction().map_err(|_| FAILED)?;
    for key in keys {
        tx.execute("DELETE FROM original WHERE slot=?", [slot(key)])
            .map_err(|_| FAILED)?;
    }
    tx.commit().map_err(|_| FAILED)?;
    Ok(())
}

#[test]
fn location_is_bound_to_profile_document_and_library() {
    let dir = tempfile::tempdir().unwrap();
    let other = tempfile::tempdir().unwrap();
    let path = dir.path().join("原始笔记.md");
    save(dir.path(), "42:note", &path).unwrap();
    assert_eq!(lookup(dir.path(), "42:note"), Some(path.clone()));
    assert_eq!(lookup(dir.path(), "43:note"), None);
    assert_eq!(lookup(other.path(), "42:note"), None);
    let bytes = std::fs::read(dir.path().join(NAME)).unwrap();
    assert!(!String::from_utf8_lossy(&bytes).contains("原始笔记.md"));
    forget(dir.path(), &["42:note".into()]).unwrap();
    assert!(lookup(dir.path(), "42:note").is_none());
}
