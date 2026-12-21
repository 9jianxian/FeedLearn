use feedlearn_core::{Action, ChangeKind, Decision, Error, Library};
use tempfile::tempdir;

fn ids(db: &Library, name: &str) -> Vec<(i64, String)> {
    db.shelf()
        .unwrap()
        .cards
        .into_iter()
        .filter(|card| card.name == name)
        .map(|card| (card.id, card.title))
        .collect()
}

fn explicit_new(index: usize) -> Decision {
    Decision {
        index,
        old_id: None,
    }
}

#[test]
fn preview_counts_insert_delete_edit_title_and_reorder_without_writes() {
    let mut db = Library::open(":memory:").unwrap();
    let name = "d.md";
    let base = "# 前言\n序\n# A\n甲\n# B\n乙\n# C\n丙";
    db.import(name, base, 0).unwrap();
    let original = ids(&db, name);
    let by_title = |title: &str| original.iter().find(|(_, value)| value == title).unwrap().0;
    db.mark(by_title("A"), Action::Favorite, true).unwrap();
    db.mark(by_title("B"), Action::Mastered, true).unwrap();
    db.mark(by_title("C"), Action::Dismissed, true).unwrap();
    let before = db.shelf().unwrap();

    let inserted = db
        .preview(name, "# 新\n新增\n# 前言\n序\n# A\n甲\n# B\n乙\n# C\n丙")
        .unwrap();
    assert_eq!(inserted.counts.added, 1);
    assert_eq!(inserted.counts.unchanged, 4);
    assert_eq!(inserted.counts.modified, 0);
    assert_eq!(inserted.counts.to_archive, 0);
    assert_eq!(inserted.counts.conflicts, 0);
    assert_eq!(inserted.items[0].change, ChangeKind::Added);
    assert_eq!(ids(&db, name), original);
    assert_eq!(db.archive_count().unwrap(), 0);

    let deleted = db.preview(name, "# 前言\n序\n# A\n甲\n# B\n乙").unwrap();
    assert_eq!(deleted.counts.unchanged, 3);
    assert_eq!(deleted.counts.to_archive, 1);
    assert_eq!(deleted.counts.conflicts, 0);

    let edited = db
        .preview(name, "# 前言\n序\n# A\n甲\n# B\n乙改\n# C\n丙")
        .unwrap();
    assert_eq!(edited.counts.modified, 1);
    assert_eq!(edited.counts.unchanged, 3);
    assert_eq!(edited.items[2].old_id, Some(by_title("B")));
    assert_eq!(edited.items[2].change, ChangeKind::Modified);

    let renamed = db
        .preview(name, "# 前言\n序\n# A\n甲\n# B 改名\n乙\n# C\n丙")
        .unwrap();
    assert_eq!(renamed.counts.modified, 1);
    assert_eq!(renamed.items[2].old_id, Some(by_title("B")));
    assert_eq!(renamed.counts.conflicts, 0);

    let reordered = db
        .preview(name, "# A\n甲\n# B\n乙\n# C\n丙\n# 前言\n序")
        .unwrap();
    assert_eq!(reordered.counts.unchanged, 4);
    assert_eq!(reordered.counts.conflicts, 0);
    assert!(reordered.items[0].moved && reordered.items[3].moved);
    assert_eq!(reordered.items[0].old_id, Some(by_title("A")));
    assert_eq!(reordered.items[3].old_id, Some(by_title("前言")));

    let after = db.shelf().unwrap();
    assert_eq!(after.cards, before.cards, "preview must not write");
    assert_eq!(after.current, before.current);
    assert_eq!(db.archive_count().unwrap(), 0);
}

#[test]
fn unique_body_preserves_identity_across_title_and_hierarchy_changes() {
    let mut db = Library::open(":memory:").unwrap();
    let name = "tree.md";
    db.import(name, "# 父\n父正文\n## 子\n子正文", 0).unwrap();
    let before = ids(&db, name);
    let parent = before[0].0;
    let child = before[1].0;
    db.mark(parent, Action::Favorite, true).unwrap();
    db.mark(child, Action::Mastered, true).unwrap();
    db.mark(child, Action::Read, true).unwrap();
    db.mark(child, Action::Resume, true).unwrap();

    let text = "# 新父\n父正文\n## 新子树\n子正文";
    let review = db.preview(name, text).unwrap();
    assert_eq!(review.counts.modified, 2);
    assert_eq!(review.counts.added, 0);
    assert_eq!(review.counts.conflicts, 0);
    assert_eq!(review.items[0].old_id, Some(parent));
    assert_eq!(review.items[1].old_id, Some(child));
    assert_eq!(
        db.import_with(name, text, review.revision, &[]).unwrap(),
        child
    );
    let shelf = db.shelf().unwrap();
    assert_eq!(shelf.current, Some(child));
    let p = shelf.cards.iter().find(|c| c.id == parent).unwrap();
    let c = shelf.cards.iter().find(|c| c.id == child).unwrap();
    assert!(p.favorite && c.mastered && c.last_read.is_some());
    assert_eq!(c.trail, "新父");
    assert_eq!(c.title, "新子树");
    assert_eq!(db.archive_count().unwrap(), 0);
}

#[test]
fn ambiguous_edits_require_explicit_distinct_inheritance_and_commit_atomically() {
    let mut db = Library::open(":memory:").unwrap();
    let name = "dup.md";
    db.import(name, "# A\none\n# A\ntwo\n# A\nthree", 0)
        .unwrap();
    let old = ids(&db, name);
    db.mark(old[0].0, Action::Favorite, true).unwrap();
    db.mark(old[1].0, Action::Mastered, true).unwrap();
    db.mark(old[2].0, Action::Dismissed, true).unwrap();
    db.mark(old[2].0, Action::Read, true).unwrap();
    let text = "# A\nuno\n# A\ndos\n# A\ntres";
    let review = db.preview(name, text).unwrap();
    assert_eq!(review.counts.conflicts, 3);
    assert_eq!(review.counts.to_archive, 3);
    assert_eq!(review.groups.len(), 1);
    assert_eq!(review.groups[0].candidates.len(), 3);
    assert!(review.items.iter().all(|item| item.group == Some(0)));
    assert!(matches!(db.import(name, text, 1), Err(Error::Unresolved)));
    assert_eq!(ids(&db, name), old);

    let duplicate = [
        Decision {
            index: 0,
            old_id: Some(old[0].0),
        },
        Decision {
            index: 1,
            old_id: Some(old[0].0),
        },
    ];
    assert!(matches!(
        db.import_with(name, text, 1, &duplicate),
        Err(Error::DuplicateInherit)
    ));
    assert_eq!(ids(&db, name), old);

    let choices = [
        Decision {
            index: 0,
            old_id: Some(old[0].0),
        },
        Decision {
            index: 1,
            old_id: Some(old[1].0),
        },
        explicit_new(2),
    ];
    let planned = db.review(name, text, &choices).unwrap();
    assert_eq!(planned.counts.modified, 2);
    assert_eq!(planned.counts.added, 1);
    assert_eq!(planned.counts.to_archive, 1);
    assert_eq!(planned.counts.conflicts, 0);
    assert!(planned.items[0].inherit_id == Some(old[0].0));
    db.import_with(name, text, 1, &choices).unwrap();
    let shelf = db.shelf().unwrap();
    let active = ids(&db, name);
    assert_eq!(active[0].0, old[0].0);
    assert_eq!(active[1].0, old[1].0);
    assert_ne!(active[2].0, old[2].0);
    let first = shelf.cards.iter().find(|c| c.id == old[0].0).unwrap();
    let second = shelf.cards.iter().find(|c| c.id == old[1].0).unwrap();
    assert!(first.favorite && !first.mastered);
    assert!(second.mastered && !second.favorite);
    let archives = db.archives().unwrap();
    let old_third = archives.iter().find(|c| c.id == old[2].0).unwrap();
    assert!(old_third.dismissed && old_third.last_read.is_some());
    assert_eq!(db.archive_count().unwrap(), 1);
    assert!(db.detail(old[2].0).is_err());
    assert_eq!(db.archive_detail(old[2].0).unwrap(), "three");
}

#[test]
fn archived_content_can_return_with_state_and_survives_reopen() {
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("archive.db");
    let name = "notes.md";
    {
        let mut db = Library::open(&path).unwrap();
        db.import(name, "# A\nold A\n# B\nold B\n# C\nold C", 0)
            .unwrap();
        let old = ids(&db, name);
        db.mark(old[2].0, Action::Resume, true).unwrap();
        db.mark(old[1].0, Action::Favorite, true).unwrap();
        db.mark(old[1].0, Action::Mastered, true).unwrap();
        db.mark(old[1].0, Action::Dismissed, true).unwrap();
        db.mark(old[1].0, Action::Read, true).unwrap();
        let deleted = "# A\nold A\n# C\nold C";
        let review = db.preview(name, deleted).unwrap();
        assert_eq!(review.counts.unchanged, 2);
        assert_eq!(review.counts.to_archive, 1);
        db.import_with(name, deleted, 1, &[]).unwrap();
        assert_eq!(db.archive_count().unwrap(), 1);
        let archived = db.archives().unwrap();
        assert_eq!(archived.len(), 1);
        assert!(archived[0].favorite && archived[0].mastered && archived[0].dismissed);
        assert!(archived[0].last_read.is_some());
        assert_eq!(db.archive_detail(archived[0].id).unwrap(), "old B");
    }
    let mut db = Library::open(&path).unwrap();
    let returned = db
        .preview(name, "# A\nold A\n# B\nold B\n# C\nold C")
        .unwrap();
    assert_eq!(returned.counts.unchanged, 2);
    assert_eq!(returned.counts.restored, 1);
    assert_eq!(returned.counts.added, 0);
    assert_eq!(returned.counts.to_archive, 0);
    let b = returned.items[1].old_id.unwrap();
    db.import_with(name, "# A\nold A\n# B\nold B\n# C\nold C", 2, &[])
        .unwrap();
    let reopened = Library::open(&path).unwrap();
    assert_eq!(reopened.archive_count().unwrap(), 0);
    let shelf = reopened.shelf().unwrap();
    let card = shelf.cards.iter().find(|c| c.id == b).unwrap();
    assert!(card.favorite && card.mastered && card.dismissed && card.last_read.is_some());
    assert_eq!(card.summary, "old B");
    assert_eq!(
        shelf.cards.iter().find(|c| c.title == "C").unwrap().id,
        ids(&db, name)[2].0
    );
    assert_eq!(
        shelf.current,
        shelf.cards.iter().find(|c| c.title == "C").map(|c| c.id)
    );
}

#[test]
fn restore_appends_safely_rejects_duplicates_and_title_conflicts() {
    let mut db = Library::open(":memory:").unwrap();
    let name = "restore.md";
    db.import(name, "# A\none\n# A\ntwo", 0).unwrap();
    let old = ids(&db, name);
    db.mark(old[0].0, Action::Favorite, true).unwrap();
    db.mark(old[0].0, Action::Mastered, true).unwrap();
    db.mark(old[0].0, Action::Read, true).unwrap();
    let text = "# A\nuno\n# A\ndos";
    let choices = [explicit_new(0), explicit_new(1)];
    db.import_with(name, text, 1, &choices).unwrap();
    assert_eq!(db.archive_count().unwrap(), 2);
    let active_before = ids(&db, name);
    assert!(matches!(db.restore(old[0].0), Err(Error::ArchiveConflict)));
    let archived = db.archives().unwrap();
    let preserved = archived.iter().find(|c| c.id == old[0].0).unwrap();
    assert!(preserved.favorite && preserved.mastered && preserved.last_read.is_some());

    // Once the replacement title is gone, the archived card can be appended.
    let renamed = "# 新 A\nuno\n# 新 A\ndos";
    db.import_with(name, renamed, 2, &[]).unwrap();
    let restored = db.restore(old[0].0).unwrap();
    assert_eq!(restored, old[0].0);
    assert_eq!(db.archive_count().unwrap(), 1);
    let shelf = db.shelf().unwrap();
    let active = ids(&db, name);
    assert_eq!(active.last().unwrap().0, old[0].0);
    assert_eq!(shelf.cards.iter().filter(|c| c.id == old[0].0).count(), 1);
    let card = shelf.cards.iter().find(|c| c.id == old[0].0).unwrap();
    assert!(card.favorite && card.mastered && card.last_read.is_some());
    assert_eq!(card.title, "A");
    assert_eq!(card.summary, "one");
    assert!(matches!(db.restore(old[0].0), Err(Error::NotArchived)));
    assert!(matches!(
        db.archive_detail(old[0].0),
        Err(Error::NotArchived)
    ));
    assert!(matches!(
        db.archive_detail(999_999),
        Err(Error::NotArchived)
    ));
    assert!(active_before.iter().all(|(id, _)| id != &old[0].0));
}

#[test]
fn stale_revision_is_rejected_and_failed_import_rolls_back() {
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("rollback.db");
    let name = "rollback.md";
    let base = "# A\nAA\n# B\nBB\n# C\nCC";
    let mut db = Library::open(&path).unwrap();
    db.import(name, base, 0).unwrap();
    let old = ids(&db, name);
    db.mark(old[0].0, Action::Favorite, true).unwrap();
    db.mark(old[1].0, Action::Mastered, true).unwrap();
    db.mark(old[1].0, Action::Resume, true).unwrap();
    let before = db.shelf().unwrap();
    let pending = db.preview(name, "# B\nBB\n# A\nAA2\n# C\nCC").unwrap();

    let external = rusqlite::Connection::open(&path).unwrap();
    external
        .execute_batch(
            "CREATE TRIGGER fail_new_card BEFORE INSERT ON card
             WHEN NEW.body='触发失败' BEGIN SELECT RAISE(ABORT,'forced test failure'); END;",
        )
        .unwrap();
    drop(external);
    let text = "# B\nBB\n# A\nAA2\n# Boom\n触发失败\n# C\nCC";
    assert!(db.import_with(name, text, pending.revision, &[]).is_err());
    let after_failure = db.shelf().unwrap();
    assert_eq!(after_failure.cards, before.cards);
    assert_eq!(after_failure.current, before.current);
    assert_eq!(db.archive_count().unwrap(), 0);
    assert_eq!(db.preview(name, base).unwrap().revision, pending.revision);

    let external = rusqlite::Connection::open(&path).unwrap();
    external
        .execute_batch("DROP TRIGGER fail_new_card;")
        .unwrap();
    drop(external);
    let next = db.preview(name, text).unwrap();
    assert_eq!(next.revision, pending.revision);
    db.import_with(name, text, pending.revision, &[]).unwrap();
    let latest = db.shelf().unwrap();
    assert_eq!(latest.cards.iter().filter(|c| c.name == name).count(), 4);
    assert!(
        latest
            .cards
            .iter()
            .find(|c| c.id == old[0].0)
            .unwrap()
            .favorite
    );
    assert!(
        latest
            .cards
            .iter()
            .find(|c| c.id == old[1].0)
            .unwrap()
            .mastered
    );
    assert_eq!(latest.current, Some(old[1].0));

    let stale = db.preview(name, "# 再改\n内容").unwrap();
    db.import_with(name, "# A\nAA2", stale.revision, &[])
        .unwrap();
    let latest_before = db.shelf().unwrap();
    assert!(matches!(
        db.import_with(name, "# 再改\n内容", stale.revision, &[]),
        Err(Error::Stale)
    ));
    assert_eq!(db.shelf().unwrap().cards, latest_before.cards);
}

#[test]
fn large_ambiguous_group_is_shared_and_rejects_unresolved_commit() {
    let mut db = Library::open(":memory:").unwrap();
    let name = "many.md";
    let old_text = (0..1500)
        .map(|index| format!("# 同名\n旧正文 {index}"))
        .collect::<Vec<_>>()
        .join("\n");
    let new_text = (0..1500)
        .map(|index| format!("# 同名\n新正文 {index}"))
        .collect::<Vec<_>>()
        .join("\n");
    db.import(name, &old_text, 0).unwrap();
    let review = db.preview(name, &new_text).unwrap();
    assert_eq!(review.counts.conflicts, 1500);
    assert_eq!(review.groups.len(), 1);
    assert_eq!(review.groups[0].candidates.len(), 1500);
    assert!(review.items.iter().all(|item| item.group == Some(0)));
    assert!(matches!(
        db.import(name, &new_text, 1),
        Err(Error::Unresolved)
    ));
    assert_eq!(db.archive_count().unwrap(), 0);
}

#[test]
fn selected_archives_and_restore_batches_have_one_commit_boundary() {
    let mut db = Library::open(":memory:").unwrap();
    let name = "batch.md";
    db.import(name, "# A\na\n# B\nb\n# C\nc\n# D\nd", 0)
        .unwrap();
    let old = ids(&db, name);
    let [a, b, c, d] = [old[0].0, old[1].0, old[2].0, old[3].0];
    db.mark(b, Action::Favorite, true).unwrap();
    db.mark(c, Action::Mastered, true).unwrap();
    let saved = db.export_json().unwrap();
    for bad in [vec![a], vec![b, b], vec![b, -1]] {
        assert!(matches!(
            db.import_selected(name, "# A\na", 1, &[], &bad),
            Err(Error::InvalidDecision)
        ));
        assert_eq!(db.export_json().unwrap(), saved);
    }
    db.import_selected(name, "# A\na", 1, &[], &[b]).unwrap();
    assert_eq!(db.archive_count().unwrap(), 2);
    let before = db.export_json().unwrap();
    for bad in [vec![c, b], vec![c, c], vec![d, -1]] {
        assert!(db.restore_many(&bad).is_err());
        assert_eq!(db.export_json().unwrap(), before);
    }
    assert_eq!(db.restore_many(&[c, d]).unwrap(), 2);
    assert_eq!(db.archive_count().unwrap(), 0);
    let cards = db.shelf().unwrap().cards;
    assert!(cards.iter().any(|x| x.id == b && x.favorite));
    assert!(cards.iter().any(|x| x.id == c && x.mastered));
}
