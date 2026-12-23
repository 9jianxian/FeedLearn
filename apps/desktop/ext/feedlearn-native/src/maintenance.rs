//! Local recovery points never replace a live database. Validate before publication and rotation.
use super::{dav::Completed, storage::local_entry};
use feedlearn_core::archive;
use serde_json::json;
use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
type Result<T> = std::result::Result<T, String>;
fn directory(root: &Path, folder: &str) -> Result<PathBuf> {
    let path = root.join(folder);
    if !root.is_absolute()
        || !local_entry(root, true)
        || (fs::symlink_metadata(&path).is_ok() && !local_entry(&path, true))
    {
        return Err("无法访问本机备份目录".into());
    }
    Ok(path)
}
fn name(id: u64) -> String {
    format!("feedlearn-{id}.zip")
}
fn prune_trash(root: &Path) -> Result<()> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis() as u64;
    let dir = directory(root, "trash")?;
    for prior in list(root, "trash")? {
        if now.saturating_sub(prior) >= 30 * 86400000 {
            fs::remove_file(dir.join(name(prior))).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}
pub fn trash(root: &Path) -> Result<Vec<u64>> {
    if root.as_os_str().is_empty() {
        return Ok(vec![]);
    }
    prune_trash(root)?;
    list(root, "trash")
}
pub fn discard_trash(root: &Path, selection: &str) -> Result<()> {
    let ids: Vec<u64> = serde_json::from_str(selection).map_err(|_| "无效的回收站选择")?;
    let dir = directory(root, "trash")?;
    let listed: std::collections::HashSet<_> = list(root, "trash")?.into_iter().collect();
    let mut selected = std::collections::HashSet::new();
    if ids.is_empty()
        || ids
            .iter()
            .any(|id| !listed.contains(id) || !selected.insert(*id))
    {
        return Err("回收站已变化，请刷新后重试".into());
    }
    for id in ids {
        fs::remove_file(dir.join(name(id))).map_err(|e| e.to_string())?;
    }
    Ok(())
}
pub fn points(root: &Path) -> Result<Vec<u64>> {
    let mut ids = list(root, "auto-backups")?;
    ids.extend(list(root, "recovery-vault")?);
    ids.sort_unstable_by(|a, b| b.cmp(a));
    Ok(ids)
}
fn size(dir: &Path, depth: u8) -> u64 {
    if depth == 0 || dir.is_symlink() {
        return 0;
    }
    if dir.is_file() {
        return dir.metadata().map(|m| m.len()).unwrap_or(0);
    }
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|f| size(&f.path(), depth - 1))
        .sum()
}
// Manual copies live beside the database and are never part of restore-point rotation.
fn manual_copy(entry: &fs::DirEntry, name: &str) -> bool {
    let Some((stamp, ext)) = name
        .strip_prefix("feedlearn-")
        .and_then(|s| s.split_once('.'))
    else {
        return false;
    };
    if stamp.is_empty() || !stamp.bytes().all(|b| b.is_ascii_digit()) {
        return false;
    }
    match ext {
        "db" => local_entry(&entry.path(), false),
        "complete" => local_entry(&entry.path(), true),
        _ => false,
    }
}
pub fn usage(root: &Path) -> [u64; 6] {
    let mut out = [0; 6];
    if !root.is_absolute() || root.is_symlink() {
        return out;
    }
    for entry in fs::read_dir(root).into_iter().flatten().flatten() {
        let index = match entry.file_name().to_str().unwrap_or_default() {
            "feedlearn.db" | "feedlearn.db-wal" | "feedlearn.db-shm" => 0,
            "assets" | "images" | "media" => 1,
            "auto-backups" | "recovery-vault" => 2,
            name if manual_copy(&entry, name) => 2,
            "trash" => 3,
            "logs" => 4,
            _ => 5,
        };
        out[index] += size(&entry.path(), 8);
    }
    out
}
fn list(root: &Path, folder: &str) -> Result<Vec<u64>> {
    if root.as_os_str().is_empty() {
        return Ok(vec![]);
    }
    let dir = directory(root, folder)?;
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut ids = vec![];
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        let filename = entry.file_name();
        if let Some(id) = filename
            .to_str()
            .and_then(|s| s.strip_prefix("feedlearn-"))
            .and_then(|s| s.strip_suffix(".zip"))
            .and_then(|s| s.parse::<u64>().ok())
            && filename == std::ffi::OsStr::new(&name(id))
            && local_entry(&entry.path(), false)
        {
            ids.push(id);
        }
    }
    ids.sort_unstable_by(|a, b| b.cmp(a));
    Ok(ids)
}
pub fn run(root: &Path, op: &str, value: &str) -> Result<Completed> {
    if matches!(op, "exportLog" | "exportMarks") {
        let notes = op == "exportMarks";
        #[cfg(any(windows, target_os = "android"))]
        let ext = if notes { "md" } else { "log" };
        if value.len() > 16 * 1024 * 1024 || (!notes && !value.is_ascii()) {
            return Err("无效日志".into());
        }
        #[cfg(target_os = "android")]
        let saved = !super::android::call(json!({"op":ext}), value.as_bytes())?.is_empty();
        #[cfg(windows)]
        let saved = if let Some(folder) = super::folders::pick_folder()? {
            use std::io::Write;
            let time = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis();
            let mut file = fs::File::create_new(folder.join(format!("FeedLearn-{time}.{ext}")))
                .map_err(|e| e.to_string())?;
            file.write_all(value.as_bytes())
                .and_then(|_| file.sync_all())
                .map_err(|e| e.to_string())?;
            true
        } else {
            false
        };
        #[cfg(not(any(windows, target_os = "android")))]
        let saved = false;
        return Ok(Completed::Message(json!({"log":saved,"cancelled":!saved})));
    }
    if op == "checkUpdate" || op == "installUpdate" {
        return super::updates::run(op, value).map(Completed::Message);
    }
    if op == "repair" {
        for id in points(root)? {
            if let Ok(Completed::Preview(stage, counts)) = run(root, "recover", &id.to_string())
                && let Ok(mut copy) = feedlearn_core::Library::open_selected(stage.path())
                && copy.rebuild_search().is_ok()
            {
                drop(copy);
                return Ok(Completed::Repaired(stage, counts, id));
            }
        }
        return Err("未找到可校验的恢复点，原库保持不变".into());
    }
    let folder = if op == "backupVault"
        || (op == "recover"
            && list(root, "recovery-vault")?
                .iter()
                .any(|v| v.to_string() == value))
    {
        "recovery-vault"
    } else if matches!(op, "trash" | "recoverTrash") {
        "trash"
    } else {
        "auto-backups"
    };
    let dir = directory(root, folder)?;
    let stage = tempfile::Builder::new()
        .prefix(".recovery-")
        .tempdir_in(root)
        .map_err(|e| e.to_string())?;
    match op {
        "recover" | "recoverTrash" => {
            let id = value.parse::<u64>().map_err(|_| "无效的备份编号")?;
            if !list(root, folder)?.contains(&id) {
                return Err("备份不存在".into());
            }
            let counts =
                archive::unpack(&dir.join(name(id)), stage.path()).map_err(|e| e.to_string())?;
            Ok(Completed::Preview(stage, counts))
        }
        "backup" | "backupVault" | "trash" => {
            let retain = if value.is_empty() {
                3
            } else {
                value
                    .parse::<usize>()
                    .ok()
                    .filter(|n| matches!(n, 3 | 7 | 14 | 30))
                    .ok_or("无效的保留数量")?
            };
            fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let temp = tempfile::tempdir_in(&dir).map_err(|e| e.to_string())?;
            let zip = temp.path().join("point.zip");
            archive::pack(root, &zip).map_err(|e| e.to_string())?;
            archive::unpack(&zip, stage.path()).map_err(|e| e.to_string())?;
            let id = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_err(|e| e.to_string())?
                .as_millis() as u64;
            let dest = dir.join(name(id));
            if dest.try_exists().map_err(|e| e.to_string())? {
                return Err("备份正在写入".into());
            }
            fs::rename(zip, dest).map_err(|e| e.to_string())?;
            if op == "trash" {
                prune_trash(root)?;
            } else {
                for prior in list(root, folder)?.into_iter().skip(retain) {
                    if prior != id {
                        let _ = fs::remove_file(dir.join(name(prior)));
                    }
                }
            }
            Ok(Completed::Message(json!({"point":id})))
        }
        _ => Err("未知任务".into()),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn storage_counts_manual_backups_separately_from_unrelated_files() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let copy = root.join("feedlearn-123.complete/library");
        fs::create_dir_all(&copy).unwrap();
        fs::write(copy.join("feedlearn.db"), b"copy").unwrap();
        fs::write(root.join("feedlearn-456.db"), b"snapshot").unwrap();
        fs::write(root.join("feedlearn.db"), b"live").unwrap();
        fs::write(root.join("feedlearn-test.db"), b"other").unwrap();
        fs::write(root.join("feedlearn-123.db.tmp"), b"temp").unwrap();
        fs::write(root.join("feedlearn-789.complete"), b"file").unwrap();
        assert_eq!(usage(root), [4, 0, 12, 0, 0, 13]);
        assert!(points(root).unwrap().is_empty());
    }
    #[test]
    fn discard_trash_keeps_new_snapshots_backups_and_unrecognized_files() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let dir = root.join("trash");
        fs::create_dir(&dir).unwrap();
        fs::create_dir(root.join("auto-backups")).unwrap();
        let backup = root.join("auto-backups").join(name(1));
        fs::write(&backup, b"backup").unwrap();
        for file in [name(1), name(2), name(3), name(4), "other.zip".into()] {
            fs::write(dir.join(file), b"test").unwrap();
        }
        for invalid in ["[]", "[1,5]", "[1,1]", r#"["../other.zip"]"#] {
            assert!(discard_trash(root, invalid).is_err());
        }
        discard_trash(root, "[1]").unwrap();
        assert_eq!(list(root, "trash").unwrap(), [4, 3, 2]);
        discard_trash(root, "[2,3]").unwrap();
        assert_eq!(list(root, "trash").unwrap(), [4]);
        assert!(backup.exists() && dir.join("other.zip").exists());
    }
    #[test]
    fn rotation_and_damaged_live_database_keep_verified_points() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("library");
        fs::create_dir(&root).unwrap();
        let file = root.join("feedlearn.db");
        let mut db = feedlearn_core::Library::open(&file).unwrap();
        db.import("backup.txt", "synthetic", 0).unwrap();
        for _ in 0..4 {
            run(&root, "backup", "").unwrap();
        }
        run(&root, "trash", "").unwrap();
        let recycle = trash(&root).unwrap();
        assert_eq!(recycle.len(), 1);
        fs::write(root.join("trash/feedlearn-1.zip"), b"expired").unwrap();
        fs::write(root.join("trash/other.zip"), b"untouched").unwrap();
        assert_eq!(trash(&root).unwrap(), recycle);
        assert!(root.join("trash/other.zip").exists());
        assert!(usage(&root)[3] > 0);
        assert!(run(&root, "recoverTrash", &recycle[0].to_string()).is_ok());
        assert!(run(&root, "backup", "0").is_err());
        let ids = points(&root).unwrap();
        assert_eq!(ids.len(), 3);
        run(&root, "backupVault", "7").unwrap();
        let ids = points(&root).unwrap();
        assert_eq!(ids.len(), 4);
        drop(db);
        fs::write(&file, b"damaged").unwrap();
        assert!(run(&root, "backup", "").is_err());
        assert_eq!(points(&root).unwrap(), ids);
        assert!(run(&root, "recover", "../").is_err());
        let Completed::Preview(_, counts) = run(&root, "recover", &ids[0].to_string()).unwrap()
        else {
            panic!()
        };
        assert_eq!(counts, [1, 1]);
        fs::write(root.join("recovery-vault").join(name(ids[0])), b"damaged").unwrap();
        let Completed::Repaired(_, counts, id) = run(&root, "repair", "1").unwrap() else {
            panic!()
        };
        assert_eq!(counts, [1, 1]);
        assert_eq!(id, ids[1]);
        assert_eq!(fs::read(file).unwrap(), b"damaged");
    }
}
