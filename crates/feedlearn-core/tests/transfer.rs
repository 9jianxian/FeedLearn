use feedlearn_core::{
    Action, Library,
    feeds::{ParseRules, Response, parse_feed},
};
use tempfile::tempdir;

#[test]
fn portable_json_restores_into_another_directory_and_backs_up_previous_database() {
    let dir = tempdir().unwrap();
    let mut db = Library::open(dir.path().join("a.db")).unwrap();
    db.import("plan.md", "# items\nold content\n# archive\nsecond body", 0)
        .unwrap();
    db.import("plan.md", "# items\nupdated content", 1).unwrap();
    let url = "https://example.org/feed";
    let source = db.subscribe(url).unwrap();
    db.set_refresh_interval(15).unwrap();
    db.set_feed_rules(
        source,
        Some(&ParseRules {
            length: 102,
            ..Default::default()
        }),
    )
    .unwrap();
    let job = db.refresh_requests(None).unwrap().pop().unwrap();
    let feed=parse_feed("<feed><title>刊物</title><entry><id>one</id><summary>便携包搜索</summary><content>离线正文</content></entry></feed>".as_bytes(),url).unwrap();
    db.apply_refresh(
        &job,
        Ok(Response::Fresh {
            feed,
            etag: Some("omit_from_package".into()),
            modified: None,
        }),
    )
    .unwrap();
    let card = db.stream_ids(false).unwrap()[0];
    for action in [Action::Favorite, Action::Later, Action::Resume] {
        db.mark(card, action, true).unwrap();
    }
    let file = dir.path().join("transfer.json");
    db.export_file(&file).unwrap();
    assert!(db.export_file(&file).is_err());
    let bytes = std::fs::read(file).unwrap();
    assert!(!String::from_utf8_lossy(&bytes).contains("omit_from_package"));
    let other = tempdir().unwrap();
    let path = other.path().join("b.db");
    let mut target = Library::open(&path).unwrap();
    target.import("other.txt", "before restore", 0).unwrap();
    let before = target.export_json().unwrap();
    let backup = other.path().join("snapshot.db");
    let plan = target.preview_json(&bytes).unwrap();
    assert_eq!(plan.preview.archived, 1);
    assert_eq!(plan.preview.favorites, 1);
    assert_eq!(plan.preview.subscriptions, 1);
    assert_eq!(target.export_json().unwrap(), before);
    assert!(target.restore_json(plan, &path).is_err());
    assert_eq!(target.export_json().unwrap(), before);
    let plan = target.preview_json(&bytes).unwrap();
    target.restore_json(plan, &backup).unwrap();
    assert_eq!(target.detail(card).unwrap(), "离线正文");
    drop(target);
    let mut target = Library::open(&path).unwrap();
    assert_eq!(target.export_json().unwrap(), bytes);
    assert_eq!(target.refresh_interval().unwrap(), 0);
    assert_eq!(target.index().unwrap().current, Some(card));
    assert_eq!(
        target
            .search_page(&target.search("便携包").unwrap(), 0)
            .unwrap()
            .rows[0]
            .id,
        card
    );
    assert_eq!(
        Library::open(backup).unwrap().export_json().unwrap(),
        before
    );
}

#[test]
fn damaged_or_unsupported_json_never_changes_live_cards() {
    let mut db = Library::open(":memory:").unwrap();
    let before = db.export_json().unwrap();
    let input = String::from_utf8(before.clone()).unwrap();
    for bad in [
        "{".to_owned(),
        input.replace("FeedLearn/1", "FeedLearn/2"),
        input.replace("学习手记", "替换"),
        input.replace("\"cards\":", "\"bad\":"),
    ] {
        assert!(db.preview_json(bad.as_bytes()).is_err());
    }
    assert_eq!(db.export_json().unwrap(), before);
}

#[test]
fn folder_ids_and_digests_survive_a_move_to_another_database_directory() {
    use feedlearn_core::{FileChange, FolderChoice};
    let dir = tempdir().unwrap();
    let dest = tempdir().unwrap();
    let root = dir.path().join("notes");
    std::fs::create_dir_all(root.join("nested")).unwrap();
    std::fs::write(root.join("a.md"), "# 甲\nfirst").unwrap();
    std::fs::write(root.join("nested/a.md"), "# 乙\nsecond").unwrap();
    let cancel = std::sync::atomic::AtomicBool::new(false);
    let mut original = Library::open(dir.path().join("before.db")).unwrap();
    let scan = original.scan_folder(&root, &cancel).unwrap();
    let choices = [0, 1].map(|index| FolderChoice {
        index,
        link: false,
        retained: vec![],
        decisions: vec![],
    });
    let current = original.apply_folder(&scan, &choices).unwrap();
    let bytes = original.export_json().unwrap();
    let mut target = Library::open(dest.path().join("after.db")).unwrap();
    let plan = target.preview_json(&bytes).unwrap();
    target
        .restore_json(plan, &dest.path().join("before.db"))
        .unwrap();
    assert_eq!(target.index().unwrap().current, Some(current));
    assert_eq!(target.folders().unwrap(), original.folders().unwrap());
    let scan = target.scan_folder(&root, &cancel).unwrap();
    assert_eq!(scan.items.len(), 2);
    assert!(scan.items.iter().all(|f| f.change == FileChange::Unchanged));
    assert_eq!(target.export_json().unwrap(), bytes);
}

#[test]
fn matching_checksum_does_not_bypass_relationship_checks() {
    use sha2::{Digest, Sha256};
    let mut db = Library::open(":memory:").unwrap();
    let bytes = db.export_json().unwrap();
    let input = String::from_utf8(bytes.clone()).unwrap();
    let (prefix, data) = input.split_once("\"data\":").unwrap();
    let data = data.strip_suffix('}').unwrap();
    let invalid = data.replacen("\"document_id\":1", "\"document_id\":42", 1);
    assert_ne!(data, invalid);
    let hash = Sha256::digest(invalid.as_bytes());
    let forged = format!(
        "{}\"sha256\":{:?},\"data\":{invalid}}}",
        prefix.split_once("\"sha256\":").unwrap().0,
        hash.as_slice()
    );
    let parsed: serde_json::Value = serde_json::from_str(&forged).unwrap();
    assert_eq!(parsed["data"]["cards"][0]["document_id"], 42);
    assert!(db.preview_json(forged.as_bytes()).is_err());
    assert_eq!(db.export_json().unwrap(), bytes);
}

#[test]
fn preview_copy_reopens_independently_without_replacing_either_library() {
    let dir = tempdir().unwrap();
    let mut source = Library::open(":memory:").unwrap();
    let id = source
        .import("notes.md", "# one\ntext\n# two\nmore", 0)
        .unwrap();
    source.mark(id, Action::Favorite, true).unwrap();
    source.import("notes.md", "# one\nupdated", 1).unwrap();
    let mut active = Library::open(":memory:").unwrap();
    let before = active.export_json().unwrap();
    let bytes = source.export_json().unwrap();
    let plan = active.preview_json(&bytes).unwrap();
    let first = plan.save_copy(dir.path()).unwrap();
    let second = plan.save_copy(dir.path()).unwrap();
    assert_ne!(first, second);
    assert_eq!(
        Library::open_selected(&first)
            .unwrap()
            .export_json()
            .unwrap(),
        bytes
    );
    assert!(plan.save_copy(&dir.path().join("missing")).is_err());
    assert_eq!(active.export_json().unwrap(), before);
}
