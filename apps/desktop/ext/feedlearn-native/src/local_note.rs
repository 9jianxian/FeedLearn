//! Launch a document only after an explicit local grant, never from portable metadata alone.
use super::{Notebook, source_index};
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

struct Location {
    key: String,
    leaf: String,
    path: Option<PathBuf>,
    confirm: bool,
}

fn identity(app: &Notebook, name: &str) -> Result<Location, String> {
    locate_record(app, name, false)
}
fn resolve(app: &Notebook, name: &str) -> Result<Location, String> {
    locate_record(app, name, true)
}
fn locate_record(app: &Notebook, name: &str, lookup: bool) -> Result<Location, String> {
    let entry = app
        .db
        .as_ref()
        .map_err(Clone::clone)?
        .note_origin(name)
        .map_err(|e| e.to_string())?
        .ok_or("未找到本地笔记")?;
    let source = entry.relative.as_deref().unwrap_or(name);
    let leaf = Path::new(source)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|s| allowed(s))
        .ok_or("仅支持 Markdown 或 TXT 原件")?
        .to_owned();
    let key = format!("{}:{}", entry.id, name);
    if !lookup {
        return Ok(Location {
            key,
            leaf,
            path: None,
            confirm: false,
        });
    }
    let approved = entry
        .root
        .as_ref()
        .is_some_and(|r| app.policy.note_roots.contains(r) || app.policy.watched.contains(r));
    let linked = entry
        .root
        .as_ref()
        .filter(|_| {
            Path::new(source)
                .components()
                .all(|c| matches!(c, Component::Normal(_)))
        })
        .map(|r| Path::new(r).join(source));
    let mut denied = None;
    // A missing old association must not shadow a working folder source.
    let mut candidate = |path: Option<PathBuf>, confirm: bool| {
        let path = path?;
        match validate(&path, &leaf) {
            Ok(true) => Some((path, confirm)),
            Ok(false) => None,
            Err(e) => {
                denied = Some(e);
                None
            }
        }
    };
    let found = candidate(source_index::lookup(&app.directory, &key), false)
        .or_else(|| candidate(app.policy.originals.get(&key).cloned(), false))
        .or_else(|| candidate(linked, !approved))
        .or_else(|| {
            candidate(
                app.policy.legacy_original(&key),
                !super::device::low_integrity(),
            )
        });
    if found.is_none()
        && let Some(e) = denied
    {
        return Err(e);
    }
    let (path, confirm) = found.map_or((None, false), |(path, ask)| (Some(path), ask));
    Ok(Location {
        key,
        leaf,
        path,
        confirm,
    })
}

// A path from a portable database or a less trusted old store is only a hint.
// Ask about that exact path, never grant folder access or open a file picker.
fn confirm_hint(path: &Path) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::{
        IDYES, MB_DEFBUTTON2, MB_ICONQUESTION, MB_YESNO, MessageBoxW,
    };
    let message = HSTRING::from(format!(
        "是否在本机使用这份原始笔记？\n\n{}\n\n确认后会记住此文件的位置。",
        path.display()
    ));
    unsafe {
        MessageBoxW(
            None,
            &message,
            w!("FeedLearn · 确认原件"),
            MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2,
        ) == IDYES
    }
}

fn remember(app: &mut Notebook, key: String, path: PathBuf) -> Result<(), String> {
    if source_index::lookup(&app.directory, &key).as_ref() == Some(&path) {
        return Ok(());
    }
    if let Err(error) = source_index::save(&app.directory, &key, &path) {
        // Legacy storage is useful when a library volume blocks a new file.
        app.policy
            .change(|p| {
                p.originals.insert(key, path);
            })
            .map_err(|_| error)?;
    } else if app.policy.originals.contains_key(&key) {
        let _ = app.policy.change(|p| {
            p.originals.remove(&key);
        });
    }
    Ok(())
}

pub(super) fn forget(app: &mut Notebook, notes: &[feedlearn_core::NoteInfo]) {
    let keys: Vec<_> = notes
        .iter()
        .map(|n| format!("{}:{}", n.id, n.name))
        .collect();
    let _ = source_index::forget(&app.directory, &keys);
    if keys.iter().any(|k| app.policy.originals.contains_key(k)) {
        let _ = app.policy.change(|p| {
            for k in &keys {
                p.originals.remove(k);
            }
        });
    }
    app.sources.opened = None;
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
        "known" => Ok(json!(resolve(app, &input)?.path.is_some())),
        "changed" => {
            let Some((key, path, old)) = &app.sources.opened else {
                return Ok(json!(false));
            };
            let Location {
                key: now,
                leaf,
                path: linked,
                ..
            } = resolve(app, &input)?;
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
                        if let Some(Location {
                            leaf,
                            path,
                            confirm,
                            ..
                        }) = reload
                        {
                            if confirm && !path.as_deref().is_some_and(confirm_hint) {
                                return Ok(None);
                            }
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
            let Location { key, leaf, .. } = identity(app, &input)?;
            if !check(&path, &leaf) {
                return Ok(json!(false));
            }
            remember(app, key, path)?;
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
    validate(path, name).unwrap_or(false)
}
fn validate(path: &Path, name: &str) -> Result<bool, String> {
    if !path.is_absolute()
        || !allowed(name)
        || path.file_name().and_then(|s| s.to_str()) != Some(name)
    {
        return Ok(false);
    }
    let mut components = path.components();
    if !matches!(components.next(),Some(Component::Prefix(p)) if matches!(p.kind(),Prefix::Disk(_)))
        || components.next() != Some(Component::RootDir)
    {
        return Ok(false);
    }
    if !components.all(|p| matches!(p,Component::Normal(n) if n.to_str().is_some_and(|v|!v.contains([':', '\0'])&&!v.ends_with([' ','.'])))){return Ok(false)}
    for parent in path
        .ancestors()
        .skip(1)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .chain([path])
    {
        let m = match parent.symlink_metadata() {
            Ok(m) => m,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
            Err(_) => {
                return Err("无法访问原件，请检查文件读取权限或磁盘连接。已保留原路径。".into());
            }
        };
        if m.file_attributes() & 0x400 != 0 || (parent == path && !m.is_file()) {
            return Ok(false);
        }
    }
    Ok(true)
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
    let Location {
        key,
        leaf,
        path: remembered,
        confirm,
    } = if locate {
        identity(app, &name)?
    } else {
        resolve(app, &name)?
    };
    app.launching = Some(
        std::thread::Builder::new()
            .spawn(move || {
                let path = if let Some(path) = remembered.filter(|p| !locate && check(p, &leaf)) {
                    if confirm && !confirm_hint(&path) {
                        return Ok(None);
                    }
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
    remember(app, key, path)?;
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
    assert!(resolve(&app, "sample.md").unwrap().path.is_none());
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
    let Location {
        key, path: known, ..
    } = resolve(&app, "sample.md").unwrap();
    assert_eq!(known.as_ref(), Some(&path));
    app.sources.opened = Some((key, path.clone(), stamp(&path).unwrap()));
    std::fs::write(&path, "changed").unwrap();
    assert_eq!(
        source(&mut app, "changed", "sample.md".into(), String::new()).unwrap(),
        true
    );
}

#[test]
fn original_is_independent_of_the_active_permission_store() {
    let temp = tempfile::tempdir().unwrap();
    let mut app = Notebook::new(temp.path().to_string_lossy().into_owned());
    let path = temp.path().join("sample.md");
    let text = "# One\nline";
    std::fs::write(&path, text).unwrap();
    app.db
        .as_mut()
        .unwrap()
        .import("sample.md", text, 0)
        .unwrap();
    for profile in ["ordinary", "elevated", "ordinary"] {
        app.sources.selected = Some(path.clone());
        assert_eq!(
            source(&mut app, "bind", "sample.md".into(), String::new()).unwrap(),
            true
        );
        app.policy = super::policy::Policy::load(&temp.path().join(profile), &app.directory);
        assert!(app.policy.originals.is_empty());
        assert_eq!(
            resolve(&app, "sample.md").unwrap().path.as_ref(),
            Some(&path)
        );
    }
    std::fs::remove_file(&path).unwrap();
    assert_eq!(
        source(&mut app, "known", "sample.md".into(), String::new()).unwrap(),
        false
    );
}

#[test]
fn folder_address_survives_a_stale_link_without_granting_watch_permission() {
    let dir = tempfile::tempdir().unwrap();
    let mut app = Notebook::new(dir.path().join("library").to_string_lossy().into_owned());
    let root = dir.path().join("source");
    std::fs::create_dir_all(root.join("group")).unwrap();
    let path = root.join("group").join("book.md");
    std::fs::write(&path, "# First\nBody").unwrap();
    let db = app.db.as_mut().unwrap();
    let scan = db
        .scan_folder(&root, &std::sync::atomic::AtomicBool::new(false))
        .unwrap();
    db.apply_folder(
        &scan,
        &[feedlearn_core::FolderChoice {
            index: 0,
            link: false,
            retained: vec![],
            decisions: vec![],
        }],
    )
    .unwrap();
    let name = db.notes().unwrap().pop().unwrap().name;
    let loc = resolve(&app, &name).unwrap();
    assert!(loc.confirm);
    assert_eq!(loc.path.as_ref(), Some(&path));
    source_index::save(
        &app.directory,
        &loc.key,
        &dir.path().join("missing").join("book.md"),
    )
    .unwrap();
    assert_eq!(resolve(&app, &name).unwrap().path.as_ref(), Some(&path));
    remember(&mut app, loc.key, path).unwrap();
    assert!(!resolve(&app, &name).unwrap().confirm);
    assert!(app.policy.watched.is_empty());
}

#[test]
fn previous_single_file_setting_migrates_without_copying_network_policy() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("local.md");
    std::fs::write(&path, "# Test\nBody").unwrap();
    let mut app = Notebook::new(dir.path().to_string_lossy().into_owned());
    app.db
        .as_mut()
        .unwrap()
        .import("local.md", "# Test\nBody", 0)
        .unwrap();
    let key = identity(&app, "local.md").unwrap().key;
    app.policy
        .change(|p| {
            p.originals.insert(key.clone(), path.clone());
        })
        .unwrap();
    let found = resolve(&app, "local.md").unwrap();
    assert_eq!(found.path.as_ref(), Some(&path));
    remember(&mut app, key.clone(), path.clone()).unwrap();
    assert!(app.policy.originals.is_empty());
    assert_eq!(source_index::lookup(&app.directory, &key), Some(path));
    let notes = app.db.as_ref().unwrap().notes().unwrap();
    forget(&mut app, &notes);
    assert_eq!(source_index::lookup(&app.directory, &key), None);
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
