use super::{Connection, Error, Library, Path, Result};
use rusqlite::OpenFlags;
use std::fs;

const DATABASE: &str = "feedlearn.db";

impl Library {
    /// A user-selected profile must remain available. Never initialize a replacement
    /// when a removable drive is missing or a configured directory is incomplete.
    pub fn open_selected(root: &Path) -> Result<Self> {
        let path = root.join("library").join(DATABASE);
        super::folder::check_path(&path)?;
        if !path.is_file() || path.metadata()?.len() == 0 {
            return Err(Error::Incomplete);
        }
        let db = Self::open_existing(&path)?;
        db.index()?;
        Ok(db)
    }

    /// Copy into a new profile after the user confirmed the destination. A
    /// previously configured source must never fall back to an older version.
    pub fn relocate(root: &Path, current: &Path, legacy: Option<&Path>) -> Result<Self> {
        super::folder::check_path(root)?;
        if !root.is_dir()
            || root.join("library").try_exists()?
            || root.join(DATABASE).try_exists()?
        {
            return Err(Error::Exists);
        }
        let source = if current.try_exists()? {
            current
        } else {
            legacy.ok_or(Error::Incomplete)?
        };
        if source == current && !source.join(DATABASE).try_exists()? {
            return Err(Error::Incomplete);
        }
        Self::open_profile(root, source)
    }

    /// Publish the complete directory in one rename. An existing profile always wins,
    /// even if damaged: never replace it with an older snapshot or a blank library.
    pub fn open_profile(local: &Path, legacy: &Path) -> Result<Self> {
        let directory = local.join("library");
        let current = directory.join(DATABASE);
        if directory.try_exists()? {
            if !current.try_exists()? || current.metadata()?.len() == 0 {
                return Err(Error::Incomplete);
            }
            return Self::open_existing(&current);
        }

        let old = legacy.join(DATABASE);
        let migrate = old.try_exists()?;
        if !migrate && has_journal(&old)? {
            return Err(Error::Incomplete);
        }
        fs::create_dir_all(local)?;
        let staging = tempfile::Builder::new()
            .prefix(".startup-")
            .tempdir_in(local)?;
        let staged = staging.path().join(DATABASE);
        let db = if migrate {
            snapshot(&old, &staged)?;
            Self::open_existing(&staged)?
        } else {
            Self::open(&staged)?
        };
        let check: String = db.0.query_row("PRAGMA quick_check", [], |row| row.get(0))?;
        if check != "ok" || db.0.prepare("PRAGMA foreign_key_check")?.exists([])? {
            return Err(Error::Incomplete);
        }
        db.index()?;
        db.0.close().map_err(|(_, err)| err)?;
        fs::rename(staging.path(), &directory)?;
        let _ = staging.keep();
        Self::open_existing(&current)
    }
}

fn has_journal(path: &Path) -> Result<bool> {
    for suffix in ["-wal", "-shm", "-journal"] {
        let mut file = path.as_os_str().to_owned();
        file.push(suffix);
        if Path::new(&file).try_exists()? {
            return Ok(true);
        }
    }
    Ok(false)
}

fn snapshot(source: &Path, target: &Path) -> Result<()> {
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // A clean WAL-mode database can require *write* access beside the old
        // file even for a read-only SQLite connection. Only copy a closed file
        // while holding exclusive access and after ruling out every sidecar.
        if let Ok(mut input) = fs::File::options().read(true).share_mode(0).open(source)
            && !has_journal(source)?
        {
            let mut output = fs::File::create_new(target)?;
            std::io::copy(&mut input, &mut output)?;
            output.sync_all()?;
            return Ok(());
        }
    }
    // Live or uncheckpointed databases must include committed WAL pages.
    let db = Connection::open_with_flags(source, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    db.backup(rusqlite::MAIN_DB, target, None)?;
    Ok(())
}
