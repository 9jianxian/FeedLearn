//! Per-library activity records. Never follow links or accept a path from the UI.
use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::Path,
};

const BAD: &str = "无法读写本机日志";
type Result<T> = std::result::Result<T, String>;
fn io<T>(result: std::io::Result<T>) -> Result<T> {
    result.map_err(|_| BAD.to_owned())
}

// Gregorian day number. Both platforms supply the local calendar date, not a UTC duration.
fn ordinal(date: &str) -> Option<i32> {
    if date.len() != 10 || !date.is_ascii() {
        return None;
    }
    let y = date[..4].parse::<i32>().ok()?;
    let m = date[5..7].parse::<usize>().ok()?;
    let d = date[8..].parse::<i32>().ok()?;
    if y < 1 || m == 0 || d < 1 || format!("{y:04}-{m:02}-{d:02}") != date {
        return None;
    }
    let leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    let months = [
        31,
        if leap { 29 } else { 28 },
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];
    if d > *months.get(m - 1)? {
        return None;
    }
    let p = y - 1;
    Some(365 * p + p / 4 - p / 100 + p / 400 + months[..m - 1].iter().sum::<i32>() + d)
}
fn name(day: &str) -> String {
    format!("feedlearn-{day}.log")
}

pub fn run(root: &Path, op: &str, today: &str, day: &str, value: &str) -> Result<String> {
    let now = ordinal(today).ok_or(BAD)?;
    if root.as_os_str().is_empty() {
        return Ok(String::new());
    }
    let dir = root.join("logs");
    if !root.is_absolute() || !root.is_dir() || root.is_symlink() || dir.is_symlink() {
        return Err(BAD.into());
    }
    if !io(dir.try_exists())? {
        io(fs::create_dir(&dir))?;
    }
    if op == "list" || op == "clear" {
        let mut dates = Vec::new();
        for entry in io(fs::read_dir(&dir))? {
            let entry = io(entry)?;
            if !io(entry.file_type())?.is_file() {
                continue;
            }
            let filename = entry.file_name();
            let Some(day) = filename
                .to_str()
                .and_then(|s| s.strip_prefix("feedlearn-"))
                .and_then(|s| s.strip_suffix(".log"))
            else {
                continue;
            };
            let Some(n) = ordinal(day) else { continue };
            if op == "clear" || n <= now - 30 {
                io(fs::remove_file(entry.path()))?;
            } else if n <= now {
                dates.push(day.to_owned());
            }
        }
        dates.sort_unstable_by(|a, b| b.cmp(a));
        return Ok(dates.join("\n"));
    }
    if !(0..30).contains(&(now - ordinal(day).ok_or(BAD)?)) {
        return Err(BAD.into());
    }
    let path = dir.join(name(day));
    if path.is_symlink() {
        return Err(BAD.into());
    }
    if io(path.try_exists())? {
        if !path.is_file() {
            return Err(BAD.into());
        }
    } else if op == "read" {
        return Ok(String::new());
    }
    match op {
        "read" => io(fs::read_to_string(path)),
        "append" => {
            if value.is_empty() || value.len() > 65536 || !value.lines().all(valid) {
                return Err(BAD.into());
            }
            let mut file = io(OpenOptions::new().create(true).append(true).open(path))?;
            io(file.write_all(format!("{value}\n").as_bytes()))?;
            Ok(String::new())
        }
        _ => Err(BAD.into()),
    }
}
// UTC timestamp, category, result, count, elapsed milliseconds. No free-text fields.
fn valid(line: &str) -> bool {
    let fields: Vec<_> = line.split(' ').collect();
    fields.len() == 5
        && fields[0].len() == 24
        && fields[0]
            .bytes()
            .zip(b"0000-00-00T00:00:00.000Z")
            .all(|(a, &b)| {
                if b == b'0' {
                    a.is_ascii_digit()
                } else {
                    a == b
                }
            })
        && matches!(
            fields[1],
            "startup"
                | "library"
                | "operation"
                | "import"
                | "folder"
                | "feeds"
                | "images"
                | "snapshot"
                | "complete"
                | "restore"
                | "export"
                | "backup"
                | "recover"
                | "switch"
                | "delta"
                | "sync"
                | "list"
                | "test"
                | "upload"
                | "download"
                | "checkUpdate"
                | "installUpdate"
                | "exportLog"
                | "cleanDelta"
                | "repair"
                | "exportMarks"
                | "recoverTrash"
                | "discardTrash"
                | "clearImages"
                | "cacheLimit"
                | "backupVault"
                | "save"
                | "forget"
                | "load"
                | "pdf"
                | "watch"
        )
        && matches!(
            fields[2],
            "start"
                | "ok"
                | "cancel"
                | "failed"
                | "permission"
                | "storage"
                | "network"
                | "conflict"
                | "validation"
                | "interrupted"
                | "merged"
        )
        && fields[3..].iter().all(|n| n.parse::<u64>().is_ok())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn daily_logs_append_rotate_and_clear_only_owned_files() {
        let root = tempfile::tempdir().unwrap();
        let today = "2024-03-01";
        let row = "2024-03-01T03:04:05.678Z startup ok 0 0";
        let call = |op, day, value| run(root.path(), op, today, day, value);
        for _ in 0..350 {
            call("append", today, row).unwrap();
        }
        assert_eq!(call("read", today, "").unwrap().lines().count(), 350);
        assert_eq!(fs::read_dir(root.path().join("logs")).unwrap().count(), 1);
        let dir = root.path().join("logs");
        for date in ["2024-01-31", "2024-02-01", "2024-02-30"] {
            fs::write(dir.join(name(date)), row).unwrap();
        }
        fs::write(dir.join("other.log"), "unrelated").unwrap();
        assert_eq!(call("list", "", "").unwrap(), "2024-03-01\n2024-02-01");
        assert!(!dir.join(name("2024-01-31")).exists());
        assert!(call("append", "../bad", row).is_err());
        assert!(call("append", today, "https://private.invalid").is_err());
        let private = row.replace("startup", "password");
        assert!(call("append", today, &private).is_err());
        call("clear", "", "").unwrap();
        assert!(dir.join("other.log").exists() && dir.join(name("2024-02-30")).exists());
        assert_eq!(fs::read_dir(dir).unwrap().count(), 2);
        assert_eq!(
            ordinal("2025-01-01").unwrap() - ordinal("2024-12-31").unwrap(),
            1
        );
    }
}
