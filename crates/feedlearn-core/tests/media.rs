use feedlearn_core::{
    Action, Library,
    feeds::{Response, parse_feed},
    media::{Plan, digest},
    pictures::Block,
};
use std::{fs, sync::atomic::AtomicBool};
use tempfile::tempdir;
#[test]
fn change_illustration_mode_without_reimporting_or_losing_marks() {
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("notes.db");
    let mut db = Library::open(&path).unwrap();
    db.set_markdown_level(0).unwrap();
    let text = "# Book\nIntro\n## Part\n![diagram](pic.png)\n### Example\nHello";
    assert_eq!(db.preview("note.md", text).unwrap().titles.len(), 2);
    db.set_markdown_level(3).unwrap();
    assert_eq!(db.preview("note.md", text).unwrap().titles.len(), 1);
    let card = db.import("note.md", text, 0).unwrap();
    assert_eq!(
        db.detail(card).unwrap(),
        "Intro\n\n![diagram](pic.png)\n\nHello"
    );
    db.mark(card, Action::Favorite, true).unwrap();
    let doc = db.notes().unwrap()[0].id;
    let state = db.note_images(doc).unwrap();
    assert!(
        db.switch_note_images(&state, true, &Default::default())
            .is_err()
    );
    assert!(!db.saves_images("note.md").unwrap());
    let hash = db.store().unwrap().save(b"example").unwrap();
    db.switch_note_images(&state, true, &[("pic.png".to_owned(), hash)].into())
        .unwrap();
    assert!(
        db.switch_note_images(&state, false, &Default::default())
            .is_err()
    );
    drop(db);
    let mut db = Library::open(&path).unwrap();
    assert!(db.saves_images("note.md").unwrap());
    assert!(db.copied(card, "pic.png").unwrap().is_some());
    db.switch_note_images(&db.note_images(doc).unwrap(), false, &Default::default())
        .unwrap();
    assert!(db.copied(card, "pic.png").unwrap().is_none());
    let list = db.notes().unwrap();
    assert_eq!(list[0].favorites, 1);
    db.remove_notes(&list).unwrap();
    assert!(db.notes().unwrap().is_empty());
}
#[test]
fn v7_snapshot_reopen_and_failed_upgrade() {
    use rusqlite::Connection;
    for fail in [false, true] {
        let tmp = tempdir().unwrap();
        let path = tmp.path().join("library.db");
        let mut db = Library::open(&path).unwrap();
        let id = db.import("old.txt", "original", 0).unwrap();
        drop(db);
        let sql = Connection::open(&path).unwrap();
        sql.execute_batch("DROP TABLE figure; DROP TABLE picture_mode; DROP TABLE picture_copy; PRAGMA user_version=7;").unwrap();
        if fail {
            sql.execute_batch("CREATE TABLE picture_mode(dummy INT)")
                .unwrap();
        }
        drop(sql);
        if fail {
            assert!(Library::open(&path).is_err());
            let sql = Connection::open(&path).unwrap();
            assert!(sql.prepare("SELECT * FROM figure").is_err());
            assert_eq!(
                sql.query_row("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
                    .unwrap(),
                7
            );
        } else {
            for _ in 0..2 {
                assert_eq!(
                    Library::open(&path).unwrap().detail(id).unwrap(),
                    "original"
                );
            }
        }
        let snapshots = fs::read_dir(tmp.path())
            .unwrap()
            .flatten()
            .filter(|v| v.file_name().to_string_lossy().contains("pre-v8"))
            .collect::<Vec<_>>();
        assert_eq!(snapshots.len(), 1);
        let old = Connection::open(snapshots[0].path()).unwrap();
        assert_eq!(
            old.query_row("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
                .unwrap(),
            7
        );
    }
}

#[test]
fn portable_backup_dedup_recovery_and_cache_are_independent() {
    let base = tempdir().unwrap();
    let mut db = Library::open_profile(base.path(), &base.path().join("old")).unwrap();
    let store = db.store().unwrap();
    let data = b"fixture";
    let hash = store.save(data).unwrap();
    let name = "A.md";
    let text = "# A\n![a](x.png)\n# B\n![b](y.png)";
    let mut plan = Plan {
        configured: true,
        save: true,
        ..Default::default()
    };
    for key in ["x.png", "y.png"] {
        plan.copies.insert(key.into(), hash.clone());
    }
    let id = db.import_media(name, text, 0, &[], &[], &plan).unwrap();
    db.mark(id, Action::Favorite, true).unwrap();
    assert_eq!(db.assets().unwrap().len(), 1);
    store.cache("https://example.org/a", data, 100).unwrap();
    store.trim(0).unwrap();
    assert_eq!(store.usage().unwrap(), [7, 0]);
    let backup = base.path().join("copy");
    db.complete_backup(&backup).unwrap();
    assert!(db.complete_backup(&backup).is_err());
    let target = tempdir().unwrap();
    db.prepare_switch(target.path(), false).unwrap();
    for path in [&backup, target.path()] {
        let copy = Library::open_selected(path).unwrap();
        assert_eq!(copy.store().unwrap().read(&hash).unwrap(), data);
        assert!(
            copy.shelf()
                .unwrap()
                .cards
                .iter()
                .any(|c| c.id == id && c.favorite)
        );
    }
    fs::write(store.0.join("assets").join(&hash), b"bad").unwrap();
    let broken = base.path().join("broken");
    assert!(db.complete_backup(&broken).is_err());
    assert!(!broken.exists());
    assert!(store.read("../feedlearn.db").is_err());
    store.save(data).unwrap();
    db.remove_notes(&db.notes().unwrap()).unwrap();
    db.collect_assets().unwrap();
    assert_eq!(store.usage().unwrap(), [0, 0]);
    Library::open_selected(&backup)
        .unwrap()
        .verify_assets()
        .unwrap();
}
#[test]
fn markdown_reference_definition_in_next_chapter() {
    let mut db = Library::open(":memory:").unwrap();
    let id = db
        .import(
            "test.md",
            "# A\nSee ![figure][img]\n# B\nText\n\n[img]: https://example.org/image.jpg",
            0,
        )
        .unwrap();
    assert!(
        db.media_blocks(id)
            .unwrap()
            .iter()
            .any(|v| matches!(v,Block::Picture{host:Some(h),..} if h=="example.org"))
    );
}
#[test]
fn feed_image_is_anchored_and_never_executed() {
    let mut db = Library::open(":memory:").unwrap();
    let url = "https://example.org/blog/feed";
    let source = db.subscribe(url).unwrap();
    let req = db.refresh_requests(Some(source)).unwrap().remove(0);
    let feed=parse_feed(br#"<rss><channel><title>Blog</title><item><guid>one</guid><title>Media</title><content><![CDATA[<p>Before</p><img src="a.jpg" alt="Fig"><p>After</p><script><img src="spy"></script><img src="file:///private">]]></content></item></channel></rss>"#,url).unwrap();
    db.apply_refresh(
        &req,
        Ok(Response::Fresh {
            feed,
            etag: None,
            modified: None,
        }),
    )
    .unwrap();
    let card = db
        .shelf()
        .unwrap()
        .cards
        .into_iter()
        .find(|c| c.title == "Media")
        .unwrap();
    let blocks = db.media_blocks(card.id).unwrap();
    assert_eq!(blocks.len(), 3);
    assert!(
        matches!(&blocks[1],Block::Picture{src,alt,..} if src=="https://example.org/blog/a.jpg" && alt=="Fig")
    );
    assert_eq!(db.detail(card.id).unwrap(), "Before\n\nAfter");
    let store = db.store().unwrap();
    let src = "https://example.org/blog/a.jpg";
    store.cache(src, b"fixture", 256).unwrap();
    db.collect_cache().unwrap();
    assert!(store.has_cache(src));
    db.unsubscribe(source).unwrap();
    db.collect_cache().unwrap();
    assert!(!store.has_cache(src));
}
#[test]
fn folder_only_image_change_retains_card() {
    let dir = tempdir().unwrap();
    let note = tempdir().unwrap();
    let mut db = Library::open(dir.path().join("test.db")).unwrap();
    fs::write(note.path().join("read.md"), "# Reader\n![img](image.png)").unwrap();
    let image = note.path().join("image.png");
    let mut first = None;
    for data in [b"one", b"two"] {
        fs::write(&image, data).unwrap();
        let scan = db
            .scan_folder(note.path(), &AtomicBool::new(false))
            .unwrap();
        let index = scan
            .items
            .iter()
            .position(|v| v.relative == "read.md")
            .unwrap();
        if first.is_some() {
            assert_eq!(scan.items[index].reason, "插图更新");
        }
        let choice = feedlearn_core::FolderChoice {
            index,
            link: false,
            decisions: vec![],
            retained: vec![],
        };
        db.apply_folder_images(&scan, &[choice], &[index].into(), |_| true)
            .unwrap();
        let card = db
            .shelf()
            .unwrap()
            .cards
            .into_iter()
            .find(|c| c.title == "Reader")
            .unwrap();
        assert_eq!(card.id, *first.get_or_insert(card.id));
        assert_eq!(db.copied(card.id, "image.png").unwrap(), Some(digest(data)));
    }
}
