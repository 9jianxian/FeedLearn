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

type Stamp = (u64, std::time::SystemTime);
pub(super) type Launch = JoinHandle<Result<Option<(String, PathBuf, Option<Stamp>)>, String>>;
type Selection = JoinHandle<Result<Option<(PathBuf, Vec<u8>)>, String>>;
#[derive(Default)]
pub(super) struct Sources {
    job: Option<Selection>,
    selected: Option<PathBuf>,
    pub bytes: Vec<u8>,
    opened: Option<(String, PathBuf, Stamp)>,
}

fn stamp(path: &Path) -> Option<Stamp> {
    let meta = path.metadata().ok()?;
    Some((meta.len(), meta.modified().ok()?))
}
fn read_document(path: PathBuf) -> Result<Option<(PathBuf, Vec<u8>)>, String> {
    use std::io::Read;
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("无法读取文件名")?;
    let pdf = name.to_ascii_lowercase().ends_with(".pdf");
    if !pdf && !allowed(name) {
        return Err("请选择 Markdown、TXT 或 PDF 文件".into());
    }
    let max = if pdf { 128 } else { 5 } * 1024 * 1024;
    let mut data = Vec::new();
    let file = std::fs::File::open(&path).map_err(|_| "无法读取文件，请检查当前用户的读取权限")?;
    if file.metadata().is_ok_and(|m| m.len() > max) {
        return Err("笔记最大 5 MiB，PDF 最大 128 MiB".into());
    }
    file.take(max + 1)
        .read_to_end(&mut data)
        .map_err(|_| "无法读取文件")?;
    if data.len() as u64 > max {
        return Err("文件过大".into());
    }
    Ok(Some((path, data)))
}

fn resolve(app: &Notebook, name: &str) -> Result<(String, String, Option<PathBuf>), String> {
    let entry = app
        .db
        .as_ref()
        .map_err(Clone::clone)?
        .notes()
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|n| n.name == name)
        .ok_or("未找到本地笔记")?;
    let source = entry.relative.as_deref().unwrap_or(name);
    let leaf = Path::new(source)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|s| allowed(s))
        .ok_or("仅支持 Markdown 或 TXT 原件")?
        .to_owned();
    let key = format!("{}:{}", entry.id, name);
    let linked = entry
        .root
        .as_ref()
        .filter(|r| app.policy.note_roots.contains(*r) || app.policy.watched.contains(*r))
        .filter(|_| {
            Path::new(source)
                .components()
                .all(|c| matches!(c, Component::Normal(_)))
        })
        .map(|r| Path::new(r).join(source));
    let path = app.policy.originals.get(&key).cloned().or(linked);
    Ok((key, leaf, path))
}
pub(super) fn source(
    app: &mut Notebook,
    action: &str,
    input: String,
    text: String,
) -> Result<serde_json::Value, String> {
    use serde_json::json;
    match action {
        "folder" => Ok(json!(start(app, input, false, true)?)),
        "known" => Ok(json!(resolve(app, &input)?.2.is_some())),
        "changed" => {
            let Some((key, path, old)) = &app.sources.opened else {
                return Ok(json!(false));
            };
            let (now, leaf, linked) = resolve(app, &input)?;
            Ok(json!(
                &now == key
                    && linked.as_ref() == Some(path)
                    && check(path, &leaf)
                    && stamp(path).is_some_and(|s| s != *old)
            ))
        }
        "pick" | "reload" => {
            if !app.recovery.is_profile() {
                return Ok(json!(false));
            }
            if app.sources.job.is_some() {
                return Err("请先完成文件选择".into());
            }
            let reload = if action == "reload" {
                Some(resolve(app, &input)?)
            } else {
                None
            };
            app.sources.selected = None;
            app.sources.job = Some(
                std::thread::Builder::new()
                    .spawn(move || {
                        if let Some((_, leaf, path)) = reload {
                            return read_document(
                                path.filter(|p| check(p, &leaf))
                                    .ok_or("原件已移动，请重新关联")?,
                            );
                        }
                        match super::folders::pick_document(false, Some(""))? {
                            Some(path) => read_document(path),
                            None => Ok(None),
                        }
                    })
                    .map_err(|e| e.to_string())?,
            );
            Ok(json!(true))
        }
        "poll" => {
            let job = app.sources.job.as_ref().ok_or("没有待导入文件")?;
            if !job.is_finished() {
                return Ok(json!(null));
            }
            let Some((path, bytes)) = app
                .sources
                .job
                .take()
                .unwrap()
                .join()
                .map_err(|_| "读取失败")??
            else {
                return Ok(json!(""));
            };
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .ok_or("文件名无效")?
                .to_owned();
            app.sources.bytes = bytes;
            app.sources.selected = Some(path);
            Ok(json!(name))
        }
        "drop" => {
            // NSH grants the drop to the UI. Bind only when the exact UTF-8 contents agree.
            let path = PathBuf::from(input);
            let leaf = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
            app.sources.selected = None;
            if check(&path, leaf)
                && let Some((path, bytes)) = read_document(path)?
                && std::str::from_utf8(&bytes)
                    .is_ok_and(|s| s.trim_start_matches('\u{feff}') == text)
            {
                app.sources.selected = Some(path);
            }
            Ok(json!(app.sources.selected.is_some()))
        }
        "bind" => {
            let Some(path) = app.sources.selected.take() else {
                return Ok(json!(false));
            };
            let (key, leaf, _) = resolve(app, &input)?;
            if !check(&path, &leaf) {
                return Ok(json!(false));
            }
            app.policy.change(|p| {
                p.originals.insert(key, path);
            })?;
            app.sources.opened = None;
            Ok(json!(true))
        }
        _ => Err("无法识别原件操作".into()),
    }
}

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

pub(super) fn start(
    app: &mut Notebook,
    name: String,
    locate: bool,
    folder: bool,
) -> Result<bool, String> {
    if app.launching.is_some() {
        return Err("正在打开原笔记".into());
    }
    let (key, leaf, remembered) = resolve(app, &name)?;
    app.launching = Some(
        std::thread::Builder::new()
            .spawn(move || {
                let path = if let Some(path) = remembered.filter(|p| !locate && check(p, &leaf)) {
                    path
                } else if !locate {
                    return Err("本机未关联原件或文件已移动，请使用「重新关联原件」".into());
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
                let before = stamp(&path);
                let target = if folder {
                    path.parent().ok_or("无法打开目录")?
                } else {
                    &path
                };
                let file = HSTRING::from(target.as_os_str());
                // Fixed verb and no arguments. Never use a command interpreter or a file URL.
                let result =
                    unsafe { ShellExecuteW(None, w!("open"), &file, None, None, SW_SHOWNORMAL) };
                if result.0 as isize <= 32 {
                    return Err("无法打开原笔记，请检查文件权限和默认应用".into());
                }
                Ok(Some((key, path, before)))
            })
            .map_err(|e| e.to_string())?,
    );
    Ok(true)
}
pub(super) fn poll(app: &mut Notebook) -> Result<Option<bool>, String> {
    if app.launching.as_ref().is_some_and(|h| !h.is_finished()) {
        return Ok(None);
    }
    let Some((key, path, before)) = app
        .launching
        .take()
        .ok_or("未请求原笔记")?
        .join()
        .map_err(|_| "打开原笔记失败")??
    else {
        return Ok(Some(false));
    };
    app.sources.opened = before.map(|s| (key.clone(), path.clone(), s));
    if app.policy.originals.get(&key) != Some(&path) {
        app.policy.change(|p| {
            p.originals.insert(key, path);
        })?;
    }
    Ok(Some(true))
}
#[test]
fn old_import_never_invokes_a_dialog_and_grants_survive_restart() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().to_string_lossy().into_owned();
    let path = temp.path().join("sample.md");
    let text = "# Test\nHello";
    std::fs::write(&path, text).unwrap();
    let mut app = Notebook::new(root.clone());
    app.db
        .as_mut()
        .unwrap()
        .import("sample.md", text, 0)
        .unwrap();
    assert!(resolve(&app, "sample.md").unwrap().2.is_none());
    start(&mut app, "sample.md".into(), false, false).unwrap();
    assert!(app.launching.take().unwrap().join().unwrap().is_err());
    assert_eq!(
        source(
            &mut app,
            "drop",
            path.to_string_lossy().into_owned(),
            "other".into()
        )
        .unwrap(),
        false
    );
    assert_eq!(
        source(
            &mut app,
            "drop",
            path.to_string_lossy().into_owned(),
            text.into()
        )
        .unwrap(),
        true
    );
    assert_eq!(
        source(&mut app, "bind", "sample.md".into(), String::new()).unwrap(),
        true
    );
    drop(app);
    let mut app = Notebook::new(root);
    let (key, _, known) = resolve(&app, "sample.md").unwrap();
    assert_eq!(known.as_ref(), Some(&path));
    app.sources.opened = Some((key, path.clone(), stamp(&path).unwrap()));
    std::fs::write(&path, "changed").unwrap();
    assert_eq!(
        source(&mut app, "changed", "sample.md".into(), String::new()).unwrap(),
        true
    );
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
