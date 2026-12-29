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
    pub verified_pdf: Option<PathBuf>,
    pub bytes: Vec<u8>,
    opened: Option<(String, PathBuf, Stamp)>,
}

impl Sources {
    pub(super) fn selected_modified(&self, name: &str) -> Option<i64> {
        let path = self.selected.as_ref()?;
        if path.file_name()?.to_str()? != name {
            return None;
        }
        Some(
            stamp(path)?
                .1
                .duration_since(std::time::UNIX_EPOCH)
                .ok()?
                .as_secs() as i64,
        )
    }
}

fn stamp(path: &Path) -> Option<Stamp> {
    let meta = path.metadata().ok()?;
    Some((meta.len(), meta.modified().ok()?))
}
pub(super) fn text_path(app: &Notebook, name: &str) -> Option<PathBuf> {
    locate_record(app, name, Lookup::Approved).ok()?.path
}
pub(super) fn approved_text(path: PathBuf) -> Option<Vec<u8>> {
    Some(read_document(path).ok()??.1)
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

pub(super) fn modified(app: &Notebook, name: &str) -> Option<u64> {
    let path = locate_record(app, name, Lookup::Approved).ok()?.path?;
    stamp(&path)?
        .1
        .duration_since(std::time::UNIX_EPOCH)
        .ok()
        .map(|t| t.as_secs())
}

enum Lookup {
    Identity,
    Approved,
    WithHints,
}

fn identity(app: &Notebook, name: &str) -> Result<Location, String> {
    locate_record(app, name, Lookup::Identity)
}
fn resolve(app: &Notebook, name: &str) -> Result<Location, String> {
    locate_record(app, name, Lookup::WithHints)
}
fn locate_record(app: &Notebook, name: &str, lookup: Lookup) -> Result<Location, String> {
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
    if matches!(lookup, Lookup::Identity) {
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
        if confirm && matches!(lookup, Lookup::Approved) {
            return None;
        }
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
            if matches!(lookup, Lookup::Approved) {
                return None;
            }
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
// PDF grants are only for the in-app renderer. Never pass a PDF to the text editor.
fn pdf_key(app: &Notebook, name: &str) -> Result<String, String> {
    if name.contains([':', '\\', '\0'])
        || name.split('/').any(|s| matches!(s, "" | "." | ".."))
        || !name.to_ascii_lowercase().ends_with(".pdf")
    {
        return Err("无效的 PDF 文件名".into());
    }
    let entry = app
        .db
        .as_ref()
        .map_err(Clone::clone)?
        .note_origin(name)
        .map_err(|e| e.to_string())?
        .filter(|n| n.root.is_some() || !name.contains('/'))
        .ok_or("未找到本地笔记")?;
    Ok(format!("{}:{}", entry.id, name))
}

fn pdf_path(app: &Notebook, name: &str, legacy: String) -> Result<serde_json::Value, String> {
    use serde_json::json;
    if !app.directory.is_absolute() {
        return Ok(json!(false));
    }
    let key = pdf_key(app, name)?;
    let path = source_index::lookup(&app.directory, &key)
        .or_else(|| app.policy.originals.get(&key).cloned())
        .or_else(|| (!legacy.is_empty()).then(|| PathBuf::from(legacy)));
    let Some(path) = path else {
        return Ok(json!(null));
    };
    if !super::page::local_present(&path)? {
        return Ok(json!(null));
    }
    Ok(json!(path))
}

pub(super) fn source(
    app: &mut Notebook,
    action: &str,
    input: String,
    text: String,
) -> Result<serde_json::Value, String> {
    use serde_json::json;
    match action {
        // The caller supplies an indexed document name only, never the link.
        // Do not validate, open or search the disk for a link destination.
        "linkPath" => {
            let Some(origin) = app
                .db
                .as_ref()
                .map_err(Clone::clone)?
                .note_origin(&input)
                .map_err(|e| e.to_string())?
            else {
                return Ok(serde_json::Value::Null);
            };
            if let (Some(root), Some(rel)) = (origin.root, origin.relative) {
                return Ok(json!(format!(
                    "{}/{}",
                    root.trim_end_matches(['/', '\\']),
                    rel
                )));
            }
            let key = format!("{}:{}", origin.id, input);
            let path = source_index::lookup(&app.directory, &key)
                .or_else(|| app.policy.originals.get(&key).cloned());
            Ok(json!(path))
        }
        "folder" => Ok(json!(start(app, input, false, true)?)),
        "pdfPath" => pdf_path(app, &input, text),
        "pdfRemember" => {
            let key = pdf_key(app, &input)?;
            let Some(path) = app.sources.verified_pdf.take() else {
                return Ok(json!(false));
            };
            if path != Path::new(&text) {
                return Ok(json!(false));
            }
            super::page::check_local(&path)?;
            remember(app, key, path)?;
            Ok(json!(true))
        }
        "pdfUnlink" => {
            let key = pdf_key(app, &input)?;
            source_index::forget(&app.directory, std::slice::from_ref(&key))?;
            if app.policy.originals.contains_key(&key) {
                app.policy.change(|p| {
                    p.originals.remove(&key);
                })?;
            }
            app.sources.verified_pdf = None;
            Ok(json!(true))
        }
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
        "bind" if input.to_ascii_lowercase().ends_with(".pdf") => {
            let selected = app.sources.selected.take();
            let path = if text.is_empty() {
                let Some(path) = selected else {
                    return Ok(json!(false));
                };
                path
            } else {
                // The UI supplies a path only for a drop. Verify the exact imported bytes.
                let path = PathBuf::from(text);
                let bytes = super::page::read_local(&path)?;
                if app.pdf.fingerprint != feedlearn_core::media::digest(&bytes) {
                    return Ok(json!(false));
                }
                path
            };
            if path.file_name().and_then(|v| v.to_str()) != Some(&input)
                || app.pdf.fingerprint.is_empty()
            {
                return Ok(json!(false));
            }
            super::page::check_local(&path)?;
            let key = pdf_key(app, &input)?;
            remember(app, key, path)?;
            Ok(json!(true))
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
pub(super) fn validate(path: &Path, name: &str) -> Result<bool, String> {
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
            Err(e) => {
                return match super::page::source_error(&e, parent.parent().is_none()) {
                    None => Ok(false),
                    Some(message) => Err(message.into()),
                };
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
#[cfg(test)]
mod original_files {
    use super::*;
    use serde_json::Value;

    fn view(app: &mut Notebook, id: i64, name: &str) -> Value {
        let mut result: Value = serde_json::from_str(&app.note_source(
            "originalView".into(),
            id.to_string(),
            name.into(),
        ))
        .unwrap();
        while result["value"].is_null() && result["error"].is_null() {
            std::thread::sleep(std::time::Duration::from_millis(5));
            result = serde_json::from_str(&app.note_source(
                "pollOriginal".into(),
                id.to_string(),
                String::new(),
            ))
            .unwrap();
        }
        assert!(result["error"].is_null(), "{:?}", result["error"]);
        result["value"].clone()
    }

    // Exercise the same operations on desktop-only workstations, without an SDK dependency.
    #[test]
    fn mixed_real_documents_reopen_and_relink() {
        use std::{fs, sync::atomic::AtomicBool};
        let temp = tempfile::tempdir().unwrap();
        let sdk = std::env::var_os("FEEDLEARN_DOC_TESTS").map(PathBuf::from);
        let base = sdk.clone().unwrap_or_else(|| {
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../.tools/android")
        });
        let ndk = fs::read_dir(base.join("ndk"))
            .into_iter()
            .flatten()
            .flatten()
            .map(|f| f.path())
            .find(|p| p.join("simpleperf/doc/introduction.pdf").exists());
        let doc = if let Some(ndk) = ndk.as_ref() {
            ndk.join("simpleperf/doc")
        } else {
            assert!(
                sdk.is_none(),
                "FEEDLEARN_DOC_TESTS must point to an SDK with simpleperf documentation"
            );
            let dir = temp.path().join("fixtures");
            fs::create_dir(&dir).unwrap();
            fs::write(
                dir.join("inferno.md"),
                include_str!("../../../../../docs/使用指南.md"),
            )
            .unwrap();
            fs::write(dir.join("introduction.pdf"), test_pdf(true)).unwrap();
            for (i, file) in [
                "inferno_small.png",
                "main_thread_flamegraph.png",
                "bottleneck.png",
            ]
            .iter()
            .enumerate()
            {
                image::RgbImage::new(20 + i as u32, 20)
                    .save(dir.join(file))
                    .unwrap();
            }
            dir
        };
        let root = temp.path().join("real");
        fs::create_dir(&root).unwrap();
        for name in [
            "inferno.md",
            "introduction.pdf",
            "inferno_small.png",
            "bottleneck.png",
            "main_thread_flamegraph.png",
        ] {
            fs::copy(doc.join(name), root.join(name)).unwrap();
        }
        if let Some(ndk) = ndk {
            fs::copy(
                ndk.join("sources/third_party/googletest/CMakeLists.txt"),
                root.join("CMakeLists.txt"),
            )
            .unwrap();
        } else {
            fs::write(
                root.join("CMakeLists.txt"),
                include_str!("../../../../../README.md"),
            )
            .unwrap();
        }
        let dir = temp.path().to_string_lossy().into_owned();
        let mut app = Notebook::new(dir.clone());
        let db = app.db.as_mut().unwrap();
        let scan = db
            .scan_documents(
                &root,
                &AtomicBool::new(false),
                Some(crate::folders::pdf_adapter()),
                |_, _| {},
            )
            .unwrap();
        let mut choices = vec![];
        for (index, row) in scan.items.iter().enumerate() {
            eprintln!(
                "{} {:?} pages={} empty={:?} failed={:?} {}",
                row.relative, row.change, row.pages, row.empty, row.failed, row.reason
            );
            if row.change == feedlearn_core::FileChange::Added {
                choices.push(feedlearn_core::FolderChoice {
                    index,
                    link: false,
                    retained: vec![],
                    decisions: vec![],
                });
            }
        }
        assert_eq!(choices.len(), 3);
        db.apply_folder(&scan, &choices).unwrap();
        let shelf = db.shelf().unwrap();
        let card = |suffix: &str| {
            shelf
                .cards
                .iter()
                .find(|c| c.name.ends_with(suffix))
                .unwrap()
        };
        app.policy.note_roots.insert(scan.root.clone());
        for file in ["inferno.md", "CMakeLists.txt"] {
            let c = card(file);
            let before = fs::read_to_string(root.join(file)).unwrap();
            let after = format!("  \n\t{before}\n\t  end \n\n");
            fs::write(root.join(file), &after).unwrap();
            let data = view(&mut app, c.id, &c.name);
            assert_eq!(data["offline"], false);
            assert_eq!(data["changed"], true);
            assert!(data["text"] == after.replace("\r\n", "\n"));
            assert!(
                app.db
                    .as_ref()
                    .unwrap()
                    .original_text(c.id)
                    .unwrap()
                    .unwrap()
                    == before
            );
        }
        let c = card("inferno.md");
        for file in [
            "./inferno_small.png",
            "./main_thread_flamegraph.png",
            "./bottleneck.png",
        ] {
            let result = app.note_source(
                "sourcePicture".into(),
                c.id.to_string(),
                serde_json::json!([file, false, false]).to_string(),
            );
            assert!(
                serde_json::from_str::<Value>(&result).unwrap()["error"].is_null(),
                "{result}"
            );
            while app.book_pictures.poll().unwrap().is_null() {
                std::thread::sleep(std::time::Duration::from_millis(5));
            }
            assert!(app.take_book_media() == fs::read(root.join(file)).unwrap());
        }
        let c = card("introduction.pdf");
        let path = root.join("introduction.pdf");
        let render = |app: &mut Notebook, path: &Path| {
            let msg = app.linked_page(c.id as i32, path.display().to_string(), 0, String::new());
            assert!(
                serde_json::from_str::<Value>(&msg).unwrap()["error"].is_null(),
                "{msg}"
            );
            while !app.page.as_ref().unwrap().is_finished() {
                std::thread::sleep(std::time::Duration::from_millis(8));
            }
            let result = serde_json::from_str::<Value>(&app.poll_page()).unwrap();
            assert!(result["error"].is_null(), "{result}");
            assert!(app.take_page().starts_with(b"\x89PNG"));
            result["value"].clone()
        };
        let original = render(&mut app, &path);
        assert!(original["pages"].as_u64().unwrap() > 1);
        assert_eq!(original["changed"], false);
        let mut data = fs::read(&path).unwrap();
        data.extend_from_slice(b"\n% revision\n");
        fs::write(&path, &data).unwrap();
        assert_eq!(render(&mut app, &path)["changed"], true);
        let other = temp.path().join("relocated.pdf");
        fs::write(&other, &data).unwrap();
        app.linked_page(c.id as i32, other.display().to_string(), 0, String::new());
        assert!(app.page.take().unwrap().join().unwrap().is_err());
        fs::copy(doc.join("introduction.pdf"), &other).unwrap();
        fs::rename(&path, root.join("moved.pdf")).unwrap();
        render(&mut app, &other);
        let addr = other.display().to_string();
        let msg = app.note_source("pdfRemember".into(), c.name.clone(), addr.clone());
        assert_eq!(serde_json::from_str::<Value>(&msg).unwrap()["value"], true);
        drop(app);
        let mut app = Notebook::new(dir);
        let msg = app.note_source("pdfPath".into(), c.name.clone(), String::new());
        assert_eq!(serde_json::from_str::<Value>(&msg).unwrap()["value"], addr);
        let report = render(&mut app, &other);
        let last = report["pages"].as_i64().unwrap() as i32;
        app.book_page(last);
        let (png, _, _) = app.page.take().unwrap().join().unwrap().unwrap();
        assert!(png.starts_with(b"\x89PNG"));
    }

    #[test]
    fn updated_file_wins_after_restart_and_never_edits_learning_data() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().to_string_lossy().into_owned();
        let name = "manual.md";
        let path = temp.path().join(name);
        let before = include_str!("../../../../../docs/使用指南.md");
        let mut app = Notebook::new(root.clone());
        std::fs::write(&path, before).unwrap();
        let id = app.db.as_mut().unwrap().import(name, before, 0).unwrap();
        let saved = app.db.as_ref().unwrap().detail(id).unwrap();
        assert_eq!(
            source(
                &mut app,
                "drop",
                path.to_string_lossy().into_owned(),
                before.into()
            )
            .unwrap(),
            true
        );
        assert_eq!(
            source(&mut app, "bind", name.into(), String::new()).unwrap(),
            true
        );
        drop(app);
        let mut app = Notebook::new(root);
        let current = format!(
            "---\nauthor: Test\n---\n环境：测试\n{before}\n\n## 新增\n结尾[^1]\n\n[^1]: 追加脚注\n"
        );
        std::fs::write(&path, &current).unwrap();
        let fresh = view(&mut app, id, name);
        assert_eq!(fresh["text"].as_str().unwrap().len(), current.len());
        assert!(fresh["text"] == current);
        assert_eq!(fresh["changed"], true);
        assert_eq!(fresh["offline"], false);
        assert_eq!(app.db.as_ref().unwrap().detail(id).unwrap(), saved);
        std::fs::rename(&path, temp.path().join("away.md")).unwrap();
        let copy = view(&mut app, id, name);
        assert_eq!(copy["offline"], true);
        assert!(copy["text"] == before);
    }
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
    assert_eq!(
        source(&mut app, "linkPath", "sample.md".into(), String::new()).unwrap(),
        serde_json::json!(path)
    );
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
    let address = source(&mut app, "linkPath", name.clone(), String::new()).unwrap();
    assert_eq!(Path::new(address.as_str().unwrap()), path.as_path());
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

// The portable library is reopened with no JS File, picker or PDF bytes in memory.
#[cfg(test)]
fn sample_pdf() -> Vec<u8> {
    test_pdf(false)
}
#[cfg(test)]
fn test_pdf(two: bool) -> Vec<u8> {
    let body = "BT /F 12 Tf 50 730 Td (Portable document) Tj ET";
    let mut objects = vec![
        "<< /Type /Catalog /Pages 2 0 R >>".into(),
        "<< /Type /Pages /Count 1 /Kids [3 0 R] >>".into(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents 4 0 R >>".into(),
        format!("<< /Length {} >>\nstream\n{body}\nendstream", body.len()),
    ];
    if two {
        objects[1] = "<< /Type /Pages /Count 2 /Kids [3 0 R 5 0 R] >>".into();
        objects.push(objects[2].clone());
    }
    let size = objects.len() + 1;
    let mut pdf = String::from("%PDF-1.4\n");
    let mut xref = format!("xref\n0 {size}\n0000000000 65535 f \n");
    for (index, object) in objects.iter().enumerate() {
        xref.push_str(&format!("{:010} 00000 n \n", pdf.len()));
        pdf.push_str(&format!("{} 0 obj\n{object}\nendobj\n", index + 1));
    }
    format!(
        "{pdf}{xref}trailer\n<< /Size {size} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n",
        pdf.len()
    )
    .into_bytes()
}

#[test]
fn folder_copy_validates_whole_text_only_pdf_before_publishing() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("folder");
    std::fs::create_dir(&root).unwrap();
    let path = root.join("doc.pdf");
    std::fs::write(&path, sample_pdf()).unwrap();
    let mut app = Notebook::new(dir.path().join("library").to_string_lossy().into_owned());
    let db = app.db.as_mut().unwrap();
    let scan = db
        .scan_documents(
            &root,
            &std::sync::atomic::AtomicBool::new(false),
            Some(crate::folders::pdf_adapter()),
            |_, _| {},
        )
        .unwrap();
    let id = db
        .apply_folder(
            &scan,
            &[feedlearn_core::FolderChoice {
                index: 0,
                link: false,
                decisions: vec![],
                retained: vec![],
            }],
        )
        .unwrap();
    app.policy.note_roots.insert(scan.root.clone());
    let entry = db.notes().unwrap().pop().unwrap();
    let request =
        serde_json::json!([entry.id, entry.revision, entry.root, entry.relative]).to_string();
    let run = |app: &mut Notebook| -> Result<(), String> {
        assert!(crate::media::start_copy(
            app,
            entry.name.clone(),
            request.clone()
        )?);
        for _ in 0..500 {
            if !crate::media::poll_copy(app)?.is_null() {
                return Ok(());
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        panic!("PDF copy timed out");
    };
    std::fs::write(&path, test_pdf(true)).unwrap();
    assert!(run(&mut app).unwrap_err().contains("原件版本不符"));
    std::fs::write(&path, sample_pdf()).unwrap();
    run(&mut app).unwrap();
    let hash = app
        .db
        .as_ref()
        .unwrap()
        .copied(id, feedlearn_core::media::PDF_ORIGINAL)
        .unwrap()
        .unwrap();
    assert_eq!(hash, feedlearn_core::media::digest(&sample_pdf()));
}

#[test]
fn portable_pdf_import_reopens_original_after_restart() {
    let dir = tempfile::tempdir().unwrap();
    let name = "便携 阅读.PDF";
    let file = dir.path().join(name);
    let root = dir.path().join("library").to_string_lossy().into_owned();
    std::fs::write(&file, sample_pdf()).unwrap();
    let mut app = Notebook::new(root.clone());
    let (path, bytes) = read_document(file.clone()).unwrap().unwrap();
    app.sources.selected = Some(path);
    let unpack = |raw: String| {
        let message: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert!(message.get("error").is_none(), "{message}");
        message["value"].clone()
    };
    unpack(app.start_pdf(name.into(), bytes));
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(15);
    loop {
        let report = unpack(app.poll_pdf());
        if report.get("pdf").is_some() {
            assert!(report["preview"].is_object(), "{report}");
            break;
        }
        assert!(std::time::Instant::now() < deadline);
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    let id = unpack(app.save_selected(name.into(), String::new(), 0, "[]".into(), "[]".into()))
        .as_i64()
        .unwrap() as i32;
    assert_eq!(
        source(&mut app, "bind", name.into(), String::new()).unwrap(),
        true
    );
    // A different file with the same name must not replace an existing grant.
    let second = dir.path().join("other");
    std::fs::create_dir(&second).unwrap();
    let other = second.join(name);
    std::fs::write(&other, b"not the same file").unwrap();
    assert_eq!(
        source(
            &mut app,
            "bind",
            name.into(),
            other.to_string_lossy().into_owned()
        )
        .unwrap(),
        false
    );
    drop(app);
    let mut app = Notebook::new(root.clone());
    let path = source(&mut app, "pdfPath", name.into(), String::new()).unwrap();
    assert_eq!(path, file.to_str().unwrap());
    unpack(app.linked_page(id, path.as_str().unwrap().into(), 0, String::new()));
    let (png, _, _) = app.page.take().unwrap().join().unwrap().unwrap();
    assert!(png.starts_with(b"\x89PNG"));
    std::fs::remove_file(&file).unwrap();
    assert!(
        source(&mut app, "pdfPath", name.into(), String::new())
            .unwrap()
            .is_null()
    );
    let other = other.to_string_lossy().into_owned();
    // A picker result must be checked against the actual card before linking.
    assert_eq!(
        source(&mut app, "pdfRemember", name.into(), other.clone()).unwrap(),
        false
    );
    std::fs::write(&other, sample_pdf()).unwrap();
    unpack(app.linked_page(id, other.clone(), 0, String::new()));
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(15);
    while unpack(app.poll_page()).is_null() {
        assert!(std::time::Instant::now() < deadline);
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    assert_eq!(
        source(&mut app, "pdfRemember", name.into(), other.clone()).unwrap(),
        true
    );
    drop(app);
    let mut app = Notebook::new(root.clone());
    assert_eq!(pdf_path(&app, name, String::new()).unwrap(), other);
    source(&mut app, "pdfUnlink", name.into(), String::new()).unwrap();
    drop(app);
    let mut app = Notebook::new(root);
    assert!(pdf_path(&app, name, String::new()).unwrap().is_null());
    // A byte-identical dropped PDF can establish the association again.
    unpack(app.start_pdf(name.into(), sample_pdf()));
    assert_eq!(
        source(&mut app, "bind", name.into(), other.clone()).unwrap(),
        true
    );
    assert_eq!(pdf_path(&app, name, String::new()).unwrap(), other);
    let notes = app.db.as_ref().unwrap().notes().unwrap();
    forget(&mut app, &notes);
    assert!(pdf_path(&app, name, String::new()).unwrap().is_null());
}

#[test]
fn standalone_and_nested_names_resolve_independently_after_restart() {
    let dir = tempfile::tempdir().unwrap();
    let library = dir.path().join("library").to_string_lossy().into_owned();
    let folder = dir.path().join("目录");
    let group = folder.join("分组");
    std::fs::create_dir_all(&group).unwrap();
    let mut app = Notebook::new(library.clone());
    let names = ["笔记.md", "笔记.markdown", "笔记.txt"];
    for name in names {
        let path = dir.path().join(name);
        let content = "Single file";
        std::fs::write(&path, content).unwrap();
        std::fs::write(group.join(name), "Separate folder file").unwrap();
        app.db.as_mut().unwrap().import(name, content, 0).unwrap();
        assert_eq!(
            source(
                &mut app,
                "drop",
                path.to_string_lossy().into_owned(),
                content.into()
            )
            .unwrap(),
            true
        );
        assert_eq!(
            source(&mut app, "bind", name.into(), String::new()).unwrap(),
            true
        );
    }
    let db = app.db.as_mut().unwrap();
    let scan = db
        .scan_folder(&folder, &std::sync::atomic::AtomicBool::new(false))
        .unwrap();
    let choices: Vec<_> = (0..scan.items.len())
        .map(|index| feedlearn_core::FolderChoice {
            index,
            link: false,
            retained: vec![],
            decisions: vec![],
        })
        .collect();
    db.apply_folder(&scan, &choices).unwrap();
    drop(app);
    let mut app = Notebook::new(library);
    let notes = app.db.as_ref().unwrap().notes().unwrap();
    assert_eq!(notes.len(), names.len() * 2);
    for note in &notes {
        let expected = match &note.relative {
            Some(relative) => folder.join(relative),
            None => dir.path().join(&note.name),
        };
        assert_eq!(resolve(&app, &note.name).unwrap().path, Some(expected));
    }
    forget(
        &mut app,
        &notes
            .into_iter()
            .filter(|n| n.root.is_some())
            .collect::<Vec<_>>(),
    );
    for name in names {
        assert_eq!(
            resolve(&app, name).unwrap().path,
            Some(dir.path().join(name))
        );
    }
}
