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
