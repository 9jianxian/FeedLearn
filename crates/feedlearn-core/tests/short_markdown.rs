use feedlearn_core::{Action, FileChange, FolderChoice, Library, study::Change};
use std::{fs, sync::atomic::AtomicBool};

const NOTE: &str = "# Redis 常用操作\n\n## 启动\nstart\n\n## 停止\nstop\n\n## 重启\nrestart";

fn auto(path: &std::path::Path) -> Library {
    let mut db = Library::open(path).unwrap();
    db.set_markdown_level(0).unwrap();
    db
}

fn pick(link: bool) -> FolderChoice {
    FolderChoice {
        index: 0,
        link,
        retained: vec![],
        decisions: vec![],
    }
}

#[test]
fn whole_note_keeps_markdown_definitions_and_manual_choices() {
    let mut db = auto(":memory:".as_ref());
    let text = format!(
        "---\nversion: 7\n---\n{NOTE}\n\n[文档][ref] [^a]\n\n[ref]: https://example.org\n[^a]: 出处"
    );
    assert_eq!(
        db.preview("note.md", &text).unwrap().titles,
        ["Redis 常用操作"]
    );
    db.set_markdown_level(2).unwrap();
    assert_eq!(
        db.preview("note.md", &text).unwrap().titles,
        ["启动", "停止", "重启"]
    );
    db.set_markdown_level(0).unwrap();
    let id = db.import("note.md", &text, 0).unwrap();
    let body = db.detail(id).unwrap();
    assert!(body.starts_with(NOTE.split_once("\n\n").unwrap().1));
    assert!(body.contains("[ref]: https://example.org"));
    assert!(!body.contains("version:") && !body.contains("[^a]:"));
    assert_eq!(
        db.original_text(id).unwrap().as_deref(),
        Some(text.as_str())
    );
    assert_eq!(db.preview("note.md", &text).unwrap().counts.unchanged, 1);
    let doc = db.notes().unwrap()[0].id;
    assert!(db.matches_text(doc, "note.md", &text).unwrap());
    assert!(db.restore_original_text(id, &text).unwrap());
    assert!(
        !db.matches_text(doc, "note.md", &text.replace("stop", "pause"))
            .unwrap()
    );
    assert_eq!(db.preview("other.txt", "a\n\nb").unwrap().titles.len(), 2);
}

#[test]
fn short_boundaries_count_body_characters_and_keep_distinct_topics() {
    let db = auto(":memory:".as_ref());
    let count = |text: &str| db.preview("size.markdown", text).unwrap().titles.len();
    let pair = |a, b| {
        format!(
            "# 主题\n## 起\n{}\n## 终\n{}",
            "字".repeat(a),
            "🦀".repeat(b)
        )
    };
    assert_eq!(count(&pair(250, 250)), 1);
    assert_eq!(count(&pair(250, 251)), 2);
    assert_eq!(count(&pair(100, 1400)), 1);
    assert_eq!(count(&pair(100, 1401)), 2);
    let outline = |n| {
        let mut note = String::from("# 手册\n简短说明\n");
        for i in 0..n {
            note.push_str(&format!("## 条目 {i}\n内容 {i}\n"));
        }
        note
    };
    assert_eq!(count(&outline(6)), 1);
    assert_eq!(count(&outline(7)), 7);
    assert_eq!(count(&outline(40)), 40);
    assert_eq!(count("# A\n1\n# B\n2"), 2);
    assert_eq!(count("# 问答\n## 如何启动？\n甲\n## 如何备份？\n乙"), 2);
    assert_eq!(count("# 问答\n## 怎么启动\n甲\n## 需要备份吗\n乙"), 2);
    assert_eq!(count("# 目录\n## 甲\n### 例一\n一\n## 乙\n### 例二\n二"), 2);
    assert_eq!(
        count(&format!(
            "# 手记\n## 甲\n{}\n## 乙\n{}\n## 丙\n{}",
            "甲".repeat(170),
            "乙".repeat(170),
            "丙".repeat(170)
        )),
        3
    );
    assert_eq!(
        db.preview("single.md", "# 总题\n## 步骤\n说明")
            .unwrap()
            .titles,
        ["总题"]
    );
    assert_eq!(count("# 目录\n## 章节\n文本\n### 子主题\n乙"), 2);
    assert_eq!(
        count("# 目录\n## 操作\n```sh\n# 标题\n```\n## 输出\n> # 正文\n\n![a](a.png)"),
        1
    );
    assert_eq!(count("## 甲\n一\n## 乙\n二"), 1);
    assert_eq!(count("标题\n===\n\n章节\n---\n\n一\n\n## 乙\n二"), 1);
    assert!(db.preview("blank.md", "# 空标题\n## 目录").is_err());
}

#[test]
fn legacy_cards_keep_identity_history_and_annotations_across_folder_takeover() {
    let run = AtomicBool::new(false);
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("notes.db");
    let root = temp.path().join("folder");
    fs::create_dir(&root).unwrap();
    let mut db = Library::open(&path).unwrap();
    // The old automatic layout of this note has three heading-based cards.
    db.import("commands.md", NOTE, 0).unwrap();
    let ids: Vec<_> = db
        .shelf()
        .unwrap()
        .cards
        .into_iter()
        .filter(|c| !c.sample)
        .map(|c| c.id)
        .collect();
    assert_eq!(ids.len(), 3);
    let id = ids[1];
    db.mark(id, Action::Favorite, true).unwrap();
    db.study_change(Change::Annotate {
        id: 0,
        card: id,
        quote: "stop".into(),
        memo: "复查".into(),
        anchor: "md-0".into(),
        start: 0,
    })
    .unwrap();
    db.study_change(Change::Rate {
        card: id,
        rating: 1,
    })
    .unwrap();
    db.study_change(Change::Read {
        card: id,
        day: "2026-12-01".into(),
        seconds: 14,
        opened: true,
    })
    .unwrap();
    db.save_progress(id, 123, 64, 0).unwrap();
    let progress = db.progress_for(id).unwrap();
    let state =
        |db: &Library| serde_json::to_value(db.study_index("2026-12-01", id).unwrap()).unwrap();
    let records = state(&db);
    drop(db);
    let mut db = auto(&path);
    let doc = db.notes().unwrap()[0].id;
    let preview = db.preview("commands.md", NOTE).unwrap();
    assert_eq!(preview.counts.unchanged, 3);
    assert!(db.matches_text(doc, "commands.md", NOTE).unwrap());
    assert!(db.restore_original_text(id, NOTE).unwrap());
    db.import("commands.md", NOTE, preview.revision).unwrap();
    fs::write(root.join("commands.md"), NOTE).unwrap();
    let scan = db.scan_folder(&root, &run).unwrap();
    assert!(scan.items[0].legacy);
    db.apply_folder(&scan, &[pick(true)]).unwrap();
    let changed = NOTE.replace("restart", "restart now");
    fs::write(root.join("commands.md"), changed).unwrap();
    let scan = db.scan_folder(&root, &run).unwrap();
    assert_eq!(scan.items[0].change, FileChange::Changed);
    assert_eq!(scan.items[0].counts.unchanged, 2);
    assert_eq!(scan.items[0].counts.to_archive, 0);
    assert_eq!(db.folder_draft(&scan, 0).unwrap().preview.titles.len(), 3);
    db.apply_folder(&scan, &[pick(false)]).unwrap();
    let saved: Vec<_> = db
        .shelf()
        .unwrap()
        .cards
        .into_iter()
        .filter(|c| !c.sample)
        .collect();
    assert_eq!(saved.iter().map(|c| c.id).collect::<Vec<_>>(), ids);
    assert!(saved[1].favorite);
    assert_eq!(state(&db), records);
    assert_eq!(db.progress_for(id).unwrap(), progress);
}

#[test]
fn folder_scan_and_reopen_keep_the_whole_note_and_its_images() {
    let run = AtomicBool::new(false);
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("db.sqlite");
    let root = temp.path().join("inbox");
    fs::create_dir(&root).unwrap();
    let file = root.join("example.md");
    let input = format!("{NOTE}\n\n![图](img.png)");
    fs::write(&file, &input).unwrap();
    let mut db = auto(&path);
    let scan = db.scan_reader().unwrap().scan_folder(&root, &run).unwrap();
    assert_eq!(scan.items[0].counts.added, 1);
    assert_eq!(scan.image_sources(0).unwrap(), ["img.png"]);
    let id = db.apply_folder(&scan, &[pick(false)]).unwrap();
    db.mark(id, Action::Favorite, true).unwrap();
    drop(db);
    let mut db = auto(&path);
    assert_eq!(
        db.scan_folder(&root, &run).unwrap().items[0].change,
        FileChange::Unchanged
    );
    fs::write(&file, input.replace("restart", "restart service")).unwrap();
    let scan = db.scan_folder(&root, &run).unwrap();
    assert_eq!(scan.items[0].counts.modified, 1);
    db.apply_folder(&scan, &[pick(false)]).unwrap();
    assert!(db.detail(id).unwrap().contains("restart service"));
    assert!(
        db.shelf()
            .unwrap()
            .cards
            .iter()
            .any(|c| c.id == id && c.favorite)
    );
}
