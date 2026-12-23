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
    Ok(file.is_absolute().then_some(file))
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
