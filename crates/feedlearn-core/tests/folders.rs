use feedlearn_core::{Decision, Error, FileChange::*, FolderChoice, Library};
use std::{fs, sync::atomic::AtomicBool};
use tempfile::tempdir;

fn pick(index: usize) -> FolderChoice {
    FolderChoice {
        index,
        link: false,
        retained: vec![],
        decisions: vec![],
    }
}
fn memory() -> Library {
    Library::open(":memory:").unwrap()
}
static RUN: AtomicBool = AtomicBool::new(false);

#[test]
fn same_names_distinct_roots_move_missing_and_reopen() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("db.sqlite");
    let mut db = Library::open(&path).unwrap();
    let root = dir.path().join("A");
    let other = dir.path().join("B");
    fs::create_dir_all(root.join("nested")).unwrap();
    fs::create_dir_all(&other).unwrap();
    fs::write(root.join("nested/a.md"), "# A\none").unwrap();
    fs::write(root.join("a.md"), "# B\ntwo").unwrap();
    fs::write(other.join("a.md"), "# C\nthree").unwrap();
    let p = db.scan_reader().unwrap().scan_folder(&root, &RUN).unwrap();
    assert_eq!(p.items.len(), 2);
    assert!(db.folders().unwrap().is_empty());
    let id = db.apply_folder(&p, &[pick(0), pick(1)]).unwrap();
    db.mark(id, feedlearn_core::Action::Favorite, true).unwrap();
    let q = db.scan_folder(&other, &RUN).unwrap();
    db.apply_folder(&q, &[pick(0)]).unwrap();
    assert_eq!(db.folders().unwrap().len(), 2);
    let again = db.scan_folder(&root, &RUN).unwrap();
    assert!(again.items.iter().all(|f| f.change == Unchanged));
    fs::rename(root.join("a.md"), root.join("nested/renamed.md")).unwrap();
    let p = db.scan_folder(&root, &RUN).unwrap();
    let index = p.items.iter().position(|f| f.change == Moved).unwrap();
    db.apply_folder(&p, &[pick(index)]).unwrap();
    drop(db);
    let db = Library::open(&path).unwrap();
    let shelf = db.shelf().unwrap();
    let c = shelf.cards.iter().find(|c| c.id == id).unwrap();
    assert!(c.favorite && c.name.ends_with("/nested/renamed.md"));
    assert_eq!(shelf.current, Some(id));
    assert_eq!(shelf.cards.len(), 9);
    fs::remove_file(root.join("nested/renamed.md")).unwrap();
    assert!(
        db.scan_folder(&root, &RUN)
            .unwrap()
            .items
            .iter()
            .any(|f| f.change == Missing)
    );
    assert_eq!(db.detail(id).unwrap(), "two");
}

#[test]
fn optional_legacy_link_and_conflict_resolution() {
    let mut db = memory();
    let dir = tempdir().unwrap();
    let root = dir.path();
    let text = "# A\none\n# B\ntwo";
    let id = db.import("a.md", text, 0).unwrap();
    fs::write(root.join("a.md"), text).unwrap();
    let scan = db.scan_reader().unwrap().scan_folder(root, &RUN).unwrap();
    assert!(scan.items[0].legacy);
    let mut independent = memory();
    independent.import("a.md", text, 0).unwrap();
    let p = independent.scan_folder(root, &RUN).unwrap();
    independent.apply_folder(&p, &[pick(0)]).unwrap();
    assert_eq!(independent.shelf().unwrap().cards.len(), 10);
    let mut select = pick(0);
    select.link = true;
    db.apply_folder(&scan, &[select]).unwrap();
    assert_eq!(db.shelf().unwrap().cards.len(), 8);
    fs::write(root.join("a.md"), "# A\ntwo\n# B\none").unwrap();
    let p = db.scan_folder(root, &RUN).unwrap();
    assert_eq!(p.items[0].counts.conflicts, 2);
    assert!(matches!(
        db.apply_folder(&p, &[pick(0)]),
        Err(Error::Unresolved)
    ));
    let preview = db.folder_draft(&p, 0).unwrap();
    let mut choice = pick(0);
    choice.decisions = preview.preview.groups[0]
        .candidates
        .iter()
        .enumerate()
        .map(|(index, c)| Decision {
            index,
            old_id: Some(c.id),
        })
        .collect();
    let resolved = db
        .review(&preview.name, &preview.text, &choice.decisions)
        .unwrap();
    assert_eq!(resolved.counts.conflicts, 0);
    db.apply_folder(&p, &[choice]).unwrap();
    assert_eq!(db.detail(id).unwrap(), "two");
}

#[test]
fn stale_batch_cancel_invalid_and_links_are_safe() {
    let mut db = memory();
    let dir = tempdir().unwrap();
    let root = dir.path();
    fs::write(root.join("a.md"), "hello").unwrap();
    fs::write(root.join("b.txt"), "hi").unwrap();
    fs::write(root.join("c.md"), [255]).unwrap();
    fs::write(root.join("d.pdf"), "").unwrap();
    assert!(matches!(
        db.scan_folder(root, &AtomicBool::new(true)),
        Err(Error::Cancelled)
    ));
    let p = db.scan_folder(root, &RUN).unwrap();
    assert_eq!(p.items.iter().filter(|f| f.change == Skipped).count(), 2);
    fs::write(root.join("b.txt"), "modified").unwrap();
    assert!(matches!(
        db.apply_folder(&p, &[pick(0), pick(1)]),
        Err(Error::Stale)
    ));
    assert_eq!(db.index().unwrap().cards.len(), 6);
    assert!(db.folders().unwrap().is_empty());
    db.apply_folder(&p, &[pick(0)]).unwrap();
    assert_eq!(db.shelf().unwrap().cards.len(), 7);
    fs::write(root.join("a.md"), [255]).unwrap();
    assert_eq!(db.scan_folder(root, &RUN).unwrap().items[0].change, Skipped);
    assert_eq!(db.shelf().unwrap().cards.len(), 7);
}

#[test]
fn identical_copies_are_not_assumed_to_be_moves() {
    let mut db = memory();
    let dir = tempdir().unwrap();
    let root = dir.path();
    fs::write(root.join("a.md"), "same").unwrap();
    let p = db.scan_folder(root, &RUN).unwrap();
    db.apply_folder(&p, &[pick(0)]).unwrap();
    fs::rename(root.join("a.md"), root.join("b.md")).unwrap();
    fs::write(root.join("c.md"), "same").unwrap();
    let p = db.scan_folder(root, &RUN).unwrap();
    assert_eq!(p.items.iter().filter(|i| i.change == Moved).count(), 0);
    assert_eq!(p.items.iter().filter(|i| i.change == Added).count(), 2);
}

#[cfg(windows)]
#[test]
fn locked_file_errors_do_not_replace_notes() {
    use std::os::windows::fs::OpenOptionsExt;
    let tmp = tempdir().unwrap();
    let root = tmp.path();
    let path = root.join("private.md");
    fs::write(&path, "original").unwrap();
    let mut db = memory();
    let scan = db.scan_folder(root, &RUN).unwrap();
    let id = db.apply_folder(&scan, &[pick(0)]).unwrap();
    let _locked = fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(&path)
        .unwrap();
    let blocked = db.scan_folder(root, &RUN).unwrap();
    assert_eq!(blocked.items[0].change, Skipped);
    assert!(!blocked.items[0].reason.is_empty());
    assert_eq!(db.detail(id).unwrap(), "original");
}

#[test]
fn revision_change_after_folder_preview_blocks_entire_batch() {
    let root = tempdir().unwrap();
    let path = root.path().join("note.md");
    fs::write(&path, "# A\none\n# B\ntwo").unwrap();
    let mut db = memory();
    let scan = db.scan_folder(root.path(), &RUN).unwrap();
    let id = db.apply_folder(&scan, &[pick(0)]).unwrap();
    fs::write(&path, "# B\ntwo").unwrap();
    let scan = db.scan_folder(root.path(), &RUN).unwrap();
    db.apply_folder(&scan, &[pick(0)]).unwrap();
    fs::write(&path, "# B\nedited").unwrap();
    let scan = db.scan_folder(root.path(), &RUN).unwrap();
    db.restore(id).unwrap();
    assert!(matches!(
        db.apply_folder(&scan, &[pick(0)]),
        Err(Error::Stale)
    ));
    assert_eq!(db.detail(id).unwrap(), "one");
    assert_eq!(db.archive_count().unwrap(), 0);
}

#[test]
fn progress_cancellation_and_retry_never_commit_an_unconfirmed_scan() {
    use std::sync::atomic::Ordering;
    let dir = tempdir().unwrap();
    let mut db = memory();
    let before = db.export_json().unwrap();
    fs::write(dir.path().join("a.markdown"), "# A\nbody").unwrap();
    fs::write(dir.path().join("b.TXT"), "B").unwrap();
    fs::write(dir.path().join("ignored.pdf"), "not a PDF").unwrap();
    for stop in [1, 3] {
        let cancel = AtomicBool::new(false);
        let result = db.scan_folder_with_progress(dir.path(), &cancel, |n, total| {
            assert_eq!(total, 3);
            if n == stop {
                cancel.store(true, Ordering::Relaxed);
            }
        });
        assert!(matches!(result, Err(Error::Cancelled)));
        assert!(db.folders().unwrap().is_empty());
        assert_eq!(db.export_json().unwrap(), before);
    }
    let mut events = vec![];
    let preview = db
        .scan_folder_with_progress(dir.path(), &RUN, |n, total| events.push((n, total)))
        .unwrap();
    assert_eq!(events, [(0, 3), (1, 3), (2, 3), (3, 3)]);
    assert_eq!(
        preview
            .items
            .iter()
            .filter(|item| item.change == Added)
            .count(),
        2
    );
    assert_eq!(db.export_json().unwrap(), before);
}

#[test]
fn relocation_preserves_cards_and_rechecks_every_file() {
    let dir = tempdir().unwrap();
    let old = dir.path().join("old");
    let new = dir.path().join("new");
    fs::create_dir(&old).unwrap();
    for (f, text) in [
        ("one.md", "one"),
        ("two.md", "two"),
        ("three.md", "three"),
        ("four.md", "four"),
    ] {
        fs::write(old.join(f), text).unwrap();
    }
    let mut db = memory();
    let scan = db.scan_folder(&old, &RUN).unwrap();
    let first = db
        .apply_folder(&scan, &[pick(0), pick(1), pick(2), pick(3)])
        .unwrap();
    db.mark(first, feedlearn_core::Action::Favorite, true)
        .unwrap();
    let initial = db.detail(first).unwrap();
    fs::rename(&old, &new).unwrap();
    fs::rename(new.join("one.md"), new.join("renamed.md")).unwrap();
    fs::write(new.join("two.md"), "edited").unwrap();
    fs::rename(new.join("three.md"), new.join("a.md")).unwrap();
    fs::write(new.join("b.md"), "three").unwrap();
    let plan = db
        .preview_relocation(&scan.root, db.scan_folder(&new, &RUN).unwrap(), &RUN)
        .unwrap();
    let choices = plan
        .items
        .iter()
        .enumerate()
        .filter(|(_, f)| f.change == Moved)
        .map(|(i, _)| pick(i))
        .collect::<Vec<_>>();
    assert_eq!(choices.len(), 2);
    assert!(
        plan.items
            .iter()
            .any(|f| f.relative == "renamed.md" && f.change == Moved)
    );
    let target = new.join(&plan.items[choices[1].index].relative);
    let original = fs::read(&target).unwrap();
    fs::write(&target, "changed after scan").unwrap();
    assert!(db.apply_folder(&plan, &choices).is_err());
    assert_eq!(db.folders().unwrap(), vec![scan.root.clone()]);
    fs::write(&target, original).unwrap();
    assert_eq!(db.apply_folder(&plan, &choices).unwrap(), first);
    assert_eq!(db.detail(first).unwrap(), initial);
    assert_eq!(
        db.notes().unwrap().iter().map(|n| n.favorites).sum::<u32>(),
        1
    );
    assert_eq!(db.notes().unwrap().len(), 4);
    assert_eq!(db.folders().unwrap().len(), 2);
    assert!(db.apply_folder(&plan, &choices).is_err());
    let again = db.scan_folder(&new, &RUN).unwrap();
    assert_eq!(
        again.items.iter().filter(|i| i.change == Unchanged).count(),
        2
    );
}

#[test]
fn mixed_documents_revalidate_before_commit_and_keep_pdf_rules() {
    use feedlearn_core::{FolderPdf, PdfAdapter, Section};
    let dir = tempdir().unwrap();
    let root = dir.path().join("river");
    fs::create_dir(&root).unwrap();
    fs::write(root.join("a.md"), "# Field\nwater").unwrap();
    fs::write(root.join("b.txt"), "  tide\n\nwind\n").unwrap();
    let path = root.join("c.PDF");
    fs::write(&path, b"fixture").unwrap();
    let adapter = PdfAdapter {
        read: |path| Ok(fs::read(path)?),
        extract: |_, _, _| {
            Ok(FolderPdf {
                sections: vec![Section {
                    title: "Page one".into(),
                    trail: "PDF · 第 1 页".into(),
                    body: "water".into(),
                }],
                figures: Default::default(),
                empty: vec![],
                failed: vec![],
                partial: false,
                pages: 1,
            })
        },
    };
    let mut db = memory();
    let mut scan = db
        .scan_documents(&root, &RUN, Some(adapter), |_, _| {})
        .unwrap();
    assert_eq!(scan.items.len(), 3);
    assert!(scan.items.iter().all(|f| f.change == Added));
    let index = scan.items.iter().position(|v| v.rules.is_some()).unwrap();
    let mut rules = scan.items[index].rules.clone().unwrap();
    rules.length = 1200;
    db.configure_folder_pdf(&mut scan, index, rules, &RUN)
        .unwrap();
    let choices: Vec<_> = (0..3).map(pick).collect();
    fs::write(&path, b"changed").unwrap();
    assert!(matches!(
        db.apply_folder(&scan, &choices),
        Err(Error::Stale)
    ));
    assert!(db.folders().unwrap().is_empty());
    fs::write(&path, b"fixture").unwrap();
    db.apply_folder(&scan, &choices).unwrap();
    let shelf = db.shelf().unwrap();
    let card = shelf
        .cards
        .iter()
        .find(|c| c.name.ends_with("/c.PDF"))
        .unwrap();
    assert_eq!(db.pdf_rules(&card.name).unwrap().length, 1200);
    assert_eq!(db.pdf_card(card.id).unwrap().1, "water");
    let txt = shelf
        .cards
        .iter()
        .find(|c| c.name.ends_with("/b.txt"))
        .unwrap();
    assert_eq!(
        db.original_text(txt.id).unwrap().as_deref(),
        Some("  tide\n\nwind\n")
    );
    let scan = db
        .scan_documents(&root, &RUN, Some(adapter), |_, _| {})
        .unwrap();
    assert!(scan.items.iter().all(|f| f.change == Unchanged));
}
