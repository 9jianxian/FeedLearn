use super::{Connection, Error, Library, Path, Result};
use rusqlite::OpenFlags;
use std::fs;

const DATABASE: &str = "feedlearn.db";

#[cfg(test)]
#[test]
fn counts_ignore_samples_and_never_create_or_upgrade_a_library() {
    let root = tempfile::tempdir().unwrap();
    assert!(Library::profile_counts(root.path()).is_err());
    assert!(!root.path().join("library").exists());
    let mut db = Library::open_profile(root.path(), &root.path().join("legacy")).unwrap();
    assert_eq!(Library::profile_counts(root.path()).unwrap(), [0, 0]);
    db.import("note.md", "# One\nhello\n# Two\nworld", 0)
        .unwrap();
    assert_eq!(Library::profile_counts(root.path()).unwrap(), [1, 2]);
    db.0.pragma_update(None, "user_version", 1).unwrap();
    assert_eq!(Library::profile_counts(root.path()).unwrap(), [1, 2]);
    assert_eq!(
        db.0.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))
            .unwrap(),
        1
    );
}

impl Library {
    /// Inspect counts without running migrations or creating a new database.
    pub fn profile_counts(root: &Path) -> Result<[i64; 2]> {
        let path = root.join("library").join(DATABASE);
        super::folder::check_path(&path)?;
        let db = Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        db.pragma_update(None, "trusted_schema", false)?;
        let version: i64 = db.pragma_query_value(None, "user_version", |r| r.get(0))?;
        if !(1..=13).contains(&version) {
            return Err(Error::Incomplete);
        }
        Ok(db.query_row("SELECT count(DISTINCT d.id),count(c.id) FROM document d LEFT JOIN card c ON c.document_id=d.id AND c.archived=0 WHERE d.sample=0",[],|r|Ok([r.get(0)?,r.get(1)?]))?)
    }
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

    /// Prepare an explicitly confirmed switch while keeping the active library open.
    /// A destination that appeared after picking must never turn a copy into a switch.
    pub fn prepare_switch(&self, root: &Path, existing: bool) -> Result<()> {
        super::folder::check_path(root)?;
        let current = Path::new(self.0.path().ok_or(Error::Incomplete)?)
            .parent()
            .ok_or(Error::Incomplete)?
            .canonicalize()?;
        let target = root.canonicalize()?;
        if (!existing && target.starts_with(&current)) || target.join("library") == current {
            return Err(Error::Folder);
        }
        if existing {
            let db = Self::open_selected(root)?;
            db.verify_profile()?;
            return db.verify_assets();
        }
        if !root.is_dir()
            || root.join("library").try_exists()?
            || root.join(DATABASE).try_exists()?
        {
            return Err(Error::Exists);
        }
        let staging = tempfile::Builder::new()
            .prefix(".switch-")
            .tempdir_in(root)?;
        let staged = staging.path().join(DATABASE);
        self.0.backup(rusqlite::MAIN_DB, &staged, None)?;
        let db = Self::open_existing(&staged)?;
        db.copy_assets(&current)?;
        Self::publish_profile(staging, db, &root.join("library"))?;
        Ok(())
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
            let db = Self::open_existing(&staged)?;
            db.copy_assets(legacy)?;
            db
        } else {
            Self::open(&staged)?
        };
        Self::publish_profile(staging, db, &directory)
    }

    fn publish_profile(staging: tempfile::TempDir, db: Self, directory: &Path) -> Result<Self> {
        db.verify_profile()?;
        db.0.close().map_err(|(_, err)| err)?;
        if directory.try_exists()? {
            return Err(Error::Exists);
        }
        fs::rename(staging.path(), directory)?;
        let _ = staging.keep();
        Self::open_existing(&directory.join(DATABASE))
    }

    pub(super) fn verify_profile(&self) -> Result<()> {
        let check: String = self
            .0
            .query_row("PRAGMA quick_check", [], |row| row.get(0))?;
        if check != "ok" || self.0.prepare("PRAGMA foreign_key_check")?.exists([])? {
            return Err(Error::Incomplete);
        }
        self.index()?;
        Ok(())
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
