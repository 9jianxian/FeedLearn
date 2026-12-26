use feedlearn_core::{Action, Error, Library};
use std::collections::HashSet;

fn ids(db: &Library, q: &str) -> Vec<i64> {
    let hits = db.search(q).unwrap();
    let first = db.search_page(&hits, 0).unwrap();
    (0..first.pages)
        .flat_map(|p| {
            db.search_page(&hits, p)
                .unwrap()
                .rows
                .into_iter()
                .map(|r| r.id)
        })
        .collect()
}

#[test]
fn literal_full_text_and_stable_pages() {
    let mut db = Library::open(":memory:").unwrap();
    let mut text = format!(
        "# 连接池\n{}SQLite foo_bar foo-bar 100% \"abc\" 连接池\n# 连接\nfooXbar\n",
        "远".repeat(950)
    );
    for i in 0..51 {
        text.push_str(&format!("# 页{i}\n共同关键词 {i}\n"));
    }
    let id = db.import("foo_bar.md", &text, 0).unwrap();
    let cards = db.index().unwrap().cards;
    let expected = cards[..53].iter().map(|r| r.0).collect::<Vec<_>>();
    for q in [
        "sqlite",
        "SQLITE",
        "foo-bar",
        "100%",
        "\"abc\"",
        "连接池",
        "_b",
    ] {
        let got = ids(&db, q);
        if q == "_b" {
            assert_eq!(got, expected);
        } else {
            assert_eq!(got, vec![id], "{q}");
        }
    }
    assert_eq!(ids(&db, "连接"), expected[..2]);
    assert_eq!(ids(&db, "foo_bar"), expected);
    assert_eq!(ids(&db, "共同关键词"), expected[2..]);
    let hits = db.search("sqlite").unwrap();
    assert!(
        db.search_page(&hits, 0).unwrap().rows[0]
            .summary
            .contains("SQLite")
    );
    assert!(db.search_page(&hits, 1).is_err());
    assert!(matches!(db.search("ab\0"), Err(Error::InvalidQuery)));
    assert!(ids(&db, "\" OR *").is_empty());
}

#[test]
fn rebuild_preserves_marks_and_archives_follow_updates() {
    let mut db = Library::open(":memory:").unwrap();
    let id = db
        .import("状态.md", "# 甲\nabc123\n# 乙\nfoo_bar", 0)
        .unwrap();
    for flag in [
        Action::Later,
        Action::Favorite,
        Action::Dismissed,
        Action::Read,
    ] {
        db.mark(id, flag, true).unwrap();
    }
    let archived = ids(&db, "foo_bar")[0];
    db.mark(archived, Action::Later, true).unwrap();
    db.import("状态.md", "# 甲\nxyz789", 1).unwrap();
    assert!(ids(&db, "abc123").is_empty());
    assert!(ids(&db, "foo_bar").is_empty());
    let before = db.index().unwrap();
    db.rebuild_search().unwrap();
    assert_eq!(ids(&db, "xyz789"), vec![id]);
    let after = db.index().unwrap();
    assert_eq!(before.current, after.current);
    assert_eq!(after.cards[0].4, 13);
    assert_eq!(before.cards[0].5, after.cards[0].5);
    assert!(after.cards[0].5.is_some());
    assert_eq!(db.detail(id).unwrap(), "xyz789");
    db.restore(archived).unwrap();
    assert_eq!(ids(&db, "foo_bar"), vec![archived]);
    assert_eq!(db.index().unwrap().cards[1].4, 8);
}

#[test]
fn seeded_review_filters_and_reduces_recent_or_mastered_priority() {
    let mut db = Library::open(":memory:").unwrap();
    let cards = db.index().unwrap().cards;
    let id = |i: usize| cards[i].0;
    db.mark(id(0), Action::Later, true).unwrap();
    db.mark(id(1), Action::Favorite, true).unwrap();
    db.mark(id(2), Action::Read, true).unwrap();
    db.mark(id(3), Action::Mastered, true).unwrap();
    db.mark(id(4), Action::Dismissed, true).unwrap();
    let now = db.index().unwrap().cards[2].5.unwrap();
    let order = db.recommendations(now, 9).unwrap();
    assert_eq!(order, db.recommendations(now, 9).unwrap());
    assert_eq!(order.iter().map(|r| r.0).collect::<HashSet<_>>().len(), 5);
    assert!(!order.iter().any(|r| r.0 == id(4)));
    for (i, s) in ["稍后再看", "收藏回顾", "近期已读", "已掌握"]
        .iter()
        .enumerate()
    {
        assert!(order.iter().find(|r| r.0 == id(i)).unwrap().1.contains(s));
    }
    let mut rank = [0; 6];
    for seed in 0..256 {
        for (n, r) in db.recommendations(now, seed).unwrap().iter().enumerate() {
            rank[cards.iter().position(|c| c.0 == r.0).unwrap()] += n;
        }
    }
    assert!(rank[0] < rank[5] && rank[1] < rank[5] && rank[5] < rank[2] && rank[5] < rank[3]);
    assert!(
        db.recommendations(now + 604800, 9)
            .unwrap()
            .iter()
            .any(|r| r.0 == id(2) && r.1 == "一周未读")
    );
}

#[test]
fn grouped_search_counts_the_entire_filtered_result_before_paging() {
    let mut db = Library::open(":memory:").unwrap();
    let body = (0..30)
        .map(|i| format!("## Example {i}\nproxy_pass host-{i}\n"))
        .collect::<String>();
    let first = db.import("manual.md", &body, 0).unwrap();
    let best = db
        .import(
            "notes.md",
            "# proxy_pass\nhost-1\n# Other\nproxy_pass elsewhere",
            0,
        )
        .unwrap();
    db.mark(first, Action::Later, true).unwrap();
    db.mark(first, Action::Read, true).unwrap();
    let hits = db.search_in("proxy_pass", "group:notes").unwrap();
    let page = db.search_page(&hits, 0).unwrap();
    assert_eq!((page.sources, page.total, page.pages), (2, 32, 2));
    assert_eq!(page.rows[0].id, best);
    assert_eq!(page.rows[1].name, "notes.md");
    assert_eq!(page.rows[2].matches, 30);
    assert_eq!(db.search_page(&hits, 1).unwrap().rows[0].matches, 30);
    for scope in ["group:later", "history", "group:all:later"] {
        let hits = db.search_in("proxy_pass", scope).unwrap();
        let page = db.search_page(&hits, 0).unwrap();
        assert_eq!(
            (page.total, page.rows[0].matches, page.rows[0].id),
            (1, 1, first)
        );
    }
}
