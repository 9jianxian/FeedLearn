use feedlearn_core::{Action, Error, FileChange, FolderChoice, Library};
use std::{fs, sync::atomic::AtomicBool};
use tempfile::tempdir;

fn check_catalog(db: &Library) {
    let rows = db.note_catalog().unwrap();
    let notes = db.notes().unwrap();
    assert_eq!(rows.len(), notes.len());
    for (entry, note) in rows.iter().zip(notes.iter()) {
        assert_eq!(entry.id, note.id);
        assert_eq!(entry.revision, note.revision);
        assert_eq!(entry.name, note.name);
        assert_eq!(entry.root, note.root);
        assert_eq!(entry.relative, note.relative);
        assert_eq!(db.note_info(entry.id).unwrap().as_ref(), Some(note));
    }
}

#[test]
fn batch_delete_with_unusable_temp_directory() {
    const CHILD: &str = "FEEDLEARN_TEST_UNUSABLE_TEMP";
    if std::env::var_os(CHILD).is_none() {
        // Only the child process sees invalid temp paths. Other parallel
        // tests must retain their own normal environment.
        let dir = tempdir().unwrap();
        let blocked = dir.path().join("regular-file");
        fs::write(&blocked, "no temporary files here").unwrap();
        let child = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "batch_delete_with_unusable_temp_directory"])
            .current_dir(dir.path())
            .env(CHILD, "1")
            .env("TMPDIR", &blocked)
            .env("TMP", &blocked)
            .env("TEMP", &blocked)
            .output()
            .unwrap();
        assert!(child.status.success(), "{child:?}");
        return;
    }
    let isolated = tempfile::tempdir_in(std::env::current_dir().unwrap()).unwrap();
    let path = isolated.path().join("test.db");
    let mut db = Library::open(&path).unwrap();
    db.import("keep.md", "# A\nKeep", 0).unwrap();
    db.import("first.md", "# B\nRemove", 0).unwrap();
    db.import("second.md", "# C\nRemove", 0).unwrap();
    db.remove_notes(&db.notes().unwrap()[..2]).unwrap();
    drop(db);
    let notes = Library::open(&path).unwrap().notes().unwrap();
    assert_eq!(notes.len(), 1);
    assert_eq!(notes[0].name, "keep.md");
}

#[test]
fn removing_imports_cleans_archives_search_and_resume_but_preserves_other_sources() {
    let dir = tempdir().unwrap();
    let file = dir.path().join("notes.db");
    let mut db = Library::open(&file).unwrap();
    let feed = db.subscribe("https://example.org/feed").unwrap();
    assert!(db.notes().unwrap().is_empty());
    assert!(db.note_catalog().unwrap().is_empty());
    assert!(db.note_info(feed).unwrap().is_none());
    let id = db.import("one.md", "# A\nold\n# B\narchive", 0).unwrap();
    db.mark(id, Action::Favorite, true).unwrap();
    db.import("one.md", "# A\nunique text", 1).unwrap();
    db.import("two.txt", "other", 0).unwrap();
    let kept = db.import("three.txt", "keep me", 0).unwrap();
    db.mark(kept, Action::Later, true).unwrap();
    db.mark(id, Action::Resume, true).unwrap();
    let notes = db.notes().unwrap();
    assert_eq!(notes.len(), 3);
    check_catalog(&db);
    assert_eq!(
        (notes[2].active, notes[2].archived, notes[2].favorites),
        (1, 1, 1)
    );
    for invalid in [1, feed] {
        let mut bad = notes[1..].to_vec();
        bad[1].id = invalid;
        assert!(matches!(db.remove_notes(&bad), Err(Error::Stale)));
    }
    assert_eq!(db.notes().unwrap(), notes);
    db.remove_notes(&notes[1..]).unwrap();
    drop(db);
    let db = Library::open(&file).unwrap();
    assert_eq!(db.notes().unwrap(), notes[..1]);
    check_catalog(&db);
    assert!(db.note_info(notes[1].id).unwrap().is_none());
    assert_eq!(db.archive_count().unwrap(), 0);
    assert_eq!(db.subscriptions().unwrap()[0].id, feed);
    assert_eq!(db.index().unwrap().cards.len(), 7);
    assert_eq!(db.index().unwrap().current, None);
    assert_eq!(db.detail(kept).unwrap(), "keep me");
    assert!(
        db.index()
            .unwrap()
            .cards
            .iter()
            .any(|c| c.0 == kept && c.4 == 8)
    );
    assert_eq!(
        db.search_page(&db.search("unique").unwrap(), 0)
            .unwrap()
            .total,
        0
    );
}

#[test]
fn stale_duplicate_or_failed_batch_never_partially_removes_notes() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("notes.db");
    let mut db = Library::open(&path).unwrap();
    db.import("a.txt", "one", 0).unwrap();
    db.import("b.txt", "two", 0).unwrap();
    let old = db.notes().unwrap();
    db.import("a.txt", "one\n\nthree", 1).unwrap();
    let before = db.export_json().unwrap();
    assert!(db.remove_notes(&old).is_err());
    assert!(db.remove_notes(&[]).is_err());
    let notes = db.notes().unwrap();
    assert!(
        db.remove_notes(&[notes[0].clone(), notes[0].clone()])
            .is_err()
    );
    let conn = rusqlite::Connection::open(path).unwrap();
    conn.execute_batch(
        "CREATE TRIGGER stop BEFORE DELETE ON document BEGIN SELECT RAISE(ABORT,'test'); END;",
    )
    .unwrap();
    assert!(db.remove_notes(&notes).is_err());
    assert_eq!(db.export_json().unwrap(), before);
    conn.execute_batch("DROP TRIGGER stop").unwrap();
    db.remove_notes(&notes).unwrap();
    assert!(db.notes().unwrap().is_empty());
}

#[test]
fn removing_folder_notes_never_touches_files_and_only_drops_empty_roots() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    fs::create_dir(root.join("sub")).unwrap();
    fs::write(root.join("sub/a.txt"), "nested").unwrap();
    fs::write(root.join("a.txt"), "original").unwrap();
    let mut db = Library::open(":memory:").unwrap();
    let cancel = AtomicBool::new(false);
    let scan = db.scan_folder(root, &cancel).unwrap();
    let choices = [0, 1].map(|index| FolderChoice {
        index,
        link: false,
        retained: vec![],
        decisions: vec![],
    });
    db.apply_folder(&scan, &choices).unwrap();
    check_catalog(&db);
    let notes = db.notes().unwrap();
    let one = notes
        .iter()
        .find(|n| n.relative.as_deref() == Some("a.txt"))
        .unwrap();
    db.remove_notes(std::slice::from_ref(one)).unwrap();
    check_catalog(&db);
    assert_eq!(db.folders().unwrap().len(), 1);
    let again = db.scan_folder(root, &cancel).unwrap();
    assert_eq!(again.items[0].change, FileChange::Added);
    assert_eq!(again.items[1].change, FileChange::Unchanged);
    db.remove_notes(&db.notes().unwrap()).unwrap();
    assert!(db.folders().unwrap().is_empty());
    assert_eq!(fs::read_to_string(root.join("a.txt")).unwrap(), "original");
    assert_eq!(
        fs::read_to_string(root.join("sub/a.txt")).unwrap(),
        "nested"
    );
}
