use feedlearn_core::{Action, Error, Library};
use feedlearn_pdf::{Extraction, MAX_BYTES, extract};
use lopdf::{Document, Object, Stream, dictionary};
use std::sync::atomic::{AtomicBool, Ordering};

fn pdf(pages: &[&str]) -> Vec<u8> {
    let mut doc = Document::with_version("1.5");
    let tree = doc.new_object_id();
    let latin = doc.add_object(dictionary! {
        "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica",
    });
    let chinese = doc.add_object(dictionary! {
        "Type" => "Font", "Subtype" => "Type0", "BaseFont" => "STSong-Light",
        "Encoding" => "UniGB-UCS2-H",
    });
    let mut ids = Vec::<Object>::new();
    for text in pages {
        let stream = doc.add_object(Stream::new(dictionary! {}, text.as_bytes().to_vec()));
        let id = doc.add_object(dictionary! {
            "Type" => "Page", "Parent" => tree, "Contents" => stream,
            "MediaBox" => vec![0.into(),0.into(),600.into(),800.into()],
            "Resources" => dictionary! {"Font" => dictionary! {"F" => latin, "C" => chinese}},
        });
        ids.push(id.into());
    }
    doc.objects.insert(
        tree,
        dictionary! {
            "Type" => "Pages", "Kids" => ids, "Count" => pages.len() as i64
        }
        .into(),
    );
    let root = doc.add_object(dictionary! {"Type"=>"Catalog","Pages"=>tree});
    doc.trailer.set("Root", root);
    doc.compress();
    let mut bytes = vec![];
    doc.save_to(&mut bytes).unwrap();
    bytes
}

fn parse(pages: &[&str]) -> Extraction {
    extract(&pdf(pages), &AtomicBool::new(false), |_, _| {}).unwrap()
}

const FIRST: &str = "BT /F 12 Tf [(Open) -250 (book)] TJ ET";
const LAST: &str = "BT /C 12 Tf <4E2D6587> Tj ET";
const BLANK: &str = "0 0 20 20 re f";

#[test]
fn reports_physical_pages_including_empty_and_broken_fonts() {
    let bytes = pdf(&[FIRST, BLANK, "BT /Missing 10 Tf (broken) Tj ET", LAST]);
    let mut seen = vec![];
    let result = extract(&bytes, &AtomicBool::new(false), |i, n| seen.push((i, n))).unwrap();
    assert_eq!(seen, [(0, 4), (1, 4), (2, 4), (3, 4), (4, 4)]);
    assert!(result.incomplete());
    assert_eq!(result.empty, [2]);
    assert_eq!(result.failed, [3]);
    assert_eq!(result.sections.len(), 2);
    assert_eq!(result.sections[0].body, "Open book");
    assert_eq!(result.sections[1].body, "中文");
    assert_eq!(result.sections[1].trail, "PDF · 第 4 页");
}

#[test]
fn sorts_only_aligned_column_pairs() {
    let cols = "BT /F 12 Tf 1 0 0 1 30 750 Tm (A) Tj 1 0 0 1 330 750 Tm (C) Tj \
        1 0 0 1 30 720 Tm (B) Tj 1 0 0 1 330 720 Tm (D) Tj ET";
    let result = parse(&[cols, &cols.replace("330 720", "330 710")]);
    assert_eq!(result.columns, [1]);
    assert_eq!(result.sections[0].body, "A\nB\nC\nD");
    assert_eq!(result.sections[1].body, "A\nC\nB\nD");
}

#[test]
fn long_chinese_page_splits_without_losing_characters_or_crossing_pages() {
    let text = format!(
        "BT /C 12 Tf <{}3002{}> Tj ET",
        "4E2D".repeat(700),
        "6587".repeat(950)
    );
    let result = parse(&[&text, FIRST]);
    let s = result.sections;
    assert_eq!(s.len(), 3);
    assert_eq!(s[0].body, "中".repeat(700) + "。");
    assert_eq!(s[1].body, "文".repeat(950));
    assert_eq!(s[1].trail, "PDF · 第 1 页 · 2/2");
    assert_eq!(s[2].trail, "PDF · 第 2 页");
}

#[test]
fn rejects_malformed_empty_and_oversized_inputs_and_cancels_midway() {
    let cancel = AtomicBool::new(false);
    let error = |bytes: &[u8]| extract(bytes, &cancel, |_, _| {}).err().unwrap();
    assert!(error(b"%PDF-1.5\nbroken").contains("完整"));
    assert!(error(&pdf(&[BLANK])).contains("OCR"));
    assert!(error(&vec![0; MAX_BYTES + 1]).contains("32 MiB"));
    assert!(error(&pdf(&[BLANK; 1501])).contains("1500"));
    let mut last = 0;
    let result = extract(&pdf(&[FIRST, LAST]), &cancel, |done, _| {
        last = done;
        if done == 1 {
            cancel.store(true, Ordering::Relaxed);
        }
    });
    assert!(result.err().unwrap().contains("取消"));
    assert_eq!(last, 1);
}

const NAME: &str = "Book.PDF";
fn stage(db: &Library, pages: &[&str]) -> feedlearn_core::Result<feedlearn_core::Preview> {
    let data = parse(pages);
    let partial = data.incomplete();
    db.preview_pdf(NAME, data.sections, partial)
}

#[test]
fn cancellation_stale_and_incomplete_updates_cannot_change_the_library() {
    let mut db = Library::open(":memory:").unwrap();
    let before = db.export_json().unwrap();
    stage(&db, &[FIRST, LAST]).unwrap();
    db.discard_preview();
    assert!(matches!(db.import(NAME, "", 0), Err(Error::Stale)));
    stage(&db, &[FIRST, LAST]).unwrap();
    assert!(matches!(db.import(NAME, "forged", 0), Err(Error::Stale)));
    assert_eq!(db.export_json().unwrap(), before);
    stage(&db, &[FIRST, LAST]).unwrap();
    db.import(NAME, "", 0).unwrap();
    let before = db.export_json().unwrap();
    assert!(matches!(stage(&db, &[BLANK, LAST]), Err(Error::PartialPdf)));
    assert!(matches!(db.import(NAME, "", 1), Err(Error::Stale)));
    stage(&db, &[LAST]).unwrap();
    assert!(matches!(db.import(NAME, "", 0), Err(Error::Stale)));
    assert_eq!(db.export_json().unwrap(), before);
}

#[test]
fn partial_update_cannot_replace_a_body_even_when_no_card_would_be_archived() {
    let mut db = Library::open(":memory:").unwrap();
    stage(&db, &[FIRST, LAST]).unwrap();
    let id = db.import(NAME, "", 0).unwrap();
    db.mark(id, Action::Favorite, true).unwrap();
    let before = db.export_json().unwrap();
    let revised = "BT /F 12 Tf (Open book) Tj T* (Revised) Tj ET";
    assert!(matches!(
        stage(&db, &[revised, LAST, BLANK]),
        Err(Error::PartialPdf)
    ));
    assert_eq!(db.export_json().unwrap(), before);
    let plan = stage(&db, &[revised, LAST]).unwrap();
    assert_eq!(plan.counts.modified, 1);
    assert_eq!(plan.counts.to_archive, 0);
    assert_eq!(db.import(NAME, "", 1).unwrap(), id);
    assert_eq!(db.detail(id).unwrap(), "Open book\nRevised");
    let plan = stage(&db, &[LAST]).unwrap();
    assert_eq!(plan.counts.to_archive, 1);
    assert_eq!(plan.pending_archives[0].card.id, id);
    assert!(plan.pending_archives[0].card.favorite);
}

#[test]
fn moved_page_keeps_favorite_search_and_location_after_restore() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Library::open(dir.path().join("source.db")).unwrap();
    stage(&db, &[FIRST, LAST]).unwrap();
    let id = db.import(NAME, "", 0).unwrap();
    db.mark(id, Action::Favorite, true).unwrap();
    let preview = stage(&db, &[BLANK, FIRST, LAST]).unwrap();
    assert_eq!(preview.revision, 1);
    assert_eq!(db.import(NAME, "", 1).unwrap(), id);
    let bytes = db.export_json().unwrap();
    let path = dir.path().join("restore.db");
    let mut other = Library::open(&path).unwrap();
    let plan = other.preview_json(&bytes).unwrap();
    other
        .restore_json(plan, &dir.path().join("backup.db"))
        .unwrap();
    drop(other);
    let mut restored = Library::open(path).unwrap();
    assert_eq!(restored.export_json().unwrap(), bytes);
    let card = restored
        .shelf()
        .unwrap()
        .cards
        .into_iter()
        .find(|c| c.id == id)
        .unwrap();
    assert!(card.favorite);
    assert_eq!(card.trail, "PDF · 第 2 页");
    assert_eq!(restored.detail(id).unwrap(), "Open book");
    assert_eq!(
        restored
            .search_page(&restored.search("book").unwrap(), 0)
            .unwrap()
            .rows[0]
            .id,
        id
    );
}
