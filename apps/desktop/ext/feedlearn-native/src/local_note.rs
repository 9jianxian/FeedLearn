//! Launch a document only after an explicit local grant, never from portable metadata alone.
use super::Notebook;
use std::{
    os::windows::fs::MetadataExt,
    path::{Component, Path, PathBuf, Prefix},
    thread::JoinHandle,
};
use windows::{
    Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
    core::{HSTRING, w},
};

pub(super) type Launch = JoinHandle<Result<Option<(String, PathBuf)>, String>>;

fn allowed(name: &str) -> bool {
    !name.is_empty()
        && !name.contains([':', '/', '\\', '\0'])
        && Path::new(name)
            .extension()
            .and_then(|s| s.to_str())
            .is_some_and(|s| matches!(s.to_ascii_lowercase().as_str(), "md" | "markdown" | "txt"))
}

fn check(path: &Path, name: &str) -> bool {
    if !path.is_absolute()
        || !allowed(name)
        || path.file_name().and_then(|s| s.to_str()) != Some(name)
    {
        return false;
    }
    let mut components = path.components();
    if !matches!(components.next(),Some(Component::Prefix(p)) if matches!(p.kind(),Prefix::Disk(_)))
        || components.next() != Some(Component::RootDir)
    {
        return false;
    }
    if !components.all(|p| matches!(p,Component::Normal(n) if n.to_str().is_some_and(|v|!v.contains([':', '\0'])&&!v.ends_with([' ','.'])))){return false}
    for parent in path
        .ancestors()
        .skip(1)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .chain([path])
    {
        let Ok(m) = parent.symlink_metadata() else {
            return false;
        };
        if m.file_attributes() & 0x400 != 0 || (parent == path && !m.is_file()) {
            return false;
        }
    }
    true
}

pub(super) fn start(app: &mut Notebook, name: String, locate: bool) -> Result<bool, String> {
    if app.launching.is_some() {
        return Err("正在打开原笔记".into());
    }
    let db = app.db.as_ref().map_err(Clone::clone)?;
    let entry = db
        .notes()
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|n| n.name == name)
        .ok_or("未找到本地笔记")?;
    let source = entry.relative.as_deref().unwrap_or(&name);
    let leaf = Path::new(source)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|s| allowed(s))
        .ok_or("仅支持 Markdown 或 TXT 原件")?
        .to_owned();
    let key = format!("{}:{}", entry.id, name);
    let remembered = app.policy.originals.get(&key).cloned();
    let linked = entry
        .root
        .as_ref()
        .filter(|root| app.policy.note_roots.contains(*root) || app.policy.watched.contains(*root))
        .filter(|_| {
            Path::new(source)
                .components()
                .all(|p| matches!(p, Component::Normal(_)))
        })
        .map(|root| Path::new(root).join(source));
    app.launching = Some(
        std::thread::Builder::new()
            .spawn(move || {
                let path = if let Some(path) =
                    remembered.or(linked).filter(|p| !locate && check(p, &leaf))
                {
                    path
                } else if let Some(path) = super::folders::pick_document(false, Some(&leaf))? {
                    path
                } else {
                    return Ok(None);
                };
                if !check(&path, &leaf) {
                    return Err(format!(
                        "请选择本机同名原件 {leaf}，不支持快捷方式和网络路径"
                    ));
                }
                let file = HSTRING::from(path.as_os_str());
                // Fixed verb and no arguments. Never use a command interpreter or a file URL.
                let result =
                    unsafe { ShellExecuteW(None, w!("open"), &file, None, None, SW_SHOWNORMAL) };
                if result.0 as isize <= 32 {
                    return Err("无法打开原笔记，请检查文件权限和默认应用".into());
                }
                Ok(Some((key, path)))
            })
            .map_err(|e| e.to_string())?,
    );
    Ok(true)
}
pub(super) fn poll(app: &mut Notebook) -> Result<Option<bool>, String> {
    if app.launching.as_ref().is_some_and(|h| !h.is_finished()) {
        return Ok(None);
    }
    let Some((key, path)) = app
        .launching
        .take()
        .ok_or("未请求原笔记")?
        .join()
        .map_err(|_| "打开原笔记失败")??
    else {
        return Ok(Some(false));
    };
    if app.policy.originals.get(&key) != Some(&path) {
        app.policy.change(|p| {
            p.originals.insert(key, path);
        })?;
    }
    Ok(Some(true))
}
#[test]
fn only_local_matching_regular_notes() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("读 书.md");
    std::fs::write(&path, b"sample").unwrap();
    assert!(check(&path, "读 书.md"));
    assert!(!check(&path, "other.md"));
    for bad in ["run.exe", "run.lnk", "x.md:bad.txt", r"..\x.md", "x.md."] {
        assert!(!allowed(bad));
    }
    assert!(!check(Path::new(r"\\host\share\x.md"), "x.md"));
    assert!(!check(&dir.path().join("../missing.txt"), "missing.txt"));
}
