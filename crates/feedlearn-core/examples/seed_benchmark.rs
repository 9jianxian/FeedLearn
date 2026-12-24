//! Prepare an isolated SQLite library for the synthetic M0-02 measurements.
//! Usage: cargo run --release -p feedlearn-core --example seed_benchmark -- <new.db> [mixed|long|50k|100k|visual]

use feedlearn_core::{Action, Decision, Library, Result};
use std::{env, fs, path::PathBuf};

fn note(file: u32, profile: &str) -> String {
    let mut text = String::with_capacity(5 * 1024 * 1024);
    for i in 0..5000 {
        let long_title = if i % 10 == 0 {
            "中文长标题".repeat(20)
        } else {
            String::new()
        };
        let body = match (profile, i % 4) {
            ("long", _) => "一段正文。".repeat(65),
            (_, 0) => "短句".to_owned(),
            (_, 1) => "~~~js\nconst x = 1;\n~~~".to_owned(),
            (_, 2) => "|甲|乙|\n|---|---|\n|1|2|".to_owned(),
            _ => "一段正文。".repeat(180),
        };
        text.push_str("# 笔记");
        text.push_str(&file.to_string());
        text.push('第');
        text.push_str(&i.to_string());
        text.push('节');
        text.push_str(&long_title);
        text.push('\n');
        text.push_str(&body);
        text.push_str("\n\n");
    }
    text
}

fn visual_note() -> String {
    let title = format!(
        "一个非常长的中文标题用于检查两行截断、来源显示和阅读操作不会被推挤{}",
        "长标题".repeat(12)
    );
    let mut text = format!(
        "# {title}\n{}\n\n",
        "这是用于界面压力验收的合成正文，用来检查长标题和长摘要不会覆盖阅读操作。".repeat(28)
    );
    text.push_str("## 代码与长行\n");
    text.push_str("~~~text\n");
    text.push_str(&format!("const_value_without_spaces={}\n", "x".repeat(250)));
    for i in 0..16 {
        text.push_str(&format!(
            "    let item_{i} = {i}; // 保留缩进并检查代码块宽度\n"
        ));
    }
    text.push_str("~~~\n\n");
    text.push_str("## 宽表格\n|");
    text.push_str(
        &(1..=12)
            .map(|i| format!("第{i}列表头"))
            .collect::<Vec<_>>()
            .join("|"),
    );
    text.push_str("|\n|");
    text.push_str(&["---"; 12].join("|"));
    text.push_str("|\n|");
    text.push_str(
        &(1..=12)
            .map(|i| format!("单元格{i}内容"))
            .collect::<Vec<_>>()
            .join("|"),
    );
    text.push_str("|\n\n## 长正文\n");
    for i in 1..=24 {
        text.push_str(&format!(
            "第{i}段：滚动查看完整正文时，关闭按钮和顶部标题应保持可见。{}\n\n",
            "内容足够长以触发滚动区域。".repeat(6)
        ));
    }
    text.push_str("~~~rust\n");
    for i in 0..45 {
        text.push_str(&format!(
            "    let tail_{i} = {i}; // 末尾代码也可滚动查看\n"
        ));
    }
    text.push_str("~~~\n");
    text
}

fn run() -> Result<()> {
    let mut args = env::args().skip(1);
    let path = PathBuf::from(args.next().unwrap_or_else(|| {
        eprintln!("usage: seed_benchmark <new.db> [mixed|long]");
        std::process::exit(2);
    }));
    let profile = args.next().unwrap_or_else(|| "mixed".to_owned());
    assert!(matches!(
        profile.as_str(),
        "mixed" | "long" | "visual" | "50k" | "100k"
    ));
    assert!(!path.exists(), "refusing to overwrite an existing database");
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).expect("create benchmark directory");
    }
    let mut library = Library::open(&path)?;
    if profile == "visual" {
        // Synthetic archive history for real-window review screenshots.
        let archived_name = "归档示例.md";
        let archived_old = "# 待恢复的收藏\n这是一张保留学习状态的归档旧卡，可以恢复到当前笔记。\n\n# 已替换的草稿\n这是一段旧草稿正文，带有隐藏标记。\n";
        library.import(archived_name, archived_old, 0)?;
        let archived_ids = library
            .shelf()?
            .cards
            .into_iter()
            .filter(|card| card.name == archived_name)
            .map(|card| card.id)
            .collect::<Vec<_>>();
        library.mark(archived_ids[0], Action::Favorite, true)?;
        library.mark(archived_ids[0], Action::Mastered, true)?;
        library.mark(archived_ids[0], Action::Read, true)?;
        library.mark(archived_ids[1], Action::Dismissed, true)?;
        let archived_new =
            "# 待恢复的收藏（新版）\n新版本已替换旧正文。\n\n# 新草稿\n现在的草稿正文。\n";
        let archived_preview = library.review(archived_name, archived_new, &[])?;
        assert_eq!(archived_preview.counts.conflicts, 2);
        library.import_with(
            archived_name,
            archived_new,
            archived_preview.revision,
            &[
                Decision {
                    index: 0,
                    old_id: None,
                },
                Decision {
                    index: 1,
                    old_id: None,
                },
            ],
        )?;
        assert_eq!(library.archive_count()?, 2);

        // Stage a previously imported folder whose one note now needs review.
        let root = path.with_extension("scan");
        fs::create_dir(&root)?;
        let file = root.join("待核对.md");
        fs::write(&file, "# 旧章节\n旧内容")?;
        let scan = library.scan_folder(&root, &std::sync::atomic::AtomicBool::new(false))?;
        library.apply_folder(
            &scan,
            &[feedlearn_core::FolderChoice {
                index: 0,
                link: false,
                retained: vec![],
                decisions: Vec::new(),
            }],
        )?;
        fs::write(&file, "# 新章节\n不同的内容")?;

        // Offline fixture. Never contact the example domain.
        let url = "https://example.org/feed";
        let source = library.subscribe(url)?;
        let job = library.refresh_requests(Some(source))?.pop().unwrap();
        let xml = r#"<rss version="2.0"><channel><title>开发者周刊</title>
        <item><guid>one</guid><title>离线阅读的实践</title><description><![CDATA[<p>用本地缓存保留阅读进度。</p><img src="/pixel">]]></description><content type="html"><![CDATA[<p>缓存正文第一段。</p><p>断网后仍可继续阅读。</p>]]></content><link>/post</link></item>
        <item><guid>two</guid><title>分层测试指南</title><content type="html"><![CDATA[<p>用合成样本覆盖异常路径。</p>]]></content></item></channel></rss>"#;
        library.apply_refresh(
            &job,
            Ok(feedlearn_core::feeds::Response::Fresh {
                feed: feedlearn_core::feeds::parse_feed(xml.as_bytes(), url)?,
                etag: None,
                modified: None,
            }),
        )?;

        let name = "界面压力测试.md";
        let text = visual_note();
        let preview = library.preview(name, &text)?;
        println!("visual fixture preview: {:?}", preview.titles);
        library.import(name, &text, preview.revision)?;
        let shelf = library.shelf()?;
        println!(
            "ready: {} active cards, {} bytes of summaries; {}",
            shelf.cards.len(),
            shelf.cards.iter().map(|c| c.summary.len()).sum::<usize>(),
            path.display()
        );
        return Ok(());
    }
    let files = match profile.as_str() {
        "50k" => 10,
        "100k" => 20,
        _ => 2,
    };
    for file in 1..=files {
        let name = format!("合成笔记{file}.md");
        let text = note(file, &profile);
        let preview = library.preview(&name, &text)?;
        assert_eq!(preview.titles.len(), 5000);
        library.import(&name, &text, preview.revision)?;
        println!(
            "imported {name}: {} cards, {} bytes of Markdown",
            preview.titles.len(),
            text.len()
        );
    }
    let shelf = library.shelf()?;
    println!(
        "ready: {} active cards, {} bytes of summaries; {}",
        shelf.cards.len(),
        shelf.cards.iter().map(|c| c.summary.len()).sum::<usize>(),
        path.display()
    );
    Ok(())
}

fn main() {
    if let Err(error) = run() {
        eprintln!("seed failed: {error}");
        std::process::exit(1);
    }
}
