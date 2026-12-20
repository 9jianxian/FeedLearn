use feedlearn_core::{DocumentFormat, Error, MAX_TEXT_BYTES, Section, parse_document};

#[test]
fn normalized_sections_keep_format_hierarchy_and_whitespace() {
    let md = parse_document(
        "book.MARKDOWN",
        "\u{feff}# 网络\r\n## TCP\r\n  内容  \r\n\r\n",
    )
    .unwrap();
    assert_eq!(md.format, DocumentFormat::Markdown);
    assert_eq!(
        md.sections,
        [Section {
            title: "TCP".into(),
            trail: "网络".into(),
            body: "  内容  ".into()
        }]
    );
    let txt = parse_document("book.TxT", "\u{feff}# 网络\r\n## TCP\r\n \r\n正文").unwrap();
    assert_eq!(txt.format, DocumentFormat::PlainText);
    assert_eq!(txt.sections.len(), 2);
    assert_eq!(txt.sections[0].title, "# 网络");
    assert_eq!(txt.sections[0].body, "# 网络\n## TCP");
    assert_eq!(txt.sections[1].body, "正文");
}

#[test]
fn document_dispatch_does_not_accept_binary_or_unreleased_formats() {
    assert!(matches!(
        parse_document("test.pdf", "%PDF-1.7"),
        Err(Error::Name)
    ));
    assert!(matches!(
        parse_document("test.txt", "a\0b"),
        Err(Error::InvalidFile)
    ));
    assert!(matches!(
        parse_document("x.md", &"a".repeat(MAX_TEXT_BYTES + 1)),
        Err(Error::InvalidFile)
    ));
    assert_eq!(
        DocumentFormat::from_extension("MD"),
        Some(DocumentFormat::Markdown)
    );
    assert_eq!(DocumentFormat::from_extension("pdf"), None);
}
