//! End-to-end core timing on a synthetic file database, independent of user profiles.
use feedlearn_core::Library;
use std::time::Instant;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let tmp = tempfile::tempdir()?;
    let mut db = Library::open(tmp.path().join("search.db"))?;
    let mut text = String::new();
    for i in 0..5000 {
        let token = match i % 5 {
            0 => "连接池",
            1 => "连接",
            2 => "SQLite",
            3 => "foo_bar",
            _ => "foo-bar",
        };
        text.push_str(&format!("# 条目{i}\n{} {token} {i}\n", "资料".repeat(410)));
        if i % 1000 == 999 {
            db.import(&format!("基准{}.md", i / 1000), &text, 0)?;
            text.clear();
        }
    }
    let order = db.index()?.cards;
    let reader = db.scan_reader()?;
    for (query, group) in [
        ("连接", 1),
        ("连接池", 0),
        ("sqlite", 2),
        ("foo_bar", 3),
        ("foo-bar", 4),
    ] {
        let expected = order[..5000]
            .iter()
            .enumerate()
            .filter(|(i, _)| i % 5 == group || (group == 1 && i % 5 == 0))
            .map(|(_, c)| c.0)
            .collect::<Vec<_>>();
        let mut first = vec![];
        let mut second = vec![];
        for pass in 0..5 {
            let start = Instant::now();
            let hits = reader.search(query)?;
            let page = reader.search_page(&hits, 0)?;
            first.push(start.elapsed());
            let start = Instant::now();
            let next = reader.search_page(&hits, 1)?;
            second.push(start.elapsed());
            assert_eq!(page.total, expected.len());
            if pass == 0 {
                let mut got = vec![];
                for n in 0..page.pages {
                    got.extend(reader.search_page(&hits, n)?.rows.into_iter().map(|r| r.id));
                }
                assert_eq!(got, expected);
            }
            assert_eq!(next.rows[0].id, expected[25]);
        }
        first.sort();
        second.sort();
        println!(
            "{query} rows={} first={:.3}ms next={:.3}ms",
            expected.len(),
            first[2].as_secs_f64() * 1000.,
            second[2].as_secs_f64() * 1000.
        );
    }
    let start = Instant::now();
    let review = db.recommendations(100, 9)?;
    assert_eq!(review.len(), 5006);
    println!(
        "review {} {:.3}ms",
        review.len(),
        start.elapsed().as_secs_f64() * 1000.
    );
    Ok(())
}
