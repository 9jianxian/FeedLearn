use std::sync::atomic::{AtomicI32, Ordering};
static PERCENT: AtomicI32 = AtomicI32::new(0);
pub fn reset() {
    PERCENT.store(0, Ordering::Relaxed);
}
pub fn percent() -> i32 {
    PERCENT.load(Ordering::Relaxed)
}
use feedlearn_http::release::Channel;
use serde_json::{Value, json};

#[cfg(windows)]
fn windows_channel(root: &std::path::Path) -> Channel {
    // A single overwritten marker avoids stale RC2 flags when users change
    // editions. Data location is independent of the program distribution.
    match std::fs::read_to_string(root.join("nsh/edition")).as_deref() {
        Ok("setup") => Channel::Setup,
        Ok("compact") => Channel::Compact,
        _ => Channel::Portable,
    }
}
fn channel() -> Option<Channel> {
    #[cfg(windows)]
    {
        let exe = std::env::current_exe().ok()?;
        Some(windows_channel(exe.parent()?))
    }
    #[cfg(target_os = "android")]
    {
        (super::android::call(json!({"op":"stableUpdates"}), &[])
            .ok()?
            .first()
            == Some(&1))
        .then_some(Channel::Android)
    }
    #[cfg(not(any(windows, target_os = "android")))]
    {
        None
    }
}
pub fn name() -> &'static str {
    match channel() {
        Some(Channel::Portable) => "portable",
        Some(Channel::Compact) => "compact",
        Some(Channel::Setup) => "setup",
        Some(Channel::Android) => "android",
        None => "disabled",
    }
}
fn ensure_expected(version: &str, digest: &str, expected: &str, hash: &str) -> Result<(), String> {
    if version != expected || digest != hash {
        return Err("发布版本已变化，请重新检查".into());
    }
    Ok(())
}
pub fn run(op: &str, raw: &str) -> Result<Value, String> {
    let [current, expected, digest]: [String; 3] =
        serde_json::from_str(raw).map_err(|_| "无效版本")?;
    let channel = channel().ok_or("此版本不支持覆盖更新")?;
    let Some(next) = feedlearn_http::release::latest(&current, channel)? else {
        return Ok(json!({"update":false}));
    };
    if op == "checkUpdate" {
        return Ok(
            json!({"update":{"notes":next.notes,"version":next.version,"size":next.size,"digest":next.digest}}),
        );
    }
    ensure_expected(&next.version, &next.digest, &expected, &digest)?;
    #[cfg(windows)]
    let destination = if matches!(channel, Channel::Portable | Channel::Compact) {
        let Some(folder) = super::folders::pick_folder()? else {
            return Ok(json!({"cancelled":true}));
        };
        Some(folder)
    } else {
        None
    };
    let bytes = next.download_with(|done| {
        PERCENT.store((done * 100 / next.size).min(100) as i32, Ordering::Relaxed)
    })?;
    #[cfg(windows)]
    if let Some(folder) = destination {
        save_zip(&folder, &channel.filename(&next.version), &bytes)?;
        if let Ok(mut last) = SAVED_FOLDER.lock() {
            *last = Some(folder);
        }
        return Ok(json!({"portableSaved":true}));
    }
    launch(&bytes)?;
    Ok(json!({"installer":true}))
}
#[cfg(windows)]
static SAVED_FOLDER: std::sync::Mutex<Option<std::path::PathBuf>> = std::sync::Mutex::new(None);

#[cfg(windows)]
pub fn reveal() -> Result<(), String> {
    let folder = SAVED_FOLDER
        .lock()
        .ok()
        .and_then(|last| last.clone())
        .ok_or("找不到保存目录")?;
    open_folder(&folder)
}

// A native save location only. No paths are accepted from the view.
#[cfg(windows)]
pub(super) fn open_folder(folder: &std::path::Path) -> Result<(), String> {
    use windows::{
        Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
        core::{HSTRING, w},
    };
    if !folder.is_absolute() || !folder.is_dir() {
        return Err("找不到保存目录".into());
    }
    let path = HSTRING::from(folder.as_os_str());
    let result = unsafe { ShellExecuteW(None, w!("open"), &path, None, None, SW_SHOWNORMAL) };
    if result.0 as isize <= 32 {
        return Err("无法打开保存目录".into());
    }
    Ok(())
}
#[cfg(windows)]
fn save_zip(folder: &std::path::Path, name: &str, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let mut temp = tempfile::NamedTempFile::new_in(folder).map_err(|e| e.to_string())?;
    temp.write_all(bytes)
        .and_then(|_| temp.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    temp.persist_noclobber(folder.join(name))
        .map_err(|_| "保存失败，请检查权限或选择没有同名文件的目录".to_owned())?;
    Ok(())
}
#[cfg(windows)]
fn launch(bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let mut file = tempfile::Builder::new()
        .prefix("FeedLearn-")
        .suffix(".exe")
        .tempfile()
        .map_err(|e| e.to_string())?;
    file.write_all(bytes)
        .and_then(|_| file.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    let path = file.into_temp_path();
    let mut child = std::process::Command::new(&path)
        .spawn()
        .map_err(|_| "未能启动系统安装程序")?;
    // Retain the temporary file only while setup is running.
    std::thread::spawn(move || {
        let _ = child.wait();
        drop(path);
    });
    Ok(())
}
#[cfg(target_os = "android")]
fn launch(bytes: &[u8]) -> Result<(), String> {
    match super::android::call(json!({"op":"install"}), bytes)?.first() {
        Some(1) => Ok(()),
        Some(2) => Err("请在系统中允许此来源安装应用，然后重试".into()),
        _ => Err("安装包签名、应用标识或版本不匹配".into()),
    }
}
#[cfg(not(any(windows, target_os = "android")))]
fn launch(_: &[u8]) -> Result<(), String> {
    Err("不支持此平台".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_changed_release_before_downloading() {
        assert!(ensure_expected("1.0.1", "a", "1.0.0", "a").is_err());
        assert!(ensure_expected("1.0.0", "b", "1.0.0", "a").is_err());
        assert!(ensure_expected("1.0.0", "a", "1.0.0", "a").is_ok());
    }
    #[cfg(windows)]
    #[test]
    fn portable_updates_never_overwrite_existing_files() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir(root.join("nsh")).unwrap();
        assert_eq!(windows_channel(root), Channel::Portable);
        std::fs::write(root.join("nsh/compact"), "").unwrap();
        std::fs::write(root.join("nsh/edition"), "compact").unwrap();
        assert_eq!(windows_channel(root), Channel::Compact);
        save_zip(root, "test.zip", b"first").unwrap();
        assert!(save_zip(root, "test.zip", b"second").is_err());
        assert_eq!(std::fs::read(root.join("test.zip")).unwrap(), b"first");
        assert_eq!(std::fs::read_dir(root).unwrap().count(), 2);
        std::fs::write(root.join("nsh/installed"), "").unwrap();
        std::fs::write(root.join("nsh/edition"), "standard").unwrap();
        assert_eq!(windows_channel(root), Channel::Portable);
        std::fs::write(root.join("nsh/edition"), "setup").unwrap();
        assert_eq!(windows_channel(root), Channel::Setup);
    }
}
