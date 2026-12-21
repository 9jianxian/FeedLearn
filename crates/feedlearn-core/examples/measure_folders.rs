//! Reproducible, isolated scan of 500 synthetic notes in ten subdirectories.
use feedlearn_core::{FileChange, FolderChoice, Library};
use std::{fs, sync::atomic::AtomicBool, time::Instant};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path().join("notes");
    let mut db = Library::open(tmp.path().join("bench.db"))?;
    for i in 0..500 {
        let dir = root.join(format!("主题{:02}", i / 50));
        fs::create_dir_all(&dir)?;
        fs::write(
            dir.join(format!("笔记{:02}.md", i % 50)),
            format!("# 第{i}章\n内容 {i}\n# 练习\n答案 {i}"),
        )?;
    }
    let cancel = AtomicBool::new(false);
    let reader = db.scan_reader()?;
    for stage in ["first", "unchanged", "edit10"] {
        if stage == "edit10" {
            for i in 0..10 {
                fs::write(
                    root.join(format!("主题00/笔记{i:02}.md")),
                    format!("# 第{i}章\n修改内容 {i}\n# 练习\n答案 {i}"),
                )?;
            }
        }
        let now = Instant::now();
        let scan = reader.scan_folder(&root, &cancel)?;
        let scan_ms = now.elapsed().as_secs_f64() * 1000.;
        let choices: Vec<_> = scan
            .items
            .iter()
            .enumerate()
            .filter(|(_, item)| matches!(item.change, FileChange::Added | FileChange::Changed))
            .map(|(index, _)| FolderChoice {
                index,
                link: false,
                retained: vec![],
                decisions: vec![],
            })
            .collect();
        assert_eq!(scan.items.len(), 500);
        assert_eq!(
            choices.len(),
            match stage {
                "first" => 500,
                "edit10" => 10,
                _ => 0,
            }
        );
        let start = Instant::now();
        if !choices.is_empty() {
            db.apply_folder(&scan, &choices)?;
        }
        let commit_ms = start.elapsed().as_secs_f64() * 1000.;
        assert_eq!(db.index()?.cards.len(), 1006);
        println!(
            "{stage} files={} scan={scan_ms:.2}ms commit={commit_ms:.2}ms",
            choices.len()
        );
    }
    Ok(())
}
