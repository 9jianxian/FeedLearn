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
        sql.execute_batch("DROP INDEX archived_by_document; DROP INDEX document_history; DROP TABLE document_snapshot; DROP TABLE passage_check; DROP TABLE note_context; DROP TABLE import_change; DROP TABLE document_progress; DROP TRIGGER date_flags; DROP TABLE flag_dates; DROP TABLE shelf_layout; DROP TABLE reading_anchor; DROP TRIGGER record_arrival; DROP TABLE document_arrival; DROP TABLE review_plan; DROP TABLE review_day; DROP TRIGGER clear_rating; DROP TRIGGER unfile; DROP TABLE study_day; DROP TABLE annotation; DROP TABLE recall; DROP TABLE study_member; DROP TABLE study_label; DROP TABLE figure; DROP TABLE picture_mode; DROP TABLE picture_copy; PRAGMA user_version=7;").unwrap();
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
            .filter(|v| v.file_name().to_string_lossy().contains("pre-v17"))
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
fn feed_attachments_and_lazy_images_are_safe_and_unique() {
    let rss = br#"<rss xmlns:m="http://search.yahoo.com/mrss/"><channel><title>A</title><item>
      <guid>one</guid><title>Photos</title>
      <description><![CDATA[<p>Text<img data-src="inline.jpg"></p>]]></description>
      <enclosure type="image/png" url="cover.png"/>
      <enclosure type="audio/mp3" url="sound.mp3"/>
      <m:group><m:thumbnail url="cover.png"/><m:thumbnail url="thumb.jpg"/>
      <m:content medium="image" url="photo.jpg"/><m:content type="image/png" url="http://example.org/plain.png"/></m:group>
    </item></channel></rss>"#;
    let feed = parse_feed(rss, "https://example.org/feed").unwrap();
    let pics = &feed.items[0].figures;
    assert_eq!(
        pics.iter().map(|p| p.src.as_str()).collect::<Vec<_>>(),
        [
            "https://example.org/cover.png",
            "https://example.org/thumb.jpg",
            "https://example.org/photo.jpg",
            "https://example.org/inline.jpg"
        ]
    );
    assert_eq!(pics[3].anchor, 4);
    let atom=br#"<feed xmlns="http://www.w3.org/2005/Atom"><title>News</title><entry><id>item</id><title>A</title>
      <link rel="enclosure" type="image/jpeg" href="a.jpg"/><link rel="alternate" href="https://example.org/post"/>
    </entry></feed>"#;
    let feed = parse_feed(atom, "https://example.org/feed").unwrap();
    assert_eq!(feed.items[0].figures[0].src, "https://example.org/a.jpg");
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
    let scopes = db.cache_targets(&AtomicBool::new(false)).unwrap();
    assert!(
        scopes
            .iter()
            .any(|v| v.kind == "article" && v.label.contains("Media") && v.count == 1)
    );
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
fn html_only_images_survive_cache_collection() {
    let mut db = Library::open(":memory:").unwrap();
    let url = "https://example.org/static.jpg";
    db.import("picture.md", &format!("# Cover\n<img src='{url}'>"), 0)
        .unwrap();
    let store = db.store().unwrap();
    store.cache(url, b"fixture", 256).unwrap();
    db.collect_cache().unwrap();
    assert!(store.has_cache(url));
    db.remove_notes(&db.notes().unwrap()).unwrap();
    db.collect_cache().unwrap();
    assert!(!store.has_cache(url));
}

#[test]
fn cache_scope_deduplicates_folder_and_skips_copies() {
    let folder = tempdir().unwrap();
    fs::create_dir(folder.path().join("inner")).unwrap();
    let url = "https://example.org/cover.jpg";
    fs::write(
        folder.path().join("inner/page.md"),
        format!("# One\n<img src='{url}'>"),
    )
    .unwrap();
    fs::write(
        folder.path().join("intro.md"),
        format!("# Intro\n![web]({url}) ![local](file.png) ![plain](http://example.org/a)"),
    )
    .unwrap();
    let mut db = Library::open(":memory:").unwrap();
    let stop = AtomicBool::new(false);
    let scan = db.scan_folder(folder.path(), &stop).unwrap();
    let choices: Vec<_> = (0..scan.items.len())
        .map(|index| feedlearn_core::FolderChoice {
            index,
            link: false,
            decisions: vec![],
            retained: vec![],
        })
        .collect();
    db.apply_folder_images(&scan, &choices, &Default::default(), |_| true)
        .unwrap();
    let targets = db.scan_reader().unwrap().cache_targets(&stop).unwrap();
    assert_eq!(targets.iter().filter(|s| s.kind == "folder").count(), 2);
    assert!(
        targets
            .iter()
            .any(|s| s.kind == "folder" && s.label.ends_with("/inner"))
    );
    assert_eq!(targets.iter().filter(|s| s.kind == "note").count(), 2);
    assert!(targets.iter().all(|s| s.count == 1 && s.urls.contains(url)));
    for prefix in ["", "inner/"] {
        let only = db.folder_cache_targets(&stop, &scan.root, prefix).unwrap();
        assert_eq!(only.len(), 1);
        assert_eq!(only[0].count, 1);
        assert!(only[0].urls.contains(url));
    }
    assert!(
        db.folder_cache_targets(&stop, "other", "")
            .unwrap()
            .is_empty()
    );
    assert!(
        db.folder_cache_targets(&stop, &scan.root, "inn/")
            .unwrap()
            .is_empty()
    );
    assert!(db.folder_cache_targets(&stop, &scan.root, "inner").is_err());
    for c in db
        .shelf()
        .unwrap()
        .cards
        .into_iter()
        .filter(|c| c.title == "Intro" || c.title == "One")
    {
        db.pin(c.id, url, b"fixture").unwrap();
    }
    assert!(db.cache_targets(&stop).unwrap().is_empty());
    assert!(
        db.folder_cache_targets(&stop, &scan.root, "inner/")
            .unwrap()
            .is_empty()
    );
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
            assert!(scan.items[index].saving);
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

#[test]
fn webdav_archive_carries_saved_images_and_rejects_broken_local_assets() {
    use feedlearn_core::archive::{pack, unpack};
    let root = tempdir().unwrap();
    let mut db = Library::open_profile(root.path(), &root.path().join("legacy")).unwrap();
    let card = db
        .import("note.md", "# Test\n![diagram](diagram.png)", 0)
        .unwrap();
    let state = db.note_images(db.notes().unwrap()[0].id).unwrap();
    let hash = db.store().unwrap().save(b"example").unwrap();
    db.switch_note_images(&state, true, &[("diagram.png".into(), hash.clone())].into())
        .unwrap();
    let library = root.path().join("library");
    let zip = root.path().join("backup.zip");
    pack(&library, &zip).unwrap();
    let dest = tempdir().unwrap();
    unpack(&zip, dest.path()).unwrap();
    let restored = Library::open_selected(dest.path()).unwrap();
    assert_eq!(restored.copied(card, "diagram.png").unwrap().unwrap(), hash);
    assert_eq!(restored.store().unwrap().read(&hash).unwrap(), b"example");
    fs::write(library.join("assets").join(&hash), b"corrupt").unwrap();
    assert!(pack(&library, &root.path().join("bad.zip")).is_err());
    assert_eq!(restored.store().unwrap().read(&hash).unwrap(), b"example");
}
