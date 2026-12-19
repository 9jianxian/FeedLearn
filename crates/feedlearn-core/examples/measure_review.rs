//! Compare matching costs across releases using the same synthetic inputs.
use feedlearn_core::Library;
use std::time::Instant;

fn measure(db: &Library, label: &str, count: usize, text: &str) {
    let mut times = [0; 5];
    for sample in &mut times {
        let start = Instant::now();
        let result = db.preview("bench.md", text).unwrap();
        *sample = start.elapsed().as_micros();
        assert_eq!(result.items.len(), count);
        match label {
            "unchanged" => assert_eq!(result.counts.unchanged, count),
            "partial" => assert_eq!(result.counts.modified, count / 10),
            "edited" | "renamed" => assert_eq!(result.counts.modified, count),
            "duplicate" => assert_eq!(result.counts.conflicts, count),
            _ => unreachable!(),
        }
    }
    times.sort();
    println!("{label} {count} {:.2} ms", times[2] as f64 / 1000.);
}

fn main() {
    for n in [1000, 2000, 4000, 5000] {
        let mut db = Library::open(":memory:").unwrap();
        let make = |name: &str, every: usize| {
            (0..n)
                .map(|i| {
                    let prefix = if every > 0 && i % every == 0 {
                        "changed"
                    } else {
                        "old"
                    };
                    format!("# {name}{i}\n{prefix}{i}\n")
                })
                .collect::<String>()
        };
        let base = make("section", 0);
        db.import("bench.md", &base, 0).unwrap();
        measure(&db, "unchanged", n, &base);
        measure(&db, "partial", n, &make("section", 10));
        measure(&db, "edited", n, &make("section", 1));
        measure(&db, "renamed", n, &make("renamed", 0));
    }
    let mut db = Library::open(":memory:").unwrap();
    let duplicates = |prefix: &str| {
        (0..5000)
            .map(|i| format!("# S\n{prefix}{i}\n"))
            .collect::<String>()
    };
    db.import("bench.md", &duplicates("old"), 0).unwrap();
    measure(&db, "duplicate", 5000, &duplicates("changed"));
}
