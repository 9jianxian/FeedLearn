use super::*;
use feedlearn_core::archive;
use serde_json::Value;

fn value(raw: String) -> Value {
    let result: Value = serde_json::from_str(&raw).unwrap();
    assert!(result.get("error").is_none(), "{result}");
    result["value"].clone()
}

#[test]
fn folder_copies_respect_grants_revisions_and_removal_boundaries() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("notes");
    let mut app = Notebook::new(dir.path().join("library").to_string_lossy().into_owned());
    for leaf in ["a", "ab"] {
        let child = root.join(leaf);
        std::fs::create_dir_all(&child).unwrap();
        std::fs::write(child.join("book.md"), "# Title\n![image](test.png)").unwrap();
        image::RgbImage::new(3, 2)
            .save(child.join("test.png"))
            .unwrap();
    }
    let db = app.db.as_mut().unwrap();
    let scan = db
        .scan_folder(&root, &std::sync::atomic::AtomicBool::new(false))
        .unwrap();
    let choices = (0..scan.items.len())
        .filter(|&index| scan.items[index].relative.ends_with(".md"))
        .map(|index| feedlearn_core::FolderChoice {
            index,
            link: false,
            retained: vec![],
            decisions: vec![],
        })
        .collect::<Vec<_>>();
    assert_eq!(choices.len(), 2);
    db.apply_folder(&scan, &choices).unwrap();
    let notes = db.notes().unwrap();
    let first = notes
        .iter()
        .find(|n| n.relative.as_deref() == Some("a/book.md"))
        .unwrap();
    let request = |revision| json!([first.id, revision, first.root, first.relative]).to_string();
    assert!(media::start_copy(&mut app, first.name.clone(), request(first.revision)).is_err());
    app.policy.note_roots.insert(scan.root.clone());
    assert!(media::start_copy(&mut app, first.name.clone(), request(first.revision + 1)).is_err());
    assert!(
        value(app.note_source(
            "folderCopy".into(),
            first.name.clone(),
            request(first.revision)
        ))
        .as_bool()
        .unwrap()
    );
    for _ in 0..500 {
        if !value(app.note_source("pollFolderCopy".into(), String::new(), String::new())).is_null()
        {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    let db = app.db.as_ref().unwrap();
    assert!(db.saves_images(&first.name).unwrap());
    let remaining = notes.iter().find(|n| n.id != first.id).unwrap();
    assert!(!db.saves_images(&remaining.name).unwrap());
    value(app.remove_notes(json!([first]).to_string()));
    assert!(app.policy.note_roots.contains(&scan.root));
    assert_eq!(
        app.db.as_ref().unwrap().notes().unwrap(),
        std::slice::from_ref(remaining)
    );
    value(app.remove_notes(json!([remaining]).to_string()));
    assert!(!app.policy.note_roots.contains(&scan.root));
    assert!(root.join("a/book.md").is_file() && root.join("ab/test.png").is_file());
}

#[test]
fn desktop_to_mobile_and_back_with_active_wal() {
    let first = tempfile::tempdir().unwrap();
    let phone = tempfile::tempdir().unwrap();
    let last = tempfile::tempdir().unwrap();
    let root = first.path().join("library");
    std::fs::create_dir(&root).unwrap();
    let mut desktop = Library::open(root.join("feedlearn.db")).unwrap();
    let (name, text) = (
        "shared.md",
        "# Notes\n## Alpha\nShared **body**.\n## Beta\n第二章。",
    );
    let plan = desktop.preview(name, text).unwrap();
    desktop.import(name, text, plan.revision).unwrap();
    let id = desktop
        .shelf()
        .unwrap()
        .cards
        .into_iter()
        .find(|c| c.name == name && c.title == "Beta")
        .unwrap()
        .id;
    desktop.mark(id, Action::Favorite, true).unwrap();
    desktop.mark(id, Action::Resume, true).unwrap();
    let zip = first.path().join("pc.zip");
    archive::pack(&root, &zip).unwrap();
    archive::unpack(&zip, phone.path()).unwrap();

    let path = phone.path().join("library").to_string_lossy().into_owned();
    let mut mobile = Notebook::new(path.clone());
    assert_eq!(value(mobile.index()), json!(desktop.index().unwrap()));
    assert_eq!(value(mobile.detail(id as i32)), desktop.detail(id).unwrap());
    value(mobile.mark(id as i32, "later".into(), true));
    value(mobile.mark(id as i32, "read".into(), true));
    value(mobile.rate_card(id as i32, 2, "2026-12-01".into()));
    let doc = "phone.md";
    let source = "# Pocket\n## A\n正文甲。\n## B\n正文乙。";
    let preview = value(mobile.preview(doc.into(), source.into()));
    assert_eq!(
        preview["titles"],
        json!(desktop.preview(doc, source).unwrap().titles)
    );
    value(mobile.save_selected(
        doc.into(),
        source.into(),
        preview["revision"].as_i64().unwrap() as i32,
        "[]".into(),
        "[]".into(),
    ));
    value(mobile.mark(id as i32, "resume".into(), true));
    let before = value(mobile.index());
    drop(mobile);

    let reopened = Notebook::new(path);
    assert_eq!(value(reopened.index()), before);
    let zip = phone.path().join("phone.zip");
    archive::pack(&phone.path().join("library"), &zip).unwrap();
    archive::unpack(&zip, last.path()).unwrap();
    let restored = Library::open(last.path().join("library/feedlearn.db")).unwrap();
    assert_eq!(json!(restored.index().unwrap()), before);
    assert_eq!(restored.index().unwrap().current, Some(id));
    let row = restored
        .index()
        .unwrap()
        .cards
        .into_iter()
        .find(|c| c.0 == id)
        .unwrap();
    assert_eq!(row.4 & 9, 9);
    assert!(row.5.is_some());
    assert_eq!(
        json!(restored.dashboard("2026-12-01", 0).unwrap())["days"][0]["ratings"],
        json!([0, 0, 1])
    );
    let second = restored
        .shelf()
        .unwrap()
        .cards
        .into_iter()
        .find(|c| c.name == doc && c.title == "B")
        .unwrap();
    assert_eq!(restored.detail(second.id).unwrap(), "正文乙。");
    assert_eq!(restored.detail(id).unwrap(), desktop.detail(id).unwrap());
}

#[test]
fn cancel_and_unsafe_updates_cannot_commit() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Notebook::new(dir.path().to_string_lossy().into_owned());
    let name = "fixture.md";
    let content = "# A\n正文一\n# B\n正文二";
    let initial = value(db.index());
    value(db.preview(name.into(), content.into()));
    db.discard_preview();
    assert!(
        db.save_selected(name.into(), content.into(), -1, "[]".into(), "[]".into())
            .contains("error")
    );
    assert_eq!(initial, value(db.index()));
    let preview = value(db.preview(name.into(), content.into()));
    let revision = preview["revision"].as_i64().unwrap() as i32;
    value(db.save_selected(
        name.into(),
        content.into(),
        revision,
        "[]".into(),
        "[]".into(),
    ));
    let saved = value(db.index());
    let risky = value(db.preview(name.into(), "# A\n正文一".into()));
    assert_eq!(risky["counts"]["toArchive"], 1);
    // A stale confirmation from before this import cannot archive a card.
    db.discard_preview();
    assert!(
        db.save_selected(
            name.into(),
            "# A\n正文一".into(),
            revision,
            "[]".into(),
            "[]".into()
        )
        .contains("error")
    );
    assert_eq!(saved, value(db.index()));
    assert!(
        db.preview("../evil.md".into(), content.into())
            .contains("error")
    );
    assert_eq!(saved, value(db.index()));
}
