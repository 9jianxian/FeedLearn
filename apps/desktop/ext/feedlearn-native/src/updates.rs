use std::sync::atomic::{AtomicI32, Ordering};
static PERCENT: AtomicI32 = AtomicI32::new(0);
pub fn reset() {
    PERCENT.store(0, Ordering::Relaxed);
}
pub fn percent() -> i32 {
    PERCENT.load(Ordering::Relaxed)
}
use serde_json::{Value, json};
pub fn run(op: &str, raw: &str) -> Result<Value, String> {
    let [current, expected, digest]: [String; 3] =
        serde_json::from_str(raw).map_err(|_| "无效版本")?;
    let Some(next) = feedlearn_http::release::latest(&current, cfg!(target_os = "android"))? else {
        return Ok(json!({"update":false}));
    };
    if op == "checkUpdate" {
        return Ok(
            json!({"update":{"notes":next.notes,"version":next.version,"size":next.size,"digest":next.digest}}),
        );
    }
    if expected != next.version || digest != next.digest {
        return Err("发布版本已变化，请重新检查".into());
    }
    let bytes = next.download_with(|done| {
        PERCENT.store((done * 100 / next.size).min(100) as i32, Ordering::Relaxed)
    })?;
    launch(&bytes)?;
    Ok(json!({"installer":true}))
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
    std::process::Command::new(&path)
        .spawn()
        .map_err(|_| "未能启动系统安装程序")?;
    path.keep().map_err(|e| e.to_string())?;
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
