//! Android services live in the APK. Attach only for a call, including worker threads.
use super::dav::{Completed, Job};
use jni::{
    JavaVM,
    objects::{JByteArray, JClass, JObject, JValue},
};
use serde_json::{Value, json};
use std::{io::Write, path::PathBuf};

pub(super) fn call(command: Value, bytes: &[u8]) -> Result<Vec<u8>, String> {
    let ctx = ndk_context::android_context();
    // NSH installs these process-lifetime handles before constructing the app.
    let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }.map_err(|e| e.to_string())?;
    let mut env = vm.attach_current_thread().map_err(|e| e.to_string())?;
    let result = env.with_local_frame(24, |env| -> jni::errors::Result<Vec<u8>> {
        let context = unsafe { JObject::from_raw(ctx.context().cast()) };
        let loader = env
            .call_method(&context, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])?
            .l()?;
        let name = env.new_string("io.feedlearn.Mobile")?;
        let class = JClass::from(
            env.call_method(
                loader,
                "loadClass",
                "(Ljava/lang/String;)Ljava/lang/Class;",
                &[JValue::Object(&name)],
            )?
            .l()?,
        );
        let raw = env.new_string(command.to_string())?;
        let input = env.byte_array_from_slice(bytes)?;
        let out = env
            .call_static_method(
                class,
                "run",
                "(Landroid/content/Context;Ljava/lang/String;[B)[B",
                &[
                    JValue::Object(&context),
                    JValue::Object(&raw),
                    JValue::Object(&input),
                ],
            )?
            .l()?;
        env.convert_byte_array(JByteArray::from(out))
    });
    result.map_err(|_| {
        let _ = env.exception_clear();
        "安卓系统操作失败，请检查文件授权、大小与剩余空间".to_string()
    })
}

fn path(command: Value) -> Result<PathBuf, String> {
    String::from_utf8(call(command, &[])?)
        .map(PathBuf::from)
        .map_err(|_| "文件路径无效".into())
}
pub(super) fn pick(folder: bool) -> Result<Option<PathBuf>, String> {
    let file = path(json!({"op": if folder {"folder"} else {"pdf"}}))?;
    Ok((file.is_absolute() || !folder && is_document(&file)).then_some(file))
}
pub(super) fn refresh(root: &str) -> Result<(), String> {
    call(json!({"op":"refresh","root":root}), &[]).map(|_| ())
}
pub(super) fn page(bytes: &[u8], index: u32, rect: Option<[f32; 4]>) -> Result<Vec<u8>, String> {
    // Keep the full PDF out of the Java heap.
    let mut file =
        tempfile::NamedTempFile::new_in(path(json!({"op":"cache"}))?).map_err(|e| e.to_string())?;
    file.write_all(bytes).map_err(|e| e.to_string())?;
    call(
        json!({"op":"render","file":file.path(),"index":index,"rect":rect}),
        &[],
    )
}
pub(super) fn archive(root: PathBuf, restore: bool) -> Result<Job, String> {
    std::thread::Builder::new()
        .name("phone-archive".into())
        .spawn(move || {
            use feedlearn_core::archive;
            let work = tempfile::tempdir_in(&root).map_err(|e| e.to_string())?;
            let file = work.path().join("backup.zip");
            if !restore {
                archive::pack(&root, &file).map_err(|e| e.to_string())?;
            }
            let status = call(
                json!({"op":if restore {"restore"} else {"export"},"file":file}),
                &[],
            )?;
            if status.is_empty() {
                return Ok(Completed::Message(json!({"cancelled":true})));
            }
            if !restore {
                return Ok(Completed::Message(json!({"exported":true})));
            }
            let stage = tempfile::tempdir_in(&root).map_err(|e| e.to_string())?;
            let counts = archive::unpack(&file, stage.path()).map_err(|e| e.to_string())?;
            Ok(Completed::Preview(stage, counts))
        })
        .map_err(|e| e.to_string())
}

const UNAVAILABLE: &str = "无法读取原件，请检查文件位置和系统授权，或重新关联原件";
pub(super) fn is_document(path: &std::path::Path) -> bool {
    path.to_str().is_some_and(|s| s.starts_with("saf:"))
}
pub(super) fn document_status(key: &str) -> Result<(), &'static str> {
    match call(json!({"op":"documentStatus","token":key}), &[]) {
        Ok(bytes) => match bytes.first() {
            Some(1) => Ok(()),
            Some(0) => Err("unlinked"),
            Some(3) => Err("missing"),
            _ => Err("denied"),
        },
        Err(_) => Err("denied"),
    }
}
pub(super) fn known(key: &str) -> Result<bool, String> {
    Ok(call(json!({"op":"documentKnown","token":key}), &[])?.first() == Some(&1))
}
fn scratch() -> Result<tempfile::NamedTempFile, String> {
    tempfile::NamedTempFile::new_in(path(json!({"op":"cache"}))?).map_err(|_| UNAVAILABLE.into())
}
pub(super) fn document_bytes(key: &str, pdf: bool) -> Result<Vec<u8>, String> {
    let file = scratch()?;
    call(json!({"op":"documentRead","token":key,"file":file.path(),"limit":if pdf{feedlearn_pdf::MAX_BYTES}else{5*1024*1024}}),&[])
        .map_err(|_| match document_status(key) {
            Err("missing") => "未找到原件，文件可能已移动。请检查位置或重新关联。",
            Err("denied") => "原件读取授权不可用，请检查系统授权或重新关联。",
            Err("unlinked") => "此设备还未关联原件。",
            _ => "原件暂时无法读取，请检查存储连接或稍后重试。已保留关联。",
        })?;
    std::fs::read(file.path()).map_err(|_| UNAVAILABLE.into())
}
fn key(app: &super::Notebook, name: &str) -> Result<String, String> {
    let origin = app
        .db
        .as_ref()
        .map_err(Clone::clone)?
        .note_origin(name)
        .map_err(|e| e.to_string())?
        .filter(|n| n.root.is_none())
        .ok_or("未找到本地笔记")?;
    Ok(slot(&app.directory, origin.id, name))
}
pub(super) fn slot(root: &std::path::Path, id: i64, name: &str) -> String {
    format!(
        "saf:{}",
        feedlearn_core::media::digest(format!("{}:{id}:{name}", root.display()).as_bytes())
    )
}
fn commit(key: &str, token: &str) -> Result<(), String> {
    call(json!({"op":"documentCommit","key":key,"token":token}), &[]).map(|_| ())
}
pub(super) fn forget(app: &super::Notebook, notes: &[feedlearn_core::NoteInfo]) {
    for n in notes.iter().filter(|n| n.root.is_none()) {
        let _ = commit(&slot(&app.directory, n.id, &n.name), "");
    }
}
#[derive(Default)]
pub(super) struct Grant(pub String);
impl Drop for Grant {
    fn drop(&mut self) {
        if self.0.starts_with("saf:import-") || self.0.starts_with("saf:page-") {
            let _ = call(json!({"op":"documentCancel","token":self.0}), &[]);
        }
    }
}
struct Picked {
    name: String,
    grant: Grant,
    bytes: Vec<u8>,
}
type Selection = std::thread::JoinHandle<Result<Option<Picked>, String>>;
#[derive(Default)]
pub(super) struct Sources {
    job: Option<Selection>,
    selected: Option<Picked>,
    pub verified: Grant,
}
impl Sources {
    pub fn take(&mut self) -> Vec<u8> {
        self.selected
            .as_mut()
            .map(|p| std::mem::take(&mut p.bytes))
            .unwrap_or_default()
    }
    pub fn cancel(&mut self) {
        self.selected = None;
    }
}
fn pick_note() -> Result<Option<Picked>, String> {
    #[derive(serde::Deserialize)]
    struct Info {
        name: String,
        token: String,
    }
    let file = scratch()?;
    let data = call(json!({"op":"document","file":file.path()}), &[])?;
    if data.is_empty() {
        return Ok(None);
    }
    let info: Info = serde_json::from_slice(&data).map_err(|_| UNAVAILABLE)?;
    Ok(Some(Picked {
        name: info.name,
        grant: Grant(info.token),
        bytes: std::fs::read(file.path()).map_err(|_| UNAVAILABLE)?,
    }))
}
pub(super) fn source(
    app: &mut super::Notebook,
    action: &str,
    input: String,
    text: String,
) -> Result<Value, String> {
    match action {
        "openDocument" => {
            let token = key(app, &input)?;
            call(json!({"op":"documentView","token":token,"pdf":input.to_ascii_lowercase().ends_with(".pdf")}),&[]).map_err(|_| "无法打开，请检查原件授权或阅读应用")?;
            Ok(json!(true))
        }
        "pick" | "reload" => {
            if app.sources.job.is_some() {
                return Err("请先完成文件选择".into());
            }
            let previous = if action == "reload" {
                Some(key(app, &input)?)
            } else {
                None
            };
            app.sources.cancel();
            app.sources.job = Some(
                std::thread::Builder::new()
                    .spawn(move || {
                        if let Some(key) = previous {
                            let bytes =
                                document_bytes(&key, input.to_ascii_lowercase().ends_with(".pdf"))?;
                            Ok(Some(Picked {
                                name: input,
                                grant: Grant(key),
                                bytes,
                            }))
                        } else {
                            pick_note()
                        }
                    })
                    .map_err(|_| UNAVAILABLE)?,
            );
            Ok(json!(true))
        }
        "poll" => {
            if !app.sources.job.as_ref().ok_or(UNAVAILABLE)?.is_finished() {
                return Ok(Value::Null);
            }
            app.sources.selected = app
                .sources
                .job
                .take()
                .unwrap()
                .join()
                .map_err(|_| UNAVAILABLE)??;
            Ok(json!(
                app.sources
                    .selected
                    .as_ref()
                    .map_or("", |p| p.name.as_str())
            ))
        }
        "persistent" => Ok(json!(
            app.sources
                .selected
                .as_ref()
                .is_some_and(|p| !p.grant.0.is_empty())
        )),
        "cancel" => {
            app.sources.cancel();
            Ok(json!(true))
        }
        "bind" => {
            let Some(p) = app.sources.selected.take() else {
                return Ok(json!(false));
            };
            if p.name != input || p.grant.0.is_empty() {
                return Ok(json!(false));
            }
            commit(&key(app, &input)?, &p.grant.0)?;
            Ok(json!(true))
        }
        "known" => Ok(json!(known(&key(app, &input)?)?)),
        "pdfPath" => {
            let token = key(app, &input)?;
            if known(&token)? {
                return Ok(json!(token));
            }
            // Only consider legacy links inside the app's own private cache.
            let legacy = std::path::Path::new(&text);
            if !text.is_empty()
                && legacy.parent() == Some(path(json!({"op":"cache"}))?.as_path())
                && super::page::local_present(legacy).unwrap_or(false)
            {
                return Ok(json!(text));
            }
            Ok(Value::Null)
        }
        "pdfRemember" => {
            let token = key(app, &input)?;
            if token == text {
                return Ok(json!(true));
            }
            if app.sources.verified.0 != text || !text.starts_with("saf:page-") {
                return Ok(json!(false));
            }
            commit(&token, &text)?;
            app.sources.verified = Grant::default();
            Ok(json!(true))
        }
        "pdfUnlink" => {
            commit(&key(app, &input)?, "")?;
            Ok(json!(true))
        }
        _ => Ok(json!(false)),
    }
}
