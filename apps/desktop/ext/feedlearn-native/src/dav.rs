use feedlearn_core::Library;
use feedlearn_http::dav::Client;
use serde::Deserialize;
use serde_json::{Value, json};
use std::thread::JoinHandle;
use zeroize::Zeroize;

pub(super) type Job = JoinHandle<Result<Completed, String>>;
pub(super) enum Completed {
    Versions(Vec<String>),
    Uploaded(String),
    Downloaded(Vec<u8>),
}

#[derive(Deserialize)]
struct Login {
    address: String,
    user: String,
    password: String,
    saved: bool,
}
impl Drop for Login {
    fn drop(&mut self) {
        self.password.zeroize()
    }
}
impl Login {
    fn parse(raw: &str) -> Result<Self, String> {
        serde_json::from_str(raw).map_err(|_| "连接信息无效".into())
    }
    fn client(&self) -> Result<Client, String> {
        if self.saved {
            let stored = credentials::read()?;
            if stored.address != self.address || stored.user != self.user {
                return Err("保存的连接已变化，请重新载入".into());
            }
            return Client::new(&stored.address, &stored.user, &stored.password);
        }
        Client::new(&self.address, &self.user, &self.password)
    }
}

pub(super) fn account(action: &str, raw: &str) -> Result<Value, String> {
    match action {
        "save" => {
            let login = Login::parse(raw)?;
            Client::new(&login.address, &login.user, &login.password)?;
            credentials::save(&login)?;
            Ok(Value::Null)
        }
        "load" => {
            let login = credentials::read()?;
            Ok(json!({"address":login.address,"user":login.user}))
        }
        "forget" => {
            credentials::forget()?;
            Ok(Value::Null)
        }
        _ => Err("未知连接操作".into()),
    }
}

pub(super) fn start(
    db: &mut Library,
    action: &str,
    raw: &str,
    version: String,
) -> Result<Job, String> {
    let client = Login::parse(raw)?.client()?;
    enum Work {
        List,
        Upload(Vec<u8>),
        Download,
    }
    let work = match action {
        "list" => Work::List,
        "upload" => Work::Upload(db.export_json().map_err(|e| e.to_string())?),
        "download" => Work::Download,
        _ => return Err("未知 WebDAV 操作".into()),
    };
    std::thread::Builder::new()
        .name("webdav".into())
        .spawn(move || match work {
            Work::List => client.list().map(Completed::Versions),
            Work::Upload(bytes) => client.upload(&bytes).map(Completed::Uploaded),
            Work::Download => client.download(&version).map(Completed::Downloaded),
        })
        .map_err(|_| "无法启动 WebDAV 操作".into())
}

#[cfg(windows)]
mod credentials {
    use super::*;
    use windows::{
        Win32::Security::Credentials::*,
        core::{PWSTR, w},
    };
    use zeroize::Zeroizing;

    const TARGET: windows::core::PCWSTR = w!("FeedLearn/WebDAV/v1");
    const MISSING: &str = "没有可用的已存连接，请手动填写";
    pub(super) fn save(login: &Login) -> Result<(), String> {
        let mut blob = Zeroizing::new(
            serde_json::to_vec(&(&login.address, &login.user, &login.password))
                .map_err(|_| "连接信息无效")?,
        );
        if blob.len() > CRED_MAX_CREDENTIAL_BLOB_SIZE as usize {
            return Err("连接信息超过 Windows 凭据长度限制".into());
        }
        let cred = CREDENTIALW {
            Type: CRED_TYPE_GENERIC,
            TargetName: PWSTR(TARGET.0.cast_mut()),
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            CredentialBlob: blob.as_mut_ptr(),
            CredentialBlobSize: blob.len() as u32,
            ..Default::default()
        };
        // All pointers stay live for the synchronous call. Windows copies the input.
        unsafe { CredWriteW(&cred, 0) }
            .map_err(|_| "Windows 凭据管理器无法保存连接，仍可本次使用".into())
    }
    pub(super) fn read() -> Result<Login, String> {
        let mut raw = std::ptr::null_mut();
        // Only this application's own generic credential, never enumerate the store.
        unsafe {
            CredReadW(TARGET, CRED_TYPE_GENERIC, None, &mut raw).map_err(|_| MISSING)?;
            let cred = &*raw;
            let parsed = if cred.CredentialBlob.is_null()
                || cred.CredentialBlobSize > CRED_MAX_CREDENTIAL_BLOB_SIZE
            {
                None
            } else {
                let bytes = std::slice::from_raw_parts(
                    cred.CredentialBlob,
                    cred.CredentialBlobSize as usize,
                );
                serde_json::from_slice::<(String, String, String)>(bytes).ok()
            };
            CredFree(raw.cast());
            let (address, user, password) = parsed.ok_or(MISSING)?;
            Ok(Login {
                address,
                user,
                password,
                saved: false,
            })
        }
    }
    pub(super) fn forget() -> Result<(), String> {
        unsafe { CredDeleteW(TARGET, CRED_TYPE_GENERIC, None) }
            .map_err(|_| "没有可删除的连接或凭据管理器不可用".into())
    }
}

#[cfg(not(windows))]
mod credentials {
    use super::*;
    const ERR: &str = "只在 Windows 上支持保存连接";
    pub(super) fn read() -> Result<Login, String> {
        Err(ERR.into())
    }
    pub(super) fn save(_: &Login) -> Result<(), String> {
        Err(ERR.into())
    }
    pub(super) fn forget() -> Result<(), String> {
        Err(ERR.into())
    }
}
