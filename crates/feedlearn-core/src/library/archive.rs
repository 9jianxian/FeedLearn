//! A consistent, directly openable library. Never recurse into unrelated files,
//! credentials, journals or previous backups alongside the live database.
use super::{Error, Library, Result, folder::check_path};
use rusqlite::{Connection, OpenFlags};
use std::{
    fs::{self, File},
    io::{self, BufWriter, Read, Write},
    path::Path,
};
use zip::{ZipArchive, ZipWriter, write::SimpleFileOptions};
pub const LIMIT: u64 = 8 * 1024 * 1024 * 1024;
const MAX_FILES: usize = 100_000;
const DB: &str = "library/feedlearn.db";
fn key(name: &str) -> bool {
    name.len() == 64
        && name
            .bytes()
            .all(|c| c.is_ascii_digit() || matches!(c, b'a'..=b'f'))
}
fn valid(name: &str) -> bool {
    name == DB
        || ["library/cache/", "library/assets/"]
            .iter()
            .any(|prefix| name.strip_prefix(prefix).is_some_and(key))
}
fn schema(db: &Connection) -> Result<Vec<String>> {
    let mut q=db.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type,name")?;
    Ok(q.query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?)
}

/// Called on a worker. The read-only SQLite connection sees committed WAL pages.
pub fn pack(root: &Path, output: &Path) -> Result<()> {
    write_archive(root, output, true).map(|_| ())
}

/// Stable uncompressed database pages keep a small edit local to its transfer blocks.
pub fn pack_incremental(root: &Path, output: &Path) -> Result<Vec<u8>> {
    write_archive(root, output, false)
}

fn write_archive(root: &Path, output: &Path, compress: bool) -> Result<Vec<u8>> {
    let source = root.join("feedlearn.db");
    check_path(&source)?;
    let work = tempfile::tempdir_in(output.parent().ok_or(Error::Folder)?)?;
    let snapshot = work.path().join("snapshot");
    let db = Connection::open_with_flags(&source, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    db.busy_timeout(std::time::Duration::from_secs(5))?;
    db.backup(rusqlite::MAIN_DB, &snapshot, None)?;
    drop(db);
    let db = Library::open_existing(&snapshot)?;
    db.verify_profile()?;
    let baseline = if compress {
        vec![]
    } else {
        db.learning_base()?
    };
    let mut paths = vec![(DB.to_owned(), snapshot)];
    for digest in db.assets()? {
        if !key(&digest) {
            return Err(Error::Incomplete);
        }
        paths.push((
            format!("library/assets/{digest}"),
            root.join("assets").join(digest),
        ));
    }
    drop(db);
    let cache = root.join("cache");
    if cache.try_exists()? {
        check_path(&cache)?;
        for entry in fs::read_dir(cache)? {
            let item = entry?;
            if let Some(id) = item.file_name().to_str().filter(|s| key(s)) {
                paths.push((format!("library/cache/{id}"), item.path()));
                if paths.len() > MAX_FILES {
                    return Err(Error::ArchiveSize);
                }
            }
        }
    }
    if paths.len() > MAX_FILES {
        return Err(Error::ArchiveSize);
    }
    paths.sort();
    let mut remaining = LIMIT;
    let mut writer = ZipWriter::new(BufWriter::new(File::create_new(output)?));
    for (name, path) in paths {
        check_path(&path)?;
        let mut file = File::open(path)?;
        let size = file.metadata()?.len();
        remaining = remaining.checked_sub(size).ok_or(Error::ArchiveSize)?;
        let method = if compress && name == DB {
            zip::CompressionMethod::Deflated
        } else {
            zip::CompressionMethod::Stored
        };
        writer
            .start_file(
                &name,
                SimpleFileOptions::default()
                    .compression_method(method)
                    .large_file(size >= u32::MAX as u64),
            )
            .map_err(|_| Error::Archive)?;
        if name.starts_with("library/assets/") {
            use sha2::{Digest, Sha256};
            let mut hash = Sha256::new();
            let mut buf = [0; 65536];
            let mut total = 0;
            loop {
                let n = file.read(&mut buf)?;
                if n == 0 {
                    break;
                }
                total += n as u64;
                if total > size {
                    return Err(Error::Incomplete);
                }
                hash.update(&buf[..n]);
                writer.write_all(&buf[..n])?;
            }
            if total != size
                || !name.ends_with(
                    &hash
                        .finalize()
                        .iter()
                        .map(|b| format!("{b:02x}"))
                        .collect::<String>(),
                )
            {
                return Err(Error::Incomplete);
            }
        } else if io::copy(&mut file.take(size + 1), &mut writer)? != size {
            return Err(Error::Incomplete);
        }
    }
    let mut file = writer.finish().map_err(|_| Error::Archive)?;
    file.flush()?;
    if file.get_ref().metadata()?.len() > LIMIT {
        return Err(Error::ArchiveSize);
    }
    Ok(baseline)
}

/// Extract only the known data layout to a new private staging directory.
/// Never trust ZIP paths, attributes or a remote database's migrations.
pub fn unpack(file: &Path, root: &Path) -> Result<[i64; 2]> {
    check_path(root)?;
    if file.metadata()?.len() > LIMIT {
        return Err(Error::ArchiveSize);
    }
    let mut zip = ZipArchive::new(File::open(file)?).map_err(|_| Error::Archive)?;
    if zip.len() > MAX_FILES {
        return Err(Error::ArchiveSize);
    }
    if zip.has_overlapping_files().map_err(|_| Error::Archive)? {
        return Err(Error::Archive);
    }
    let dir = root.join("library");
    fs::create_dir(&dir)?;
    for sub in ["assets", "cache"] {
        fs::create_dir(dir.join(sub))?;
    }
    let mut remaining = LIMIT;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|_| Error::Archive)?;
        let name = std::str::from_utf8(entry.name_raw()).map_err(|_| Error::Archive)?;
        if !valid(name) || !entry.is_file() || entry.is_symlink() || entry.encrypted() {
            return Err(Error::Archive);
        }
        let size = entry.size();
        remaining = remaining.checked_sub(size).ok_or(Error::ArchiveSize)?;
        let mut target = File::create_new(root.join(name))?;
        if io::copy(&mut entry.by_ref().take(size + 1), &mut target)? != size {
            return Err(Error::Archive);
        }
    }
    let db = Connection::open_with_flags(root.join(DB), OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    db.pragma_update(None, "trusted_schema", false)?;
    let reference = Library::open(":memory:")?;
    let version = db.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))?;
    // Compare against a trusted schema before opening or upgrading an extracted database.
    if version < 17 {
        reference
            .0
            .execute_batch("DROP INDEX archived_by_document; DROP INDEX document_history;")?;
    }
    if version < 16 {
        reference.0.execute_batch("DROP TABLE document_snapshot;")?;
    }
    if version < 15 {
        reference
            .0
            .execute_batch("DROP TABLE passage_check; DROP TABLE note_context;")?;
    }
    if version < 14 {
        reference.0.execute_batch("DROP TABLE import_change;")?;
    }
    if version < 13 {
        reference.0.execute_batch("DROP TABLE document_progress;")?;
    }
    if version < 12 {
        reference.0.execute_batch("DROP TRIGGER date_flags; DROP TABLE flag_dates; DROP TABLE shelf_layout; DROP TABLE reading_anchor;")?;
    }
    if version == 10 {
        reference
            .0
            .execute_batch("DROP TRIGGER record_arrival; DROP TABLE document_arrival;")?;
    }
    if !matches!(version, 10..=17) || schema(&db)? != schema(&reference.0)? {
        return Err(Error::Archive);
    }
    drop(db);
    let mut db = Library::open_selected(root)?;
    db.verify_profile()?;
    db.verify_assets()?;
    if db.refresh_interval()? != 0 {
        db.set_refresh_interval(0)?;
    }
    drop(db);
    Library::profile_counts(root)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn archive_roundtrip_preserves_live_wal_and_cache_excludes_local_files() {
        let root = tempfile::tempdir().unwrap();
        let mut db = Library::open_profile(root.path(), &root.path().join("old")).unwrap();
        db.import("zip.md", "# Heading\nnew", 0).unwrap();
        db.set_refresh_interval(15).unwrap();
        db.store()
            .unwrap()
            .cache("https://example.org/a", b"content", 1048576)
            .unwrap();
        let library = root.path().join("library");
        fs::write(library.join("dav-local.db"), b"private").unwrap();
        fs::write(library.join("originals-local.db"), b"device-only").unwrap();
        fs::write(library.join("old.zip"), b"old").unwrap();
        let zip = root.path().join("backup.zip");
        pack(&library, &zip).unwrap();
        let other = root.path().join("other.zip");
        pack(&library, &other).unwrap();
        assert_eq!(fs::read(other).unwrap(), fs::read(&zip).unwrap());
        let stage = tempfile::tempdir().unwrap();
        assert_eq!(unpack(&zip, stage.path()).unwrap(), [1, 1]);
        let copy = Library::open_selected(stage.path()).unwrap();
        assert_eq!(copy.store().unwrap().usage().unwrap()[1], 7);
        assert_eq!(copy.refresh_interval().unwrap(), 0);
        assert_eq!(db.refresh_interval().unwrap(), 15);
        assert!(!stage.path().join("library/dav-local.db").exists());
        assert!(!stage.path().join("library/originals-local.db").exists());
        assert!(!stage.path().join("library/old.zip").exists());
        assert!(unpack(&zip, stage.path()).is_err());
    }
    #[test]
    fn v10_archive_upgrades_only_after_schema_verification() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("legacy.db");
        let mut legacy = Library::open(&path).unwrap();
        legacy.import("dated.md", "before", 0).unwrap();
        legacy
            .0
            .execute_batch(
                "DROP INDEX archived_by_document; DROP INDEX document_history; DROP TABLE document_snapshot; DROP TABLE passage_check; DROP TABLE note_context; DROP TABLE import_change; DROP TABLE document_progress; DROP TRIGGER date_flags; DROP TABLE flag_dates; DROP TABLE shelf_layout; DROP TABLE reading_anchor; DROP TRIGGER record_arrival; DROP TABLE document_arrival; PRAGMA user_version=10;",
            )
            .unwrap();
        drop(legacy);
        for modified in [false, true] {
            if modified {
                Connection::open(&path)
                    .unwrap()
                    .execute_batch("CREATE TABLE unexpected(a)")
                    .unwrap();
            }
            let archive = root.path().join(format!("{modified}.zip"));
            let mut zip = ZipWriter::new(File::create_new(&archive).unwrap());
            zip.start_file(DB, SimpleFileOptions::default()).unwrap();
            zip.write_all(&fs::read(&path).unwrap()).unwrap();
            zip.finish().unwrap();
            let stage = tempfile::tempdir().unwrap();
            let result = unpack(&archive, stage.path());
            if modified {
                assert!(matches!(result, Err(Error::Archive)));
            } else {
                assert_eq!(result.unwrap(), [1, 1]);
                let db = Library::open_selected(stage.path()).unwrap();
                assert!(db.study_index("2026-01-01", 0).unwrap().arrivals.is_empty());
            }
        }
    }

    #[test]
    fn archive_rejects_other_names() {
        for name in [
            "../file",
            "library/../feedlearn.db",
            "library/feedlearn.db-wal",
            "library/cache/file",
            "library/dav-local.db",
            "library/assets/C:notes",
        ] {
            assert!(!valid(name));
        }
    }
}
