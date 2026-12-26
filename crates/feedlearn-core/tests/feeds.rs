use feedlearn_core::{
    Action, Error, Library,
    feeds::{MAX_BYTES, Response, feed_url, parse_feed},
};
use std::collections::HashSet;
use tempfile::tempdir;

const BASE: &str = "https://example.org/notes/feed";
const RSS: &str = r#"<rss version="2.0"><channel><title>知识日报</title>
<item><guid>one</guid><title>第一条</title><description><![CDATA[<p>新消息 &amp; 内容</p><img src="https://example.org/a"><script>secret()</script><iframe>frame</iframe>]]></description><link>/post</link><pubDate>Wed, 21 Oct 2015 07:28:00 GMT</pubDate></item>
<item><guid>one</guid><title>重复</title></item>
<item><title>更新</title><link>https://example.org/second</link><pubDate>2025-01-01T12:00:00Z</pubDate></item>
</channel></rss>"#;

fn fresh(xml: &str) -> Result<Response, String> {
    Ok(Response::Fresh {
        feed: parse_feed(xml.as_bytes(), BASE).unwrap(),
        etag: Some("v1".into()),
        modified: None,
    })
}

#[test]
fn parses_rss_atom_and_rejects_unsafe_input() {
    let feed = parse_feed(RSS.as_bytes(), BASE).unwrap();
    assert_eq!(feed.items.len(), 2);
    assert_eq!(feed.items[0].summary, "新消息 & 内容");
    assert_eq!(
        feed.items[0].link.as_deref(),
        Some("https://example.org/post")
    );
    assert_eq!(feed.items[1].identity, "https://example.org/second");
    let atom = r#"<feed xmlns="http://www.w3.org/2005/Atom"><title>消息</title>
        <entry><id>1</id><title>简讯</title><link rel="self" href="/feed"/><link href="javascript:bad()"/>
        <summary type="html">&lt;b&gt;摘要&lt;/b&gt;</summary><content>不保存全文</content><updated>2026-01-01T00:00:00Z</updated></entry>
        <entry><id>2</id><link href="next"/><title>后续</title></entry></feed>"#;
    let items = parse_feed(atom.as_bytes(), BASE).unwrap().items;
    assert_eq!(items[0].summary, "摘要");
    assert!(items[0].link.is_none());
    assert!(items[0].published.is_some());
    assert_eq!(
        items[1].link.as_deref(),
        Some("https://example.org/notes/next")
    );
    for url in [
        "file:///a",
        "https://user:pass@example.com/rss",
        "http://example.org",
        "data:text/xml,x",
    ] {
        assert!(feed_url(url).is_err());
    }
    for xml in [
        "<html/>",
        "<rss><channel/>",
        "<!DOCTYPE rss [<!ENTITY a 'test'>]><rss><channel><title>&a;</title></channel></rss>",
        "<feed><title>x</title><entry><title>missing link</title></entry></feed>",
    ] {
        assert!(parse_feed(xml.as_bytes(), BASE).is_err());
    }
    assert!(parse_feed(&[255], BASE).is_err());
    assert!(parse_feed(&vec![1; MAX_BYTES + 1], BASE).is_err());
}

#[test]
fn refresh_is_idempotent_preserves_marks_and_isolates_failures() {
    let dir = tempdir().unwrap();
    let file = dir.path().join("rss.db");
    let mut db = Library::open(&file).unwrap();
    let a = db.subscribe(BASE).unwrap();
    assert!(matches!(
        db.subscribe(&format!("{BASE}#other")),
        Err(Error::FeedExists)
    ));
    let b = db.subscribe("https://example.com/other").unwrap();
    let get = |db: &Library, id| db.refresh_requests(Some(id)).unwrap().pop().unwrap();
    let first = get(&db, a);
    assert_eq!(db.apply_refresh(&first, fresh(RSS)).unwrap(), 2);
    assert!(matches!(
        db.apply_refresh(&first, fresh(RSS)),
        Err(Error::Stale)
    ));
    let order = db.stream_ids(false).unwrap();
    let card = order[1];
    assert_eq!(
        db.article_link(card).unwrap().as_deref(),
        Some("https://example.org/post")
    );
    for a in [
        Action::Favorite,
        Action::Mastered,
        Action::Later,
        Action::Read,
        Action::Resume,
    ] {
        db.mark(card, a, true).unwrap();
    }
    let changed = RSS
        .replace("第一条", "改标题")
        .replace("新消息", "合成新摘要");
    assert_eq!(db.apply_refresh(&get(&db, a), fresh(&changed)).unwrap(), 0);
    db.apply_refresh(&get(&db, a), Err("HTTP 503".into()))
        .unwrap();
    assert_eq!(get(&db, a).etag.as_deref(), Some("v1"));
    assert_eq!(db.apply_refresh(&get(&db, b), fresh(RSS)).unwrap(), 2);
    let req = get(&db, a);
    db.set_subscription(a, false).unwrap();
    assert!(db.apply_refresh(&req, fresh(RSS)).is_err());
    assert_eq!(db.refresh_requests(None).unwrap().len(), 1);
    drop(db);
    let mut db = Library::open(&file).unwrap();
    let index = db.index().unwrap();
    assert_eq!(index.current, Some(card));
    let c = index.cards.iter().find(|c| c.0 == card).unwrap();
    assert_eq!(c.4, 11);
    assert!(c.5.is_some());
    assert_eq!(c.2, "改标题");
    assert_eq!(
        db.search_page(&db.search("合成新摘要").unwrap(), 0)
            .unwrap()
            .rows[0]
            .id,
        card
    );
    assert_eq!(db.stream_ids(false).unwrap().len(), 4);
    assert_eq!(
        db.subscriptions().unwrap()[1].error.as_deref(),
        Some("HTTP 503")
    );
    db.set_subscription(a, true).unwrap();
    db.apply_refresh(&get(&db, a), Ok(Response::Unchanged))
        .unwrap();
    db.mark(card, Action::Dismissed, true).unwrap();
    let mixed = db.stream_ids(true).unwrap();
    assert_eq!(mixed.len(), 9);
    assert!(!mixed.contains(&card));
    assert_eq!(mixed.iter().collect::<HashSet<_>>().len(), 9);
    assert_eq!(db.stream_ids(true).unwrap(), mixed);
}

#[test]
fn ten_mixed_pages_use_quotas_and_keep_reading_position() {
    let mut db = Library::open(":memory:").unwrap();
    let notes = (0..70)
        .map(|i| format!("# 笔记{i}\n内容{i}\n"))
        .collect::<String>();
    db.import("笔记.md", &notes, 0).unwrap();
    let feed = db.subscribe(BASE).unwrap();
    let items = (0..30)
        .map(|i| format!("<item><guid>{i}</guid><title>文章{i}</title></item>"))
        .collect::<String>();
    let job = db.refresh_requests(Some(feed)).unwrap().pop().unwrap();
    db.apply_refresh(
        &job,
        fresh(&format!(
            "<rss><channel><title>周刊</title>{items}</channel></rss>"
        )),
    )
    .unwrap();
    let articles = db.stream_ids(false).unwrap();
    let order = db.stream_ids(true).unwrap();
    assert_eq!(order.iter().collect::<HashSet<_>>().len(), 106);
    for page in order[..100].as_chunks::<10>().0 {
        assert_eq!(page.iter().filter(|id| articles.contains(id)).count(), 3);
        for &id in page {
            db.mark(id, Action::Resume, true).unwrap();
            assert!(!db.summary(id).unwrap().is_empty());
        }
    }
    assert_eq!(db.index().unwrap().current, Some(order[99]));
    assert_eq!(db.stream_ids(true).unwrap(), order);
    assert_eq!(
        order
            .into_iter()
            .filter(|id| articles.contains(id))
            .collect::<Vec<_>>(),
        articles
    );
}

#[test]
fn atom_missing_summary_uses_excerpt_and_keeps_complete_safe_content() {
    let long = "内容".repeat(1300);
    let xml = format!(
        r#"<feed xmlns="http://www.w3.org/2005/Atom"><title>Blog</title><entry><id>article</id>
       <title>技术记录</title><summary>   </summary><content type="html">&lt;p&gt;开头 &amp;amp; 引言&lt;/p&gt;&lt;p&gt;{long}&lt;/p&gt;&lt;pre&gt;let a = 1;
  let b = 2;&lt;/pre&gt;&lt;script&gt;ignored&lt;/script&gt;&lt;img src="https://example.org/t"/&gt;&lt;p&gt;末段&lt;/p&gt;</content></entry></feed>"#
    );
    let dir = tempdir().unwrap();
    let path = dir.path().join("cache.db");
    let mut db = Library::open(&path).unwrap();
    db.subscribe(BASE).unwrap();
    let req = db.refresh_requests(None).unwrap().pop().unwrap();
    db.apply_refresh(&req, fresh(&xml)).unwrap();
    drop(db);
    let db = Library::open(&path).unwrap();
    let id = db.stream_ids(false).unwrap()[0];
    let summary = db.summary(id).unwrap();
    assert!(summary.starts_with("开头 & 引言 内容"));
    assert!(summary.ends_with('…') && summary.chars().count() <= 320);
    let full = db.detail(id).unwrap();
    assert!(full.contains(&long) && full.ends_with("末段"));
    assert!(full.contains("let a = 1;\n  let b = 2;"));
    assert!(!full.contains("ignored") && !full.contains("https://"));
}

#[test]
fn distinct_summary_and_content_with_xml_namespaces_and_no_external_fetch() {
    let xml = r#"<rss xmlns:full="http://purl.org/rss/1.0/modules/content/"><channel><title>刊物</title>
        <item><guid>1</guid><description>作者摘要</description><full:encoded><![CDATA[<p>正文甲</p><p>正文乙</p>]]></full:encoded></item>
        <item><guid>2</guid><description>单独摘要</description><content src="https://example.org/remote"/></item>
        <item><guid>3</guid><content>无摘要有正文</content></item></channel></rss>"#;
    let mut db = Library::open(":memory:").unwrap();
    db.subscribe(BASE).unwrap();
    let req = db.refresh_requests(None).unwrap().pop().unwrap();
    db.apply_refresh(&req, fresh(xml)).unwrap();
    let ids = db.stream_ids(false).unwrap();
    assert_eq!(db.summary(ids[0]).unwrap(), "作者摘要");
    assert_eq!(db.detail(ids[0]).unwrap(), "正文甲\n\n正文乙");
    assert_eq!(db.detail(ids[1]).unwrap(), "单独摘要");
    assert_eq!(db.summary(ids[2]).unwrap(), "无摘要有正文");
    let atom = r#"<feed xmlns="http://www.w3.org/2005/Atom"><title>F</title><entry><id>1</id>
       <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>one</p><p>two</p></div></content></entry>
       <entry><id>2</id><content type="text">Vec&lt;T&gt;</content></entry></feed>"#;
    let f = parse_feed(atom.as_bytes(), BASE).unwrap();
    assert_eq!(f.items[0].content.as_deref(), Some("one\n\ntwo"));
    assert_eq!(f.items[1].summary, "Vec<T>");
}

#[test]
fn custom_mapping_is_per_url_and_resets_only_its_own_validators() {
    use feedlearn_core::feeds::{ParseRules, parse_with_rules};
    let xml = r#"<rss xmlns:x="urn:example"><channel><title>News</title><item><guid>a</guid><title>普通标题</title>
       <x:headline>自定义标题</x:headline><x:brief>手动摘要</x:brief><x:body>完整内容供测试</x:body><content>自动正文</content>
       </item></channel></rss>"#;
    let dir = tempdir().unwrap();
    let path = dir.path().join("sites.db");
    let mut db = Library::open(&path).unwrap();
    let a = db.subscribe(BASE).unwrap();
    let b = db.subscribe("https://example.org/other").unwrap();
    let get = |db: &Library, id| db.refresh_requests(Some(id)).unwrap().pop().unwrap();
    for job in db.refresh_requests(None).unwrap() {
        db.apply_refresh(&job, fresh(xml)).unwrap();
    }
    let id = db.stream_ids(false).unwrap()[0];
    db.mark(id, Action::Favorite, true).unwrap();
    let old = get(&db, a);
    let mut rules = ParseRules {
        title: "x:headline".into(),
        summary: "x:brief".into(),
        content: "x:body".into(),
        length: 4,
    };
    db.set_feed_rules(a, Some(&rules)).unwrap();
    assert!(matches!(
        db.apply_refresh(&old, Ok(Response::Unchanged)),
        Err(Error::Stale)
    ));
    drop(db);
    let mut db = Library::open(&path).unwrap();
    let req = get(&db, a);
    assert_eq!(req.rules.as_ref(), Some(&rules));
    assert!(req.etag.is_none());
    assert!(get(&db, b).rules.is_none() && get(&db, b).etag.is_some());
    let feed = parse_with_rules(xml.as_bytes(), BASE, req.rules.as_ref().unwrap()).unwrap();
    assert_eq!(feed.items[0].title, "自定义标题");
    assert_eq!(feed.items[0].summary, "手动摘要");
    assert_eq!(feed.items[0].content.as_deref(), Some("完整内容供测试"));
    rules.summary.clear();
    let fallback = parse_with_rules(xml.as_bytes(), BASE, &rules).unwrap();
    assert_eq!(fallback.items[0].summary, "完整内…");
    assert_eq!(
        db.apply_refresh(
            &req,
            Ok(Response::Fresh {
                feed,
                etag: Some("next".into()),
                modified: None
            })
        )
        .unwrap(),
        0
    );
    assert_eq!(db.detail(id).unwrap(), "完整内容供测试");
    assert!(
        db.shelf()
            .unwrap()
            .cards
            .iter()
            .any(|c| c.id == id && c.favorite)
    );
    rules.content = "a/../b".into();
    assert!(db.set_feed_rules(a, Some(&rules)).is_err());
    assert_eq!(get(&db, a).etag.as_deref(), Some("next"));
    db.set_feed_rules(a, None).unwrap();
    assert!(get(&db, a).rules.is_none() && get(&db, a).etag.is_none());
    db.apply_refresh(&get(&db, a), fresh(xml)).unwrap();
    assert_eq!(db.detail(id).unwrap(), "自动正文");
}

#[test]
fn only_due_enabled_sources_are_scheduled_and_errors_wait_for_next_interval() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("schedule.db");
    let mut db = Library::open(&path).unwrap();
    let a = db.subscribe(BASE).unwrap();
    let b = db.subscribe("https://example.org/b").unwrap();
    assert!(db.due_requests().unwrap().is_empty());
    assert!(db.set_refresh_interval(1).is_err());
    db.set_refresh_interval(15).unwrap();
    db.set_subscription(b, false).unwrap();
    drop(db);
    let mut db = Library::open(&path).unwrap();
    assert_eq!(db.refresh_interval().unwrap(), 15);
    let jobs = db.due_requests().unwrap();
    assert_eq!(jobs.len(), 1);
    assert_eq!(jobs[0].id, a);
    db.apply_refresh(&jobs[0], Err("offline".into())).unwrap();
    assert!(db.due_requests().unwrap().is_empty());
    assert_eq!(db.refresh_requests(None).unwrap().len(), 1);
    rusqlite::Connection::open(&path)
        .unwrap()
        .execute(
            "UPDATE rss_source SET checked=unixepoch()-900 WHERE document_id=?1",
            [a],
        )
        .unwrap();
    let job = db.due_requests().unwrap().pop().unwrap();
    db.apply_refresh(&job, fresh(RSS)).unwrap();
    assert!(db.due_requests().unwrap().is_empty());
    db.set_subscription(b, true).unwrap();
    assert_eq!(db.due_requests().unwrap()[0].id, b);
    db.set_refresh_interval(0).unwrap();
    assert!(db.due_requests().unwrap().is_empty());
}

#[test]
fn unsubscribe_is_atomic_and_an_old_download_cannot_repopulate_a_readded_url() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("remove.db");
    let mut db = Library::open(&path).unwrap();
    let other = db.subscribe("https://example.org/b").unwrap();
    let id = db.subscribe(BASE).unwrap();
    let stale = db.refresh_requests(Some(id)).unwrap().pop().unwrap();
    db.apply_refresh(&stale, fresh(RSS)).unwrap();
    db.set_feed_rules(id, Some(&Default::default())).unwrap();
    let card = db.stream_ids(false).unwrap()[0];
    db.mark(card, Action::Favorite, true).unwrap();
    db.mark(card, Action::Resume, true).unwrap();
    assert!(db.unsubscribe(1).is_err());
    let conn = rusqlite::Connection::open(&path).unwrap();
    conn.execute_batch("CREATE TRIGGER fail_delete BEFORE DELETE ON rss_source BEGIN SELECT RAISE(ABORT,'test'); END;").unwrap();
    assert!(db.unsubscribe(id).is_err());
    assert_eq!(db.index().unwrap().current, Some(card));
    assert_eq!(db.subscriptions().unwrap()[0].count, 2);
    conn.execute_batch("DROP TRIGGER fail_delete").unwrap();
    db.unsubscribe(id).unwrap();
    drop(db);
    let mut db = Library::open(&path).unwrap();
    assert!(db.index().unwrap().current.is_none());
    assert_eq!(db.subscriptions().unwrap().len(), 1);
    assert_eq!(db.subscriptions().unwrap()[0].id, other);
    assert_eq!(db.index().unwrap().cards.len(), 6);
    assert!(db.detail(card).is_err());
    assert_eq!(
        db.search_page(&db.search("第一条").unwrap(), 0)
            .unwrap()
            .total,
        0
    );
    for table in ["rss_rules", "rss_item", "resume"] {
        assert_eq!(
            conn.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            0
        );
    }
    db.subscribe(BASE).unwrap();
    assert!(matches!(
        db.apply_refresh(&stale, fresh(RSS)),
        Err(Error::Stale)
    ));
}
#[test]
fn description_only_keeps_full_structured_article_and_image_positions() {
    let xml = format!(
        r#"<rss><channel><title>Test</title><item><guid>id</guid><description><![CDATA[<h2>章节</h2>
    <p><strong>示例</strong> <a href="/path">访问</a></p><img src="/photo"/>
    <ul><li>列表</li></ul><table><tr><th>标题</th></tr><tr><td>值</td></tr></table>
    <p>前<a href="/click"><img src="/linked"/></a>中文</p><p>{}结尾</p><script>hidden</script><a href="javascript:void(0)">标签</a>]]></description></item></channel></rss>"#,
        "中".repeat(2000)
    );
    let item = parse_feed(xml.as_bytes(), BASE).unwrap().items.remove(0);
    let body = item.content.unwrap();
    assert!(body.starts_with("## 章节") && body.contains("**示例**"));
    assert!(body.contains("[访问](https://example.org/path)") && body.contains("- 列表"));
    assert!(body.contains("|标题|\n|---|\n|值|") && body.contains("结尾"));
    assert!(!body.contains("hidden") && !body.contains("javascript:"));
    assert!(body[..item.figures[0].anchor].ends_with("/path)"));
    assert!(body[item.figures[1].anchor..].starts_with("中文"));
    assert!(item.summary.chars().count() <= 1500 && !item.summary.contains("**"));
    if let Some(path) = std::env::var_os("FEEDLEARN_RSS_FIXTURE") {
        let data = std::fs::read(path).unwrap();
        let feed = parse_feed(&data, BASE).unwrap();
        let mut db = Library::open(":memory:").unwrap();
        db.subscribe(BASE).unwrap();
        let req = db.refresh_requests(None).unwrap().pop().unwrap();
        db.apply_refresh(&req, fresh(std::str::from_utf8(&data).unwrap()))
            .unwrap();
        for id in db.stream_ids(false).unwrap() {
            db.media_blocks(id).unwrap();
        }
        eprintln!(
            "rss fixture articles={}, figures={}",
            feed.items.len(),
            feed.items
                .iter()
                .map(|item| item.figures.len())
                .sum::<usize>()
        );
        assert!(
            feed.items.iter().any(|it| it
                .content
                .as_ref()
                .is_some_and(|text| text.contains("## ")
                    && text.chars().count() > 1500
                    && text.contains("**")))
        );
    }
}

#[test]
fn marked_articles_survive_unsubscribe_in_place_without_a_feed() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("kept.db");
    let mut db = Library::open(&path).unwrap();
    let id = db.subscribe(BASE).unwrap();
    let req = db.refresh_requests(Some(id)).unwrap().pop().unwrap();
    db.apply_refresh(&req, fresh(RSS)).unwrap();
    let ids = db.stream_ids(false).unwrap();
    let text = db.detail(ids[0]).unwrap();
    db.mark(ids[0], Action::Favorite, true).unwrap();
    db.mark(ids[0], Action::Resume, true).unwrap();
    assert_eq!(db.kept_articles(id).unwrap(), 1);
    let conn = rusqlite::Connection::open(&path).unwrap();
    conn.execute_batch("CREATE TRIGGER fail_keep BEFORE DELETE ON rss_source BEGIN SELECT RAISE(ABORT,'test'); END;").unwrap();
    assert!(db.remove_subscription(id, true).is_err());
    assert_eq!(db.kept_articles(id).unwrap(), 1);
    conn.execute_batch("DROP TRIGGER fail_keep").unwrap();
    db.remove_subscription(id, true).unwrap();
    drop(db);
    let db = Library::open(&path).unwrap();
    assert!(db.subscriptions().unwrap().is_empty());
    assert!(db.detail(ids[0]).unwrap().starts_with(&text));
    assert!(db.detail(ids[1]).is_err());
    assert_eq!(db.index().unwrap().current, Some(ids[0]));
    assert_eq!(
        conn.query_row(
            "SELECT favorite FROM card_state WHERE card_id=?1",
            [ids[0]],
            |r| r.get::<_, i64>(0)
        )
        .unwrap(),
        1
    );
}
