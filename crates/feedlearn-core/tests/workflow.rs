use feedlearn_core::{Action, Decision, Error, Library, parse};
use tempfile::tempdir;

#[test]
fn subset_is_scoped_to_new_document_and_exact_input() {
    let root = tempdir().unwrap();
    let mut db = Library::open(root.path().join("subset.db")).unwrap();
    let text = "# One\nalpha\n# Two\nbravo";
    assert!(db.preview_subset("demo.md", text, &[0, 1]).is_err());
    assert!(db.preview_subset("demo.md", text, &[2]).is_err());
    let p = db.preview_subset("demo.md", text, &[0]).unwrap();
    assert_eq!(p.titles, ["Two"]);
    db.import("demo.md", text, 0).unwrap();
    assert_eq!(
        db.shelf()
            .unwrap()
            .cards
            .iter()
            .filter(|c| !c.sample)
            .count(),
        1
    );
    assert!(db.preview_subset("demo.md", text, &[1]).is_err());
    db.preview_subset("another.md", text, &[0]).unwrap();
    db.import("another.md", &format!("{text} changed"), 0)
        .unwrap();
    assert_eq!(
        db.shelf()
            .unwrap()
            .cards
            .iter()
            .filter(|c| !c.sample)
            .count(),
        3
    );
}

#[test]
fn preserve_indented_code_and_hard_breaks() {
    let cards = parse(
        "代码.md",
        "# 示例\r\n \t\r\n    let x = 1;\r\n解释  \r\n  \r\n",
    )
    .unwrap();
    assert_eq!(cards[0].body, "    let x = 1;\n解释  ");
}

#[test]
fn whitespace_separates_txt_paragraphs() {
    let cards = parse("笔记.txt", "  第一段\r\n继续\r\n \t\r\n第二段").unwrap();
    assert_eq!(cards.len(), 2);
    assert_eq!(cards[0].title, "第一段");
    assert_eq!(cards[0].body, "  第一段\n继续");
    assert_eq!(cards[1].body, "第二段");
}

#[test]
fn resume_survives_insert_but_falls_back_after_removal() {
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("阅读.db");
    let name = "入门笔记.md";
    let notes = include_str!("../../../fixtures/入门笔记.md");
    let mut db = Library::open(&path).unwrap();
    db.import(name, notes, 0).unwrap();
    let id = db.shelf().unwrap().cards[1].id;
    for action in [
        Action::Resume,
        Action::Favorite,
        Action::Mastered,
        Action::Read,
    ] {
        db.mark(id, action, true).unwrap();
    }
    drop(db);
    let mut db = Library::open(&path).unwrap();
    let edited = format!("# 新增\n前言\n\n{notes}");
    let preview = db.preview(name, &edited).unwrap();
    assert_eq!(db.shelf().unwrap().cards.len(), 9);
    assert_eq!(db.import(name, &edited, preview.revision).unwrap(), id);
    let shelf = db.shelf().unwrap();
    let c = &shelf.cards[2];
    assert_eq!(shelf.current, Some(id));
    assert_eq!(c.id, id);
    assert!(c.favorite && c.mastered && c.last_read.is_some());
    let first = db.import(name, "# 新增\n前言", 2).unwrap();
    assert_ne!(first, id);
    assert_eq!(db.shelf().unwrap().current, Some(first));
}

#[test]
fn keep_blocks_and_breadcrumbs() {
    let notes = parse("笔记.MD", include_str!("../../../fixtures/入门笔记.md")).unwrap();
    assert_eq!(notes.len(), 3);
    assert_eq!(notes[0].trail, "每天一个小技巧");
    assert!(notes[0].body.contains("# 这一行不会变成标题"));
    assert!(notes[1].body.contains("| VACUUM INTO |"));
    let nested = parse(
        "x.md",
        "\u{feff}# 顶层\r\n> # 引用\r\n\r\n## **加粗** 与 `行内代码`\r\n内容",
    )
    .unwrap();
    assert_eq!(nested.len(), 2);
    assert_eq!(nested[1].title, "加粗 与 行内代码");
    assert_eq!(nested[0].body, "> # 引用");
}
#[test]
fn plain_text_and_limits() {
    assert_eq!(parse("a.txt", "一\r\n\r\n二").unwrap().len(), 2);
    assert!(matches!(
        parse("a.md", "# 标题\n## 子标题"),
        Err(Error::Empty)
    ));
    assert!(matches!(
        parse("a.md", &"x".repeat(5 * 1024 * 1024 + 1)),
        Err(Error::InvalidFile)
    ));
    assert!(matches!(parse("a.txt", "\0"), Err(Error::InvalidFile)));
    assert!(matches!(parse("a.pdf", "x"), Err(Error::Name)));
    assert!(matches!(
        parse("a.txt", &"x\n\n".repeat(5001)),
        Err(Error::TooComplex)
    ));
}
#[test]
fn import_preview_does_not_write_and_reimport_preserves_marks() {
    let mut db = Library::open(":memory:").unwrap();
    let n = "笔记.md";
    let p = db.preview(n, "# 甲\nA\n# 乙\nB").unwrap();
    assert_eq!(p.titles, ["甲", "乙"]);
    assert_eq!(db.shelf().unwrap().cards.len(), 6);
    let id = db.import(n, "# 甲\nA\n# 乙\nB", p.revision).unwrap();
    db.mark(id, Action::Favorite, true).unwrap();
    assert!(matches!(db.import(n, "内容", 0), Err(Error::Stale)));
    db.import(n, "# 新\nX\n# 甲\nA2\n# 乙\nB", 1).unwrap();
    let cards = db.shelf().unwrap().cards;
    assert_eq!(cards.len(), 9);
    assert_eq!(cards[1].id, id);
    assert!(cards[1].favorite);
    assert!(!cards[0].favorite);
    assert_eq!(db.detail(id).unwrap(), "A2");
}
#[test]
fn repeated_headings_and_archives_do_not_swap_state() {
    let mut db = Library::open(":memory:").unwrap();
    let id = db.import("d.md", "# A\none\n# A\ntwo", 0).unwrap();
    db.mark(id, Action::Mastered, true).unwrap();
    db.import("d.md", "# A\ntwo\n# A\none", 1).unwrap();
    assert_eq!(db.shelf().unwrap().cards[1].id, id);
    let review = db.preview("d.md", "# A\nthree").unwrap();
    assert_eq!(review.counts.conflicts, 1);
    assert_eq!(review.groups[0].candidates.len(), 2);
    assert!(matches!(
        db.import("d.md", "# A\nthree", 2),
        Err(Error::Unresolved)
    ));
    assert_eq!(db.shelf().unwrap().cards.len(), 8);
    let explicit_new = [Decision {
        index: 0,
        old_id: None,
    }];
    db.import_with("d.md", "# A\nthree", 2, &explicit_new)
        .unwrap();
    assert!(!db.shelf().unwrap().cards[0].mastered);
    assert!(db.mark(id, Action::Favorite, true).is_err());
}
#[test]
fn marks_resume_reopen_and_live_backup() {
    let tmp = tempdir().unwrap();
    let file = tmp.path().join("知识库.db");
    let copy = tmp.path().join("快照.db");
    let mut db = Library::open(&file).unwrap();
    let id = db.import("d.md", "内容", 0).unwrap();
    for flag in [
        Action::Favorite,
        Action::Mastered,
        Action::Dismissed,
        Action::Read,
        Action::Resume,
    ] {
        db.mark(id, flag, true).unwrap();
    }
    db.backup(&copy).unwrap();
    assert!(matches!(db.backup(&copy), Err(Error::Exists)));
    drop(db);
    for path in [file, copy] {
        let shelf = Library::open(path).unwrap().shelf().unwrap();
        let c = &shelf.cards[0];
        assert_eq!(shelf.current, Some(id));
        assert!(c.mastered && c.favorite && c.dismissed && c.last_read.is_some());
        assert_eq!(shelf.cards.len(), 7);
    }
}
#[test]
fn long_markdown_keeps_code_blocks_between_chapters() {
    let chapter = include_str!("../../../fixtures/入门笔记.md");
    let mut text = String::new();
    for day in 1..=14 {
        text.push_str(&chapter.replacen("每天一个小技巧", &format!("第 {day} 天"), 1));
        text.push_str("\n\n");
        if day == 7 {
            text.push_str(
                "## 索引示例\n\n```sql\nCREATE TABLE card_index (id INTEGER, title TEXT);\n\
                 /*\n# 索引定义\n*/\nCREATE UNIQUE INDEX by_id ON card_index(id);\n```\n\n",
            );
        }
    }
    let cards = parse("手册.md", &text).unwrap();
    assert_eq!(cards.len(), 14 * 3 + 1);
    assert_eq!(cards[21].title, "索引示例");
    assert_eq!(cards[21].trail, "第 7 天");
    assert_eq!(cards[22].trail, "第 8 天");
    assert_eq!(cards.last().unwrap().trail, "第 14 天");
    assert!(
        cards
            .iter()
            .any(|c| c.body.contains("CREATE TABLE card_index")
                && c.body.contains("CREATE UNIQUE INDEX"))
    );
}

#[test]
fn index_matches_shelf_and_summary_is_loaded_on_demand() {
    let mut db = Library::open(":memory:").unwrap();
    let long = format!("# 甲\n{}\n# 乙\n乙的正文", "长".repeat(850));
    let id = db.import("笔记.md", &long, 0).unwrap();
    db.mark(id, Action::Favorite, true).unwrap();

    let full = db.shelf().unwrap();
    let index = db.index().unwrap();
    assert_eq!(full.current, index.current);
    assert_eq!(index.cards.len(), 8);
    assert_eq!(index.documents.len(), 2);
    for (light, rich) in index.cards.iter().zip(&full.cards) {
        let document = index.documents.iter().find(|doc| doc.0 == light.1).unwrap();
        assert_eq!(light.0, rich.id);
        assert_eq!(document.1, rich.name);
        assert_eq!(document.2, rich.sample);
        assert_eq!(light.2, rich.title);
        assert_eq!(light.3, rich.trail);
        assert_eq!(light.4 & 1 != 0, rich.favorite);
        assert_eq!(light.4 & 2 != 0, rich.mastered);
        assert_eq!(light.4 & 4 != 0, rich.dismissed);
        assert_eq!(light.5, rich.last_read);
    }
    assert_eq!(db.summary(id).unwrap(), "长".repeat(800));
    assert!(matches!(db.summary(999_999), Err(Error::Stale)));

    let explicit_new = [Decision {
        index: 0,
        old_id: None,
    }];
    db.import_with("笔记.md", "# 丙\n新版\n", 1, &explicit_new)
        .unwrap();
    assert!(matches!(db.summary(id), Err(Error::Stale)));
    assert_ne!(db.index().unwrap().cards[0].0, id);
    assert_eq!(db.shelf().unwrap().cards[0].summary, "新版");
}

#[test]
fn heading_right_after_html_keeps_the_next_card_and_its_diagram() {
    let body = "# Guide\n## Data\n<table><tr><td>Cell</td></tr></table>\n## Flow\n~~~mermaid\ngraph LR\nA-->B\n~~~\n\n~~~html\n</table>\n## Literal\n~~~";
    let parts = feedlearn_core::parse("notes.md", body).unwrap();
    assert_eq!(parts.len(), 2);
    assert_eq!(parts[0].body, "<table><tr><td>Cell</td></tr></table>");
    assert_eq!(parts[1].title, "Flow");
    assert!(parts[1].body.contains("</table>\n## Literal"));
}

#[test]
fn markdown_groups_prose_under_each_heading_and_skips_empty_parents() {
    let text = format!(
        "# 主题\n## 工具\n### 5.1 示例\n{}\n\n```txt\n# 代码内不是标题\n```\n#### 细节\n说明\n##### 次级\n内容\n###### 末级\n补充\n### 5.2 练习\n答案",
        "段落".repeat(3000)
    );
    let cards = parse("示例.md", &text).unwrap();
    assert_eq!(
        cards.iter().map(|c| c.title.as_str()).collect::<Vec<_>>(),
        ["5.1 示例", "细节", "次级", "末级", "5.2 练习"]
    );
    assert_eq!(cards[0].trail, "主题 / 工具");
    assert!(cards[0].body.contains("# 代码内不是标题"));
    assert_eq!(cards[3].trail, "主题 / 工具 / 5.1 示例 / 细节 / 次级");
    assert_eq!(cards[4].trail, "主题 / 工具");
}
