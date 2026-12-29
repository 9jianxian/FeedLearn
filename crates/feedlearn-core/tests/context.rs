use feedlearn_core::{Error, Library, parse};
use rusqlite::Connection;

#[test]
fn document_fields_and_definitions_do_not_become_cards() {
    let raw = "\u{feff}---\r\nversion: '7.2'\r\ndate: 2025-01-02\r\nprivate: hidden\r\n---\r\n适用系统：Ubuntu 22.04\n实验环境：Docker\n\n# A\n见 [手册][doc] 和说明[^why]。\n# B\n正文\n\n# 定义\n[doc]: Other.md#Setup\n\n[^why]: 仅用于演示。\n\n    第二段。\n";
    let parts = parse("example.md", raw).unwrap();
    assert_eq!(parts.len(), 2);
    assert_eq!(parts[0].title, "A");
    assert!(parts[0].body.contains("[doc]: Other.md#Setup"));
    assert_eq!(parts[1].body, "正文");
    let mut db = Library::open(":memory:").unwrap();
    let id = db.import("example.md", raw, 0).unwrap();
    let ctx = db.note_context(id).unwrap();
    assert_eq!(ctx["meta"]["fields"]["软件版本"], "7.2");
    assert_eq!(ctx["meta"]["fields"]["适用系统"], "Ubuntu 22.04");
    assert_eq!(ctx["meta"]["fields"]["实验环境"], "Docker");
    assert_eq!(ctx["meta"]["fields"]["日期"], "2025-01-02");
    assert!(!ctx.to_string().contains("hidden"));
    assert!(
        ctx["meta"]["footnotes"]["why"]
            .as_str()
            .unwrap()
            .contains("第二段")
    );
    assert!(ctx["modified"].is_null());
    assert!(ctx["imported"].is_number() && ctx["updated"].is_number());
    assert!(matches!(
        parse("empty.md", "---\ndate: today\n---\n[doc]: note.md"),
        Err(Error::Empty)
    ));
}

#[test]
fn code_examples_and_unclosed_headers_are_not_consumed() {
    let raw = "---\nversion: 3\n正文\n\n~~~\n[^n]: ordinary code\n[x]: path\n~~~\n";
    let text = parse("raw.md", raw).unwrap();
    assert!(text[0].body.contains("version: 3"));
    assert!(text[0].body.contains("[^n]: ordinary code"));
    assert!(text[0].body.contains("[x]: path"));
    assert!(
        parse("raw.txt", "版本：7.2\n正文").unwrap()[0]
            .body
            .contains("版本")
    );
}

#[test]
fn v15_migration_recovers_only_matching_text_and_keeps_source_structure() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("text.db");
    let mut db = Library::open(&path).unwrap();
    let text = "# 开头\n🌊\n\n```md\n# 代码\n```\n\n## 观察\n潮汐";
    let id = db.import("river.md", text, 0).unwrap();
    let raw = db.original_view(id).unwrap();
    assert_eq!(raw["text"], text);
    assert_eq!(raw["headings"].as_array().unwrap().len(), 2);
    assert_eq!(
        raw["headings"][1][0],
        text[..text.find("## 观察").unwrap()].encode_utf16().count()
    );
    drop(db);
    let sql = Connection::open(&path).unwrap();
    sql.execute_batch(
        "DROP INDEX archived_by_document; DROP INDEX document_history; DROP TABLE document_snapshot;PRAGMA user_version=15;CREATE TABLE document_snapshot(bad)",
    )
    .unwrap();
    drop(sql);
    assert!(Library::open(&path).is_err());
    let sql = Connection::open(&path).unwrap();
    assert_eq!(
        sql.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))
            .unwrap(),
        15
    );
    sql.execute_batch("DROP TABLE document_snapshot").unwrap();
    drop(sql);
    let db = Library::open(&path).unwrap();
    assert!(db.original_text(id).unwrap().is_none());
    assert!(!db.restore_original_text(id, "# 开头\nchanged").unwrap());
    assert!(db.original_text(id).unwrap().is_none());
    assert!(db.restore_original_text(id, text).unwrap());
    drop(db);
    assert_eq!(
        Library::open(&path).unwrap().original_view(id).unwrap(),
        raw
    );
}

#[test]
fn passage_checks_survive_an_update_and_require_the_current_revision() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("test.db");
    let mut db = Library::open(&path).unwrap();
    let id = db
        .import("v.md", "---\nversion: 1\n---\n# A\n这一段", 0)
        .unwrap();
    db.check_passage(id, 1, "md-0", 0, "这一段", false).unwrap();
    db.check_passage(id, 1, "md-0", 0, "这一段", false).unwrap();
    assert_eq!(
        db.note_context(id).unwrap()["checks"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        db.import("v.md", "---\nversion: 2\n---\n# A\n这一段", 1)
            .unwrap(),
        id
    );
    drop(db);
    let db = Library::open(&path).unwrap();
    let ctx = db.note_context(id).unwrap();
    assert_eq!(ctx["meta"]["fields"]["软件版本"], "2");
    assert_eq!(ctx["checks"][0]["revision"], 1);
    assert_eq!(ctx["revision"], 2);
    assert!(matches!(
        db.check_passage(id, 1, "md-0", 0, "这一段", true),
        Err(Error::Stale)
    ));
    db.check_passage(id, 2, "md-0", 0, "这一段", true).unwrap();
    assert!(
        db.note_context(id).unwrap()["checks"]
            .as_array()
            .unwrap()
            .is_empty()
    );
}

#[test]
fn restoring_one_note_remaps_its_checks_and_preserves_the_original_dates() {
    let dir = tempfile::tempdir().unwrap();
    let mut source = Library::open(dir.path().join("source.db")).unwrap();
    let old = source
        .import_source(
            "guide.md",
            "---\nversion: 4.0\n---\n# Guide\nCheck this",
            0,
            &[],
            &[],
            (&Default::default(), Some(1_700_000_000)),
        )
        .unwrap();
    source
        .check_passage(old, 1, "md-0", 0, "Check this", false)
        .unwrap();
    let doc = source.notes().unwrap()[0].id;
    let before = source.note_context(old).unwrap();
    let mut dest = Library::open(dir.path().join("destination.db")).unwrap();
    let other = dest.import("other.md", "# Other\nUnrelated", 0).unwrap();
    dest.restore_missing(&source, doc).unwrap();
    let fresh = dest
        .shelf()
        .unwrap()
        .cards
        .into_iter()
        .find(|card| card.name == "guide.md")
        .unwrap();
    let restored = dest.note_context(fresh.id).unwrap();
    assert_ne!(fresh.id, old);
    assert_eq!(restored["modified"], 1_700_000_000);
    for key in ["meta", "imported", "updated", "revision"] {
        assert_eq!(before[key], restored[key]);
    }
    assert_eq!(restored["checks"][0]["quote"], "Check this");
    assert_eq!(
        dest.note_context(other).unwrap()["checks"],
        serde_json::json!([])
    );
    assert!(matches!(
        dest.restore_missing(&source, doc),
        Err(Error::Stale)
    ));
}

#[test]
fn v14_upgrade_preserves_old_cards_and_rolls_back_on_conflict() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("test.db");
    let mut db = Library::open(&path).unwrap();
    let id = db.import("old.md", "# before\nold text", 0).unwrap();
    drop(db);
    let sql = Connection::open(&path).unwrap();
    sql.execute_batch("DROP INDEX archived_by_document; DROP INDEX document_history; DROP TABLE document_snapshot;DROP TABLE passage_check;DROP TABLE note_context;PRAGMA user_version=14; CREATE TABLE passage_check(bad);").unwrap();
    drop(sql);
    assert!(Library::open(&path).is_err());
    let sql = Connection::open(&path).unwrap();
    assert_eq!(
        sql.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))
            .unwrap(),
        14
    );
    assert!(sql.prepare("SELECT * FROM note_context").is_err());
    sql.execute_batch("DROP TABLE passage_check").unwrap();
    drop(sql);
    let db = Library::open(&path).unwrap();
    assert_eq!(db.detail(id).unwrap(), "old text");
    assert!(db.note_context(id).unwrap()["meta"].is_null());
    drop(db);
    assert_eq!(
        Library::open(&path).unwrap().detail(id).unwrap(),
        "old text"
    );
}
