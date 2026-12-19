use feedlearn_core::{Action, Decision, Error, Library};
use tempfile::tempdir;

const NAME: &str = "identity.md";
const BASE: &str = "# A\nalpha\n# B\nbeta";
const B: &str = "# B\nbeta";
fn choose(index: usize, old_id: Option<i64>) -> Decision {
    Decision { index, old_id }
}

#[test]
fn archive_copy_never_rewrites_the_original() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("test.db");
    let mut db = Library::open(&path).unwrap();
    let a = db.import(NAME, BASE, 0).unwrap();
    for action in [
        Action::Favorite,
        Action::Mastered,
        Action::Dismissed,
        Action::Read,
    ] {
        db.mark(a, action, true).unwrap();
    }
    db.import(NAME, B, 1).unwrap();
    let before = db.archives().unwrap();
    for text in ["# A\nunrelated\n# B\nbeta", "# C\nalpha\n# B\nbeta"] {
        let p = db.preview(NAME, text).unwrap();
        assert_eq!(p.counts.conflicts, 1);
        assert_eq!(p.counts.restored, 0);
        assert!(matches!(
            db.import(NAME, text, p.revision),
            Err(Error::Unresolved)
        ));
        assert_eq!(
            db.review(NAME, text, &[choose(0, None)])
                .unwrap()
                .counts
                .added,
            1
        );
        assert_eq!(db.archives().unwrap(), before);
    }
    let text = "# A\nunrelated\n# B\nbeta";
    let choices = [choose(0, Some(a))];
    let p = db.review(NAME, text, &choices).unwrap();
    assert_eq!((p.counts.added, p.counts.restored), (1, 0));
    db.import_with(NAME, text, p.revision, &choices).unwrap();
    drop(db);
    let db = Library::open(&path).unwrap();
    assert_eq!(db.archives().unwrap(), before);
    assert_eq!(db.archive_detail(a).unwrap(), "alpha");
    let c = db.shelf().unwrap().cards.remove(0);
    assert_ne!(c.id, a);
    assert!(c.favorite && c.mastered && c.dismissed && c.last_read == before[0].last_read);
    assert_eq!(db.detail(c.id).unwrap(), "unrelated");
}

#[test]
fn contradictory_evidence_stays_in_one_selectable_group() {
    for text in [
        "# A\nbeta\n# B\nalpha",
        "# A\nbeta\n# B\nchanged",
        "# A\nbeta\n# B\ngamma\n# C\nalpha",
    ] {
        let mut db = Library::open(":memory:").unwrap();
        let n = if text.contains("# C") { 3 } else { 2 };
        let first = db
            .import(
                NAME,
                if n == 3 {
                    "# A\nalpha\n# B\nbeta\n# C\ngamma"
                } else {
                    BASE
                },
                0,
            )
            .unwrap();
        let ids: Vec<_> = db
            .shelf()
            .unwrap()
            .cards
            .iter()
            .take(n)
            .map(|c| c.id)
            .collect();
        db.mark(first, Action::Mastered, true).unwrap();
        db.mark(ids[1], Action::Favorite, true).unwrap();
        let p = db.preview(NAME, text).unwrap();
        assert_eq!(p.counts.conflicts, n);
        assert_eq!(p.groups.len(), 1);
        assert_eq!(
            p.groups[0]
                .candidates
                .iter()
                .map(|c| c.id)
                .collect::<Vec<_>>(),
            ids
        );
        assert!(matches!(db.import(NAME, text, 1), Err(Error::Unresolved)));
        let choices: Vec<_> = ids
            .iter()
            .enumerate()
            .map(|(i, id)| choose(i, Some(*id)))
            .collect();
        db.import_with(NAME, text, 1, &choices).unwrap();
        let s = db.shelf().unwrap();
        assert!(s.cards[0].mastered && s.cards[1].favorite);
        assert_eq!(s.current, Some(first));
    }
}

#[test]
fn restore_invalidates_only_its_source_and_rolls_back_on_failure() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("test.db");
    let mut db = Library::open(&path).unwrap();
    let a = db.import(NAME, BASE, 0).unwrap();
    db.import(NAME, B, 1).unwrap();
    db.import("other.md", B, 0).unwrap();
    let rev = db.preview(NAME, B).unwrap().revision;
    let conn = rusqlite::Connection::open(&path).unwrap();
    conn.execute_batch("CREATE TRIGGER fail_revision BEFORE UPDATE OF revision ON document BEGIN SELECT RAISE(ABORT,'test'); END;").unwrap();
    assert!(matches!(db.restore(a), Err(Error::Storage(_))));
    assert_eq!(db.archive_count().unwrap(), 1);
    assert_eq!(db.preview(NAME, B).unwrap().revision, rev);
    conn.execute_batch("DROP TRIGGER fail_revision").unwrap();
    db.restore(a).unwrap();
    assert!(matches!(db.import(NAME, B, rev), Err(Error::Stale)));
    assert!(matches!(db.restore(a), Err(Error::NotArchived)));
    assert_eq!(db.preview(NAME, B).unwrap().revision, rev + 1);
    assert_eq!(db.preview("other.md", B).unwrap().revision, 1);
    assert_eq!(db.detail(a).unwrap(), "alpha");
}

#[test]
fn pending_archive_membership_is_revision_scoped() {
    let mut db = Library::open(":memory:").unwrap();
    let a = db.import(NAME, BASE, 0).unwrap();
    let p = db.preview(NAME, B).unwrap();
    assert_eq!(p.pending_archives.len(), 1);
    assert_eq!(p.pending_archives[0].card.id, a);
    assert!(!p.pending_archives[0].tentative);
    assert_eq!(db.review_body(NAME, 1, a).unwrap(), "alpha");
    assert!(matches!(
        db.review_body("other.md", 1, a),
        Err(Error::Stale)
    ));
    db.import(NAME, B, 1).unwrap();
    assert!(matches!(db.review_body(NAME, 1, a), Err(Error::Stale)));
    let text = "# A\nnew\n# B\nbeta";
    let p = db.review(NAME, text, &[choose(0, None)]).unwrap();
    assert!(p.pending_archives.is_empty());
    db.import_with(NAME, text, 2, &[choose(0, None)]).unwrap();
    let c = db.shelf().unwrap().cards.remove(0);
    assert_ne!(c.id, a);
    assert!(!c.favorite);
    assert_eq!(db.archive_detail(a).unwrap(), "alpha");
}

#[test]
fn shared_group_only_returns_the_requested_body() {
    let mut db = Library::open(":memory:").unwrap();
    let make = |letter| {
        (0..1500)
            .map(|i| format!("# S\n{letter}{i}\n"))
            .collect::<String>()
    };
    db.import(NAME, &make('a'), 0).unwrap();
    let text = make('b');
    let p = db.preview(NAME, &text).unwrap();
    assert_eq!(p.pending_archives.len(), 1500);
    assert!(p.pending_archives.iter().all(|a| a.tentative));
    let id = p.groups[0].candidates[10].id;
    let d = db.review_detail(NAME, &text, 1, &[]).unwrap();
    assert_eq!(d.new.body, "b1");
    assert!(d.old.is_none());
    assert_eq!(db.review_body(NAME, p.revision, id).unwrap(), "a10");
    let updated = db.review(NAME, &text, &[choose(1, Some(id))]).unwrap();
    assert_eq!(updated.pending_archives.len(), 1499);
    assert!(
        updated
            .pending_archives
            .iter()
            .all(|a| a.card.id != id && a.tentative)
    );
    let choices: Vec<_> = (0..1500).map(|i| choose(i, None)).collect();
    let all_new = db.review(NAME, &text, &choices).unwrap();
    assert!(all_new.pending_archives.iter().all(|a| !a.tentative));
    db.discard_preview();
    assert_eq!(db.archive_count().unwrap(), 0);
}

#[test]
fn multiple_archived_candidates_require_confirmation() {
    let mut db = Library::open(":memory:").unwrap();
    db.import(NAME, "# A\nfirst\n# A\nsecond\n# B\nbeta", 0)
        .unwrap();
    db.import(NAME, B, 1).unwrap();
    let text = "# A\nthird\n# B\nbeta";
    let p = db.preview(NAME, text).unwrap();
    assert_eq!(p.groups[0].candidates.len(), 2);
    assert!(p.groups[0].candidates.iter().all(|c| c.archived));
    assert_eq!(p.counts.conflicts, 1);
    assert!(p.pending_archives.is_empty());
    assert!(matches!(db.import(NAME, text, 2), Err(Error::Unresolved)));
    assert_eq!(db.archive_count().unwrap(), 2);
}

#[test]
fn archived_and_active_libraries_never_reuse_an_unconfirmed_id() {
    let mut db = Library::open(":memory:").unwrap();
    let text = |prefix: &str| {
        (0..5000)
            .map(|i| format!("# S{i}\n{prefix}{i}\n"))
            .collect::<String>()
    };
    db.import(NAME, &text("old"), 0).unwrap();
    let new = (0..5000)
        .map(|i| format!("# B{i}\nnew{i}\n"))
        .collect::<String>();
    let choices: Vec<_> = (0..5000).map(|i| choose(i, None)).collect();
    db.import_with(NAME, &new, 1, &choices).unwrap();
    let p = db.preview(NAME, &text("other")).unwrap();
    assert_eq!(p.counts.conflicts, 5000);
    assert_eq!(p.counts.to_archive, 5000);
    assert_eq!(p.counts.restored, 0);
    assert_eq!(db.archive_count().unwrap(), 5000);
}
