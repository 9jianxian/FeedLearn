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
    let mono = doc.add_object(dictionary! {
        "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Courier",
    });
    let chinese = doc.add_object(dictionary! {
        "Type" => "Font", "Subtype" => "Type0", "BaseFont" => "STSong-Light",
        "Encoding" => "UniGB-UCS2-H",
    });
    let img=doc.add_object(Stream::new(dictionary!{"Type"=>"XObject","Subtype"=>"Image","Width"=>1,"Height"=>1,"ColorSpace"=>"DeviceRGB","BitsPerComponent"=>8},vec![23,45,67]));
    let mut ids = Vec::<Object>::new();
    for text in pages {
        let stream = doc.add_object(Stream::new(dictionary! {}, text.as_bytes().to_vec()));
        let id = doc.add_object(dictionary! {
            "Type" => "Page", "Parent" => tree, "Contents" => stream,
            "MediaBox" => vec![0.into(),0.into(),600.into(),800.into()],
            "Resources" => dictionary! {"XObject"=>dictionary!{"Pic"=>img},"Font" => dictionary! {"F" => latin, "C" => chinese, "M" => mono}},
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

#[test]
fn library_snapshot_deduplicates_text_and_figure_pages_and_travels_with_backup() {
    use feedlearn_core::media::{PDF_ORIGINAL, Plan};
    let root = tempfile::tempdir().unwrap();
    let mut db = Library::open_profile(root.path(), &root.path().join("legacy")).unwrap();
    let mut bytes = pdf(&[FIRST, "q 540 0 0 710 30 40 cm /Pic Do Q"]);
    // Valid trailing whitespace, beyond the separate 8 MiB picture limit.
    bytes.resize(feedlearn_core::pictures::MAX_BYTES + 1, b' ');
    let data = extract(&bytes, &AtomicBool::new(false), |_, _| {}).unwrap();
    db.preview_pdf_range(NAME, data.sections, false, PdfRules::default())
        .unwrap();
    let store = db.store().unwrap();
    let hash = store.save(&bytes).unwrap();
    let plan = Plan {
        save: true,
        configured: true,
        copies: std::collections::HashMap::from([(PDF_ORIGINAL.to_owned(), hash.clone())]),
        ..Default::default()
    };
    db.import_media(NAME, "", 0, &[], &[], &plan).unwrap();
    let cards = db.shelf().unwrap().cards;
    let note = db
        .notes()
        .unwrap()
        .into_iter()
        .find(|n| n.name == NAME)
        .unwrap();
    let before = db.note_images(note.id).unwrap();
    assert_eq!(before.originals.len(), 2);
    assert_eq!(store.usage().unwrap()[0], bytes.len() as u64);
    let backup = root.path().join("backup");
    db.complete_backup(&backup).unwrap();
    let reopened = Library::open_selected(&backup).unwrap();
    for card in cards.iter().filter(|c| c.name == NAME) {
        assert_eq!(
            reopened.copied(card.id, PDF_ORIGINAL).unwrap().as_ref(),
            Some(&hash)
        );
    }
    db.switch_note_images(&before, false, &Default::default())
        .unwrap();
    db.collect_assets().unwrap();
    assert!(db.assets().unwrap().is_empty());
    assert_eq!(reopened.store().unwrap().read(&hash).unwrap(), bytes);
}

#[test]
fn legacy_stream_order_still_verifies_after_switching_to_reading_order() {
    let data = pdf(&["BT /F 12 Tf 40 300 Td (Lower) Tj ET BT /F 12 Tf 40 700 Td (Upper) Tj ET"]);
    let doc = Source::load(&data).unwrap();
    let native = Document::load_mem(&data)
        .unwrap()
        .extract_text(&[1])
        .unwrap()
        .trim()
        .to_string();
    assert!(native.starts_with("Lower"));
    let result = doc
        .extract(&PdfRules::default(), &AtomicBool::new(false), |_, _| {})
        .unwrap();
    assert!(result.sections[0].body.starts_with("Upper"));
    assert!(doc.contains(1, &native));
}

#[test]
fn code_keeps_each_baseline_indent_when_cjk_fallback_wraps_at_the_margin() {
    let page = "BT /M 10 Tf 48 700 Td (''') Tj
        /C 10 Tf 24 -15 Td <4E2D6587> Tj /M 10 Tf 24 0 Td (Label) Tj
        /C 10 Tf -48 -15 Td <75286237> Tj
        72 -15 Td <4E2D6587> Tj
        -72 -15 Td <7EED884C> Tj
        /M 10 Tf 0 -15 Td (''') Tj
        0 -30 Td (## note) Tj
        /F 10 Tf 0 -30 Td (Plain paragraph) Tj ET";
    let data = pdf(&[page]);
    let source = Source::load(&data).unwrap();
    let sections = source
        .extract(&PdfRules::default(), &AtomicBool::new(false), |_, _| {})
        .unwrap()
        .sections;
    let body = &sections[0].body;
    let lines: Vec<_> = body.lines().collect();
    assert_eq!(lines[1].len() - lines[1].trim_start().len(), 8, "{body}");
    assert_eq!(lines[2], "    用户");
    assert_eq!(lines[3], "                中文");
    assert_eq!(lines[4], "    续行");
    assert_eq!(
        &lines[5..],
        ["    ’’’", "", "    ## note", "", "Plain paragraph"]
    );
    assert!(source.contains(1, body));
    assert!(source.contains(1, "用户\n中文\n续行"));
}

#[test]
fn command_columns_keep_cjk_headers_and_inline_comments_in_one_code_block() {
    let page = "BT /M 12 Tf 40 700 Td (## flags:) Tj
        /C 12 Tf 18 -16 Td <547D4EE4> Tj 60 0 Td <53C26570> Tj 84 0 Td <76EE6807> Tj
        /M 12 Tf -144 -16 Td (ls) Tj 60 0 Td (-a -l -h) Tj 84 0 Td (/opt) Tj 60 0 Td (# flags) Tj
        -204 -16 Td (mv) Tj /C 12 Tf 60 0 Td <6E908DEF5F84> Tj 84 0 Td <76EE68078DEF5F84> Tj
        /M 12 Tf -144 -16 Td (cp) Tj ET";
    let result = parse(&[page]);
    let body = &result.sections[0].body;
    let rows: Vec<_> = body.lines().collect();
    assert_eq!(rows.len(), 5, "{body}");
    assert!(rows.iter().skip(1).all(|s| s.starts_with("    ")));
    assert_eq!(
        rows[1].split_whitespace().collect::<Vec<_>>(),
        ["命令", "参数", "目标"]
    );
    assert_eq!(
        rows[2].split_whitespace().collect::<Vec<_>>(),
        ["ls", "-a", "-l", "-h", "/opt", "#", "flags"]
    );
    assert_eq!(rows[3].find("源路径"), rows[2].find("-a"));
    assert_eq!(rows[4].trim(), "cp");
}

#[test]
fn painted_regions_follow_text_and_keep_image_only_pages() {
    let result = parse(&[
        "BT /F 12 Tf 40 700 Td (Before) Tj ET q 200 0 0 100 30 500 cm /Pic Do Q BT /F 12 Tf 40 450 Td (After) Tj ET",
        "q 550 0 0 750 0 0 cm /Pic Do Q",
    ]);
    assert_eq!(result.regions.len(), 2);
    let r = &result.regions[0];
    assert_eq!((r.section, r.page), (0, 1));
    assert_eq!(&result.sections[0].body[r.anchor..], "After");
    assert_eq!(r.rect, [0.05, 0.25, 200. / 600., 0.125]);
    assert_eq!(result.regions[1].rect, [0., 0., 1., 1.]);
    assert_eq!(result.regions[1].section, 1);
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
fn skip_printed_contents_keep_physical_page_and_actual_chapter() {
    let pages = [
        "BT /F 12 Tf 40 750 Td 20 TL (Table of Contents) Tj T* (Setup ....... 3) Tj T* (Config ....... 4) Tj ET",
        "BT /F 12 Tf 40 750 Td 20 TL (Review .... 5) Tj T* (Index .... 8) Tj T* (Appendix .... 9) Tj ET",
        "BT /F 12 Tf 40 750 Td 20 TL (Setup) Tj T* (Body text) Tj ET",
    ];
    let result = parse(&pages);
    assert_eq!(result.contents, [1, 2]);
    assert_eq!(result.sections.len(), 1);
    assert!(result.sections[0].trail.contains("第 3 页"));
    assert!(result.sections[0].body.contains("Body text"));
    assert!(
        parse(&["BT /F 12 Tf 40 750 Td 20 TL (Contents) Tj T* (Some real prose.) Tj ET"])
            .contents
            .is_empty()
    );
}

#[test]
fn body_indents_and_aligned_cells_survive_small_page_numbers() {
    let result = parse(&[
        "BT /F 18 Tf 40 750 Td (Device) Tj ET BT /F 12 Tf 64 720 Td (First paragraph) Tj -24 -18 Td (continued.) Tj 24 -18 Td (Second paragraph) Tj ET BT /F 12 Tf 40 630 Td (Model) Tj 120 0 Td (RAM) Tj -120 -20 Td (Board) Tj 120 0 Td (8 GB) Tj ET BT /F 7 Tf 280 30 Td (12) Tj ET",
    ]);
    let body = &result.sections[0].body;
    assert!(
        body.contains("　　First paragraph\ncontinued.\n　　Second paragraph"),
        "{body:?}"
    );
    assert!(body.contains("Model\tRAM\nBoard\t8 GB"), "{body:?}");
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
    assert!(error(&vec![0; MAX_BYTES + 1]).contains("128 MiB"));
    assert!(error(&pdf(&[BLANK; 6001])).contains("6000"));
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

use feedlearn_core::pdf::PdfRules;
use feedlearn_pdf::Source;

#[test]
fn custom_ranges_are_sorted_bounded_and_split_without_changing_source_page() {
    let text = format!("BT /F 12 Tf ({}) Tj ET", "A".repeat(610));
    let source = Source::load(&pdf(&[FIRST, BLANK, &text, LAST])).unwrap();
    let mut rules = PdfRules {
        pages: "4， 3-4, 1".into(),
        length: 300,
        sentences: false,
    };
    assert_eq!(rules.selection(4).unwrap(), [1, 3, 4]);
    let result = source
        .extract(&rules, &AtomicBool::new(false), |_, _| {})
        .unwrap();
    assert!(!result.incomplete());
    assert_eq!(result.sections.len(), 5);
    assert_eq!(result.sections[2].trail, "PDF · 第 3 页 · 2/3");
    assert_eq!(result.sections[3].body.len(), 10);
    assert!(source.contains(3, &result.sections[2].body));
    assert!(!source.contains(2, &result.sections[2].body));
    for invalid in [
        "0",
        "2-1",
        "5",
        "-2",
        "1-",
        "x",
        "1,,2",
        "6001",
        "3-99999999999999999999999",
    ] {
        rules.pages = invalid.into();
        assert!(rules.selection(4).is_err());
    }
    rules.pages.clear();
    for length in [0, 299, 4001] {
        rules.length = length;
        assert!(rules.selection(4).is_err());
    }
}

#[test]
fn range_preserves_old_cards_and_settings_follow_the_exact_document_and_backup() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    let mut db = Library::open(&path).unwrap();
    stage(&db, &[FIRST, LAST]).unwrap();
    let id = db.import(NAME, "", 0).unwrap();
    db.mark(id, Action::Favorite, true).unwrap();
    let rules = PdfRules {
        pages: "3".into(),
        length: 555,
        sentences: false,
    };
    let source = Source::load(&pdf(&[BLANK, BLANK, FIRST])).unwrap();
    let preview = |db: &Library| {
        let data = source
            .extract(&rules, &AtomicBool::new(false), |_, _| {})
            .unwrap();
        db.preview_pdf_range(NAME, data.sections, false, rules.clone())
            .unwrap()
    };
    let (plan, kept) = preview(&db);
    assert_eq!(kept, 2);
    assert_eq!(plan.counts.to_archive, 0);
    assert_eq!(plan.counts.added, 1);
    db.discard_preview();
    assert_eq!(db.pdf_rules(NAME).unwrap(), PdfRules::default());
    preview(&db);
    assert!(db.import(NAME, "", 0).is_err());
    assert_eq!(db.pdf_rules(NAME).unwrap(), PdfRules::default());
    preview(&db);
    assert_eq!(db.import(NAME, "", 1).unwrap(), id);
    db.set_article_quota(7).unwrap();
    drop(db);
    let mut db = Library::open(&path).unwrap();
    assert_eq!(db.pdf_rules(NAME).unwrap(), rules);
    assert_eq!(db.pdf_rules("Another.pdf").unwrap(), PdfRules::default());
    let cards: Vec<_> = db
        .shelf()
        .unwrap()
        .cards
        .into_iter()
        .filter(|c| c.name == NAME)
        .collect();
    assert_eq!(cards.len(), 3);
    assert_eq!(cards[0].id, id);
    assert!(cards[0].favorite && !cards[2].favorite);
    assert_eq!(cards[2].trail, "PDF · 第 3 页");
    let bytes = db.export_json().unwrap();
    let mut other = Library::open(dir.path().join("other.db")).unwrap();
    let plan = other.preview_json(&bytes).unwrap();
    other
        .restore_json(plan, &dir.path().join("before.db"))
        .unwrap();
    assert_eq!(other.pdf_rules(NAME).unwrap(), rules);
    assert_eq!(other.article_quota().unwrap(), 7);
    assert_eq!(other.export_json().unwrap(), bytes);
}

#[test]
fn six_thousand_pages_can_be_selected_without_decoding_skipped_pages() {
    let bytes = pdf(&[FIRST; 6000]);
    let source = Source::load(&bytes).unwrap();
    let rules = PdfRules {
        pages: "1,6000".into(),
        ..Default::default()
    };
    let mut progress = vec![];
    let data = source
        .extract(&rules, &AtomicBool::new(false), |i, n| {
            progress.push((i, n))
        })
        .unwrap();
    assert_eq!(progress, [(0, 2), (1, 2), (2, 2)]);
    assert_eq!(data.sections[1].trail, "PDF · 第 6000 页");
}

#[test]
fn markdown_export_reassembles_mixed_fonts_and_styles_in_visual_order() {
    let page = "q 1 0 0 -1 0 800 cm \
        BT /C 28 Tf 1 0 0 -1 40 60 Tm <4E003001> Tj ET \
        BT /F 28 Tf 1 0 0 -1 96 60 Tm (Windows) Tj ET \
        BT /C 28 Tf 1 0 0 -1 204 60 Tm <7CFB7EDF> Tj ET \
        BT /F 20 Tf 1 0 0 -1 40 156 Tm (2. Notes) Tj ET \
        BT /M 12 Tf 1 0 0 -1 54 120 Tm (let x = 1;) Tj ET \
        BT /F 20 Tf 1 0 0 -1 40 95 Tm (1. Files) Tj ET Q";
    let data = pdf(&[page]);
    let result = extract(&data, &AtomicBool::new(false), |_, _| {}).unwrap();
    let first = &result.sections[0];
    assert_eq!(first.title, "一、Windows系统");
    assert_eq!(
        first.body,
        "# 一、Windows系统 #\n## 1. Files ##\n    let x = 1;\n## 2. Notes ##"
    );
    let source = feedlearn_pdf::Source::load(&data).unwrap();
    assert!(source.contains(1, &first.body));
    assert!(source.contains(1, "一、\nWindows\n系统\n2. Notes\nlet x = 1;\n1. Files"));
    assert!(!source.contains(1, "unrelated text"));
}

#[test]
fn outline_titles_follow_the_section_at_each_card_start() {
    let second = format!(
        "q 100 0 0 16 40 710 cm /Pic Do Q q 100 0 0 16 40 686 cm /Pic Do Q BT /F 12 Tf 40 730 Td 24 TL (continued from the first page.) Tj T* /F 20 Tf (5.2 Structure) Tj T* /F 12 Tf ({}) Tj T* /F 20 Tf (5.3 Example) Tj T* /F 12 Tf ({}) Tj ET",
        "a".repeat(310),
        "b".repeat(320)
    );
    let mut doc = Document::load_mem(&pdf(&[
        "BT /F 12 Tf 40 730 Td (5.1 Basics) Tj 24 TL T* (Intro text) Tj ET",
        &second,
        "BT /F 12 Tf (more examples) Tj ET",
    ]))
    .unwrap();
    let pages = doc.get_pages();
    let root = doc.new_object_id();
    let mut next = None;
    for (page, title) in [(2, "5.3 Example"), (2, "5.2 Structure"), (1, "5.1 Basics")] {
        let mut item = dictionary! {
            "Title" => Object::string_literal(title),
            "Parent" => root, "Dest" => vec![Object::Reference(pages[&page]), Object::Name(b"Fit".to_vec())],
        };
        if let Some(id) = next {
            item.set("Next", Object::Reference(id));
        }
        next = Some(doc.add_object(item));
    }
    doc.objects
        .insert(root, dictionary! {"First" => next.unwrap()}.into());
    doc.catalog_mut().unwrap().set("Outlines", root);
    let mut bytes = vec![];
    doc.save_to(&mut bytes).unwrap();
    let src = Source::load(&bytes).unwrap();
    assert_eq!(src.chapters().len(), 3);
    let grouped = src
        .extract(&PdfRules::default(), &AtomicBool::new(false), |_, _| {})
        .unwrap();
    assert_eq!(grouped.sections.len(), 3);
    let first = &grouped.sections[0];
    assert_eq!(first.title, "5.1 Basics");
    // The pictures painted on either side of the 5.2 heading share a physical page.
    let ownership: Vec<_> = grouped
        .regions
        .iter()
        .map(|image| (image.page, image.section))
        .collect();
    assert_eq!(ownership, [(2, 0), (2, 1)]);
    assert_eq!(grouped.regions[0].anchor, first.body.len());
    assert!(grouped.regions[1].anchor > 0);
    assert!(first.body.ends_with("continued from the first page."));
    assert!(!first.body.contains("5.2"));
    assert_eq!(first.trail, "PDF · 第 1–2 页 · 章节");
    assert_eq!(src.locate_text(1, 2, "continued from the first"), Some(2));
    assert_eq!(src.locate_text(1, 2, "missing phrase"), None);
    assert_eq!(grouped.sections[1].title, "5.2 Structure");
    assert!(grouped.sections[1].body.ends_with(&"a".repeat(310)));
    assert_eq!(grouped.sections[2].title, "5.3 Example");
    assert!(grouped.sections[2].body.ends_with("more examples"));
    let mut range = src.chapters();
    grouped.include_continuation_pages(&mut range);
    assert_eq!(range[0], (1, 2, "5.1 Basics".into()));
    assert_eq!(range[1], (2, 2, "5.2 Structure".into()));
    assert!(src.contains_span(1, 2, &first.body));
    assert!(!src.contains_span(1, 2, &first.body.replace("continued", "changed")));
    assert!(!src.contains_span(1, 3, &first.body));
    let mut library = Library::open(":memory:").unwrap();
    library
        .preview_pdf_range(NAME, grouped.sections, false, PdfRules::default())
        .unwrap();
    let first_id = library.import(NAME, "", 0).unwrap();
    library.mark(first_id, Action::Favorite, true).unwrap();
    let snapshot = library.export_json().unwrap();
    let only_second = PdfRules {
        pages: "2".into(),
        ..PdfRules::default()
    };
    let data = src
        .extract(&only_second, &AtomicBool::new(false), |_, _| {})
        .unwrap();
    assert!(matches!(
        library.preview_pdf_range(NAME, data.sections, false, only_second),
        Err(Error::PdfChapterRange)
    ));
    assert_eq!(library.export_json().unwrap(), snapshot);
    let grouped = src
        .extract(
            &PdfRules {
                length: 300,
                ..PdfRules::default()
            },
            &AtomicBool::new(false),
            |_, _| {},
        )
        .unwrap();
    assert_eq!(grouped.sections.len(), 3);
    assert!(grouped.sections[1].body.chars().count() > 300);
    library.preview_pdf(NAME, grouped.sections, false).unwrap();
    assert_eq!(library.import(NAME, "", 1).unwrap(), first_id);
    assert!(
        library
            .shelf()
            .unwrap()
            .cards
            .iter()
            .any(|c| c.id == first_id && c.favorite)
    );
    let mut rules = PdfRules {
        length: 300,
        sentences: false,
        ..PdfRules::default()
    };
    let cancel = AtomicBool::new(false);
    let result = src.extract(&rules, &cancel, |_, _| {}).unwrap();
    let titles = |r: &Extraction| {
        r.sections
            .iter()
            .map(|s| s.title.clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(
        titles(&result),
        [
            "5.1 Basics",
            "5.1 Basics",
            "5.2 Structure",
            "5.3 Example",
            "5.3 Example"
        ]
    );
    assert!(result.sections[1].body.starts_with("continued from"));
    assert!(src.contains(2, &result.sections[1].body));
    rules.pages = "2".into();
    let selected = src.extract(&rules, &cancel, |_, _| {}).unwrap();
    assert_eq!(
        titles(&selected),
        ["5.1 Basics", "5.2 Structure", "5.3 Example"]
    );

    // Simulate the older first-line title and reimport the same physical cards.
    let mut legacy = src.extract(&rules, &cancel, |_, _| {}).unwrap().sections;
    legacy[0].title = "continued from the first page.".into();
    let mut db = Library::open(":memory:").unwrap();
    db.preview_pdf(NAME, legacy, false).unwrap();
    let id = db.import(NAME, "", 0).unwrap();
    db.mark(id, Action::Favorite, true).unwrap();
    let plan = db.preview_pdf(NAME, selected.sections, false).unwrap();
    assert_eq!(plan.counts.to_archive, 0);
    assert_eq!(db.import(NAME, "", 1).unwrap(), id);
    let card = db
        .shelf()
        .unwrap()
        .cards
        .into_iter()
        .find(|c| c.id == id)
        .unwrap();
    assert_eq!(card.title, "5.1 Basics");
    assert!(card.favorite);
}

#[test]
fn blank_rows_separate_pdf_paragraphs_and_code_without_breaking_old_originals() {
    let code = "BT /M 12 Tf 40 730 Td 18 TL (# First) Tj T* /C 12 Tf <4E2D6587> Tj T* T* /M 12 Tf (# Second) Tj T* (next) Tj ET";
    let body = "BT /F 12 Tf 40 730 Td (Alpha) Tj ET BT /F 12 Tf 40 712 Td (Beta) Tj ET BT /F 12 Tf 40 676 Td (Gamma) Tj ET";
    let explicit = "BT /F 12 Tf (one) Tj T* ( ) Tj T* T* (two) Tj ET";
    let data = pdf(&[code, body, explicit]);
    let src = Source::load(&data).unwrap();
    let cards = src
        .extract(&PdfRules::default(), &AtomicBool::new(false), |_, _| {})
        .unwrap()
        .sections;
    assert_eq!(cards[0].body, "    # First\n中文\n\n    # Second\n    next");
    assert_eq!(cards[1].body, "Alpha\nBeta\n\nGamma");
    assert_eq!(cards[2].body, "one\n\n\ntwo");
    let joined = format!("{}\n{}", cards[0].body, cards[1].body);
    assert!(src.contains(1, &cards[0].body));
    assert!(src.contains(1, &cards[0].body.replace("\n\n", "\n")));
    assert!(src.contains_span(1, 2, &joined));
    assert!(src.contains_span(1, 2, &joined.replace("\n\n", "\n")));
    assert!(!src.contains_span(1, 2, &joined.replace("Beta", "other")));
}

#[test]
fn spacing_update_with_new_outline_and_blank_pages_keeps_the_live_card() {
    let mut db = Library::open(":memory:").unwrap();
    let parts = |parent: &str, body: &str| {
        vec![feedlearn_core::Section {
            title: "Example".into(),
            trail: format!("PDF · 第 1 页 · 章节{parent}"),
            body: body.into(),
        }]
    };
    db.preview_pdf(NAME, parts("", "First\nSecond"), false)
        .unwrap();
    let id = db.import(NAME, "", 0).unwrap();
    db.mark(id, Action::Favorite, true).unwrap();
    let preview = db
        .preview_pdf(NAME, parts(" / Unit", "First\n\nSecond"), true)
        .unwrap();
    assert_eq!(preview.counts.conflicts, 0);
    assert_eq!(preview.counts.modified, 1);
    assert_eq!(preview.counts.to_archive, 0);
    assert_eq!(db.import(NAME, "", 1).unwrap(), id);
    assert_eq!(db.detail(id).unwrap(), "First\n\nSecond");
    assert!(
        db.shelf()
            .unwrap()
            .cards
            .iter()
            .any(|c| c.id == id && c.favorite)
    );
    for changed in ["First\nSecond", "First\n\n Second", "First\n\nOther"] {
        assert!(matches!(
            db.preview_pdf(NAME, parts(" / Unit", changed), true),
            Err(Error::PartialPdf)
        ));
    }
}
