use feedlearn_core::{Action, Library};
use std::fs;
use tempfile::tempdir;

#[test]
fn fresh_profile_reopens_and_never_reverts_to_roaming() {
    let dir = tempdir().unwrap();
    let local = dir.path().join("本机");
    let old = dir.path().join("roaming");
    let mut db = Library::open_profile(&local, &old).unwrap();
    assert_eq!(db.index().unwrap().cards.len(), 6);
    db.import("a.txt", "first", 0).unwrap();
    drop(db);
    assert!(!old.exists());
    fs::create_dir(&old).unwrap();
    fs::write(old.join("feedlearn.db"), b"broken").unwrap();
    let db = Library::open_profile(&local, &old).unwrap();
    assert_eq!(db.notes().unwrap().len(), 1);
}

#[test]
fn closed_read_only_legacy_is_preserved_and_local_copy_is_writable() {
    let dir = tempdir().unwrap();
    let local = dir.path().join("local");
    let file = dir.path().join("feedlearn.db");
    let mut old = Library::open(&file).unwrap();
    let id = old.import("笔记.md", "# 标题\n正文", 0).unwrap();
    old.mark(id, Action::Favorite, true).unwrap();
    old.subscribe("https://example.org/rss").unwrap();
    old.set_refresh_interval(60).unwrap();
    drop(old);
    let original = fs::read(&file).unwrap();
    let permissions = file.metadata().unwrap().permissions();
    let mut readonly = permissions.clone();
    readonly.set_readonly(true);
    fs::set_permissions(&file, readonly).unwrap();
    let mut db = Library::open_profile(&local, dir.path()).unwrap();
    assert_eq!(db.notes().unwrap()[0].favorites, 1);
    assert_eq!(db.subscriptions().unwrap().len(), 1);
    assert_eq!(db.refresh_interval().unwrap(), 60);
    db.set_refresh_interval(30).unwrap();
    drop(db);
    fs::set_permissions(&file, permissions).unwrap();
    assert_eq!(fs::read(&file).unwrap(), original);
    let db = Library::open_profile(&local, dir.path()).unwrap();
    assert_eq!(db.refresh_interval().unwrap(), 30);
}

#[test]
fn live_wal_is_included_in_verified_profile() {
    let dir = tempdir().unwrap();
    let mut old = Library::open(dir.path().join("feedlearn.db")).unwrap();
    old.import("wal.txt", "committed in WAL", 0).unwrap();
    assert!(
        dir.path()
            .join("feedlearn.db-wal")
            .metadata()
            .unwrap()
            .len()
            > 0
    );
    let db = Library::open_profile(&dir.path().join("local"), dir.path()).unwrap();
    assert_eq!(db.notes().unwrap()[0].name, "wal.txt");
    assert_eq!(old.notes().unwrap().len(), 1);
}

#[test]
fn damaged_empty_or_incomplete_sources_do_not_publish_an_empty_profile() {
    let dir = tempdir().unwrap();
    let local = dir.path().join("local");
    let old = dir.path().join("feedlearn.db");
    for bytes in [b"not sqlite".as_slice(), b""] {
        fs::write(&old, bytes).unwrap();
        assert!(Library::open_profile(&local, dir.path()).is_err());
        assert_eq!(fs::read(&old).unwrap(), bytes);
        assert_eq!(fs::read_dir(&local).unwrap().count(), 0);
    }
    fs::remove_file(&old).unwrap();
    fs::write(dir.path().join("feedlearn.db-wal"), b"pending").unwrap();
    assert!(Library::open_profile(&local, dir.path()).is_err());
    assert!(!local.join("library").exists());
}

#[test]
fn missing_or_invalid_current_file_never_resurrects_legacy() {
    let dir = tempdir().unwrap();
    let local = dir.path().join("local");
    let current = local.join("library/feedlearn.db");
    drop(Library::open(dir.path().join("feedlearn.db")).unwrap());
    fs::create_dir_all(current.parent().unwrap()).unwrap();
    assert!(Library::open_profile(&local, dir.path()).is_err());
    assert!(!current.exists());
    fs::write(&current, b"invalid").unwrap();
    assert!(Library::open_profile(&local, dir.path()).is_err());
    assert_eq!(fs::read(current).unwrap(), b"invalid");
}

#[test]
fn user_choice_prefers_current_profile_and_preserves_existing_destination() {
    let dir = tempdir().unwrap();
    let local = dir.path().join("local");
    let selected = dir.path().join("自选位置");
    fs::create_dir(&selected).unwrap();
    let old = dir.path().join("old");
    let mut db = Library::open_profile(&local, &old).unwrap();
    db.import("recent.txt", "newer than legacy", 0).unwrap();
    drop(db);
    fs::create_dir(&old).unwrap();
    drop(Library::open(old.join("feedlearn.db")).unwrap());
    let current = local.join("library");
    let mut db = Library::relocate(&selected, &current, Some(&old)).unwrap();
    assert_eq!(db.notes().unwrap()[0].name, "recent.txt");
    db.import("more.txt", "user choice", 0).unwrap();
    drop(db);
    assert!(Library::relocate(&selected, &current, Some(&old)).is_err());
    assert_eq!(
        Library::open_selected(&selected)
            .unwrap()
            .notes()
            .unwrap()
            .len(),
        2
    );
    assert_eq!(
        Library::open_selected(&local)
            .unwrap()
            .notes()
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn missing_chosen_source_cannot_silently_initialize_or_restore_stale_data() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    let missing = root.join("offline");
    assert!(Library::open_selected(&missing).is_err());
    assert!(Library::relocate(root, &missing, None).is_err());
    assert!(!missing.exists());
    assert!(!root.join("library").exists());
    let mut legacy = Library::open(root.join("feedlearn.db")).unwrap();
    legacy.import("previous.txt", "legacy", 0).unwrap();
    drop(legacy);
    let chosen = root.join("chosen");
    fs::create_dir(&chosen).unwrap();
    let db = Library::relocate(&chosen, &missing, Some(root)).unwrap();
    assert_eq!(db.notes().unwrap()[0].name, "previous.txt");
}

#[test]
fn active_switch_copies_wal_and_never_replaces_or_merges_libraries() {
    let tmp = tempdir().unwrap();
    let src = tmp.path().join("source");
    let dest = tmp.path().join("另一处");
    fs::create_dir(&dest).unwrap();
    let mut live = Library::open_profile(&src, &tmp.path().join("old")).unwrap();
    live.import("a.txt", "live WAL content", 0).unwrap();
    live.set_article_quota(6).unwrap();
    assert!(src.join("library/feedlearn.db-wal").exists());
    assert!(live.prepare_switch(&src, true).is_err());
    assert!(live.prepare_switch(&src.join("library"), false).is_err());
    assert!(live.prepare_switch(&dest, true).is_err());
    live.prepare_switch(&dest, false).unwrap();
    let copy = Library::open_selected(&dest).unwrap();
    assert_eq!(copy.notes().unwrap()[0].name, "a.txt");
    assert_eq!(copy.article_quota().unwrap(), 6);
    drop(copy);
    live.import("b.txt", "only in original", 0).unwrap();
    assert!(live.prepare_switch(&dest, false).is_err());
    live.prepare_switch(&dest, true).unwrap();
    assert_eq!(
        Library::open_selected(&dest)
            .unwrap()
            .notes()
            .unwrap()
            .len(),
        1
    );
    assert_eq!(live.notes().unwrap().len(), 2);
    let broken = tmp.path().join("broken");
    fs::create_dir_all(broken.join("library")).unwrap();
    fs::write(broken.join("library/feedlearn.db"), b"invalid").unwrap();
    assert!(live.prepare_switch(&broken, true).is_err());
    assert_eq!(live.notes().unwrap().len(), 2);
}
