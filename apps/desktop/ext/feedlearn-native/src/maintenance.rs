//! Local recovery points never replace a live database. Validate before publication and rotation.
use super::dav::Completed;
use feedlearn_core::archive;
use serde_json::json;
use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
type Result<T> = std::result::Result<T, String>;
fn directory(root: &Path) -> Result<PathBuf> {
    let path = root.join("auto-backups");
    if !root.is_absolute() || !root.is_dir() || root.is_symlink() || path.is_symlink() {
        return Err("无法访问本机备份目录".into());
    }
    Ok(path)
}
fn name(id: u64) -> String {
    format!("feedlearn-{id}.zip")
}
pub fn points(root: &Path) -> Result<Vec<u64>> {
    if root.as_os_str().is_empty() {
        return Ok(vec![]);
    }
    let dir = directory(root)?;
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
            && entry.file_type().is_ok_and(|kind| kind.is_file())
        {
            ids.push(id);
        }
    }
    ids.sort_unstable_by(|a, b| b.cmp(a));
    Ok(ids)
}
pub fn run(root: &Path, op: &str, value: &str) -> Result<Completed> {
    if op == "exportLog" {
        if value.len() > 16 * 1024 * 1024 || !value.is_ascii() {
            return Err("无效日志".into());
        }
        #[cfg(target_os = "android")]
        let saved = !super::android::call(json!({"op":"log"}), value.as_bytes())?.is_empty();
        #[cfg(windows)]
        let saved = if let Some(folder) = super::folders::pick_folder()? {
            use std::io::Write;
            let time = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis();
            let mut file = fs::File::create_new(folder.join(format!("FeedLearn-{time}.log")))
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
    let dir = directory(root)?;
    let stage = tempfile::Builder::new()
        .prefix(".recovery-")
        .tempdir_in(root)
        .map_err(|e| e.to_string())?;
    match op {
        "recover" => {
            let id = value.parse::<u64>().map_err(|_| "无效的备份编号")?;
            if !points(root)?.contains(&id) {
                return Err("备份不存在".into());
            }
            let counts =
                archive::unpack(&dir.join(name(id)), stage.path()).map_err(|e| e.to_string())?;
            Ok(Completed::Preview(stage, counts))
        }
        "backup" => {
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
            for prior in points(root)?.into_iter().skip(3) {
                if prior != id {
                    let _ = fs::remove_file(dir.join(name(prior)));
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
        let ids = points(&root).unwrap();
        assert_eq!(ids.len(), 3);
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
        assert_eq!(fs::read(file).unwrap(), b"damaged");
    }
}
