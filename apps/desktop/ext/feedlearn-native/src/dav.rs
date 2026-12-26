use feedlearn_core::archive;
use feedlearn_http::dav::{Client, file_hash};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    thread::JoinHandle,
};
use zeroize::{Zeroize, Zeroizing};

type Result<T> = std::result::Result<T, String>;
pub(super) type Job = JoinHandle<Result<Completed>>;
pub(super) enum Completed {
    Message(Value),
    Preview(tempfile::TempDir, [i64; 2]),
    Repaired(tempfile::TempDir, [i64; 2], u64),
    Sync(tempfile::TempDir, [i64; 2], usize, &'static str),
}
#[derive(Deserialize)]
struct Login {
    address: String,
    user: String,
    password: String,
    saved: bool,
    #[serde(default)]
    http: bool,
}
impl Drop for Login {
    fn drop(&mut self) {
        self.password.zeroize();
    }
}

const LOCAL: &str = "WebDAV 本机数据库不可用";
const MISSING: &str = "没有可用的已存连接，请手动填写";
pub(super) fn local(root: &Path) -> Result<Connection> {
    if !root.is_absolute() || !root.is_dir() {
        return Err(LOCAL.into());
    }
    let path = root.join("dav-local.db");
    if path.is_symlink() {
        return Err(LOCAL.into());
    }
    let db = Connection::open(path).map_err(|_| LOCAL)?;
    db.execute_batch("PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS account(id INTEGER PRIMARY KEY CHECK(id=1), encrypted BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS delta_base(target TEXT PRIMARY KEY,local TEXT NOT NULL,remote TEXT NOT NULL,learning BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS synced(target TEXT PRIMARY KEY,local TEXT NOT NULL,remote TEXT NOT NULL);").map_err(|_|LOCAL)?;
    Ok(db)
}

#[cfg(windows)]
pub(super) fn protect(bytes: &[u8], encrypt: bool) -> Result<Zeroizing<Vec<u8>>> {
    use windows::Win32::{
        Foundation::{HLOCAL, LocalFree},
        Security::Cryptography::*,
    };
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len().try_into().map_err(|_| LOCAL)?,
        pbData: bytes.as_ptr().cast_mut(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // DPAPI allocates the output. Do not allow machine scope or UI prompts.
    unsafe {
        if encrypt {
            CryptProtectData(
                &input,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        }
        .map_err(|_| "当前 Windows 用户无法加密或解密此连接，请重新输入")?;
        if output.pbData.is_null() {
            return Err(LOCAL.into());
        }
        let slice = std::slice::from_raw_parts_mut(output.pbData, output.cbData as usize);
        let copy = Zeroizing::new(slice.to_vec());
        slice.zeroize();
        let _ = LocalFree(Some(HLOCAL(output.pbData.cast())));
        Ok(copy)
    }
}
#[cfg(target_os = "android")]
fn protect(bytes: &[u8], encrypt: bool) -> Result<Zeroizing<Vec<u8>>> {
    super::android::call(json!({"op":if encrypt {"seal"} else {"open"}}), bytes)
        .map(Zeroizing::new)
        .map_err(|_| "本机密钥不可用，请重新输入连接信息".into())
}
#[cfg(not(any(windows, target_os = "android")))]
fn protect(_: &[u8], _: bool) -> Result<Zeroizing<Vec<u8>>> {
    Err("只在 Windows 上支持保存连接".into())
}

fn login(raw: &str) -> Result<Login> {
    serde_json::from_str(raw).map_err(|_| "连接信息无效".into())
}
fn load(root: &Path) -> Result<Login> {
    let data: Vec<u8> = local(root)?
        .query_row("SELECT encrypted FROM account WHERE id=1", [], |r| r.get(0))
        .map_err(|_| MISSING)?;
    let plain = protect(&data, false)?;
    login(std::str::from_utf8(&plain).map_err(|_| MISSING)?)
}
pub(super) fn account(root: &Path, action: &str, raw: &str) -> Result<Value> {
    match action {
        "save" => {
            let value = login(raw)?;
            Client::new(&value.address, &value.user, &value.password)?;
            let encrypted = protect(raw.as_bytes(), true)?;
            local(root)?
                .execute(
                    "INSERT OR REPLACE INTO account VALUES(1,?)",
                    [encrypted.as_slice()],
                )
                .map_err(|_| LOCAL)?;
        }
        "load" => {
            let value = load(root)?;
            return Ok(json!({"address":value.address,"user":value.user}));
        }
        "forget" => {
            local(root)?
                .execute("DELETE FROM account", [])
                .map_err(|_| LOCAL)?;
        }
        _ => return Err("未知连接操作".into()),
    }
    Ok(Value::Null)
}
fn record(root: &Path, target: &str, here: &str, there: &str) -> Result<()> {
    local(root)?
        .execute(
            "INSERT OR REPLACE INTO synced VALUES(?,?,?)",
            params![target, here, there],
        )
        .map_err(|_| LOCAL)?;
    Ok(())
}
fn comparison(base: Option<(String, String)>, here: &str, there: &str) -> &'static str {
    if there.is_empty() {
        return "upload";
    }
    if here == there {
        return "same";
    }
    match base {
        Some((l, r)) => match (l == here, r == there) {
            (true, true) => "same",
            (true, false) => "download",
            (false, true) => "upload",
            _ => "conflict",
        },
        None => "first",
    }
}
pub(super) fn start(root: PathBuf, action: String, raw: &str, version: String) -> Result<Job> {
    use sha2::{Digest, Sha256};
    let mut value = login(raw)?;
    if value.saved {
        let mut stored = load(&root)?;
        if value.address != stored.address || value.user != stored.user {
            return Err("保存的连接已变化，请重新载入".into());
        }
        value.password = std::mem::take(&mut stored.password);
    }
    let client = Client::new(&value.address, &value.user, &value.password)?;
    if !value
        .address
        .trim()
        .to_ascii_lowercase()
        .starts_with("https://")
        && !value.http
    {
        return Err("使用 HTTP 连接前请确认传输风险".into());
    }
    let target = Sha256::digest(format!(
        "{}\n{}",
        value.address.trim_end_matches('/'),
        value.user
    ))
    .iter()
    .map(|b| format!("{b:02x}"))
    .collect::<String>();
    std::thread::Builder::new()
        .name("webdav".into())
        .spawn(move || {
            let message = |v| Ok(Completed::Message(v));
            if action == "cleanDelta" {
                return message(json!({"cleaned":client.cleanup_delta()?}));
            }
            if action == "test" || action == "list" {
                return message(json!({"ids":client.list()?}));
            }
            let work = tempfile::Builder::new()
                .prefix(".dav-")
                .tempdir_in(&root)
                .map_err(|e| e.to_string())?;
            let file = work.path().join("backup.zip");
            match action.as_str() {
                "delta" => incremental(&client, &root, &target, work.path()),
                "upload" | "sync" => {
                    archive::pack(&root, &file).map_err(|e| e.to_string())?;
                    if action == "upload" {
                        let (id, hash) = client.upload(&file)?;
                        record(&root, &target, &hash, &hash)?;
                        return message(json!({"uploaded":id}));
                    }
                    let ids = client.list()?;
                    let here = file_hash(&file)?;
                    let there = match ids.first() {
                        Some(id) => client.checksum(id)?,
                        None => String::new(),
                    };
                    let base = local(&root)?
                        .query_row(
                            "SELECT local,remote FROM synced WHERE target=?",
                            [&target],
                            |r| Ok((r.get(0)?, r.get(1)?)),
                        )
                        .optional()
                        .map_err(|_| LOCAL)?;
                    let state = comparison(base, &here, &there);
                    if state == "same" {
                        record(&root, &target, &here, &there)?;
                    }
                    message(json!({"state":state,"ids":ids}))
                }
                "download" => {
                    let hash = client.download(&version, &file)?;
                    let stage = tempfile::Builder::new()
                        .prefix(".restore-")
                        .tempdir_in(&root)
                        .map_err(|e| e.to_string())?;
                    let counts = archive::unpack(&file, stage.path()).map_err(|e| e.to_string())?;
                    let library = stage.path().join("library");
                    let baseline = work.path().join("local.zip");
                    archive::pack(&library, &baseline).map_err(|e| e.to_string())?;
                    record(&library, &target, &file_hash(&baseline)?, &hash)?;
                    Ok(Completed::Preview(stage, counts))
                }
                _ => Err("未知 WebDAV 操作".into()),
            }
        })
        .map_err(|_| "无法启动 WebDAV 操作".into())
}

fn save_base(root: &Path, target: &str, here: &str, there: &str, learning: &[u8]) -> Result<()> {
    local(root)?
        .execute(
            "INSERT OR REPLACE INTO delta_base VALUES(?,?,?,?)",
            params![target, here, there, learning],
        )
        .map_err(|_| LOCAL)?;
    Ok(())
}
fn incremental(
    client: &impl feedlearn_http::dav::delta::Store,
    root: &Path,
    target: &str,
    work: &Path,
) -> Result<Completed> {
    use feedlearn_http::dav::delta::{self, Manifest};
    let snapshot = work.join("current.zip");
    let learning = archive::pack_incremental(root, &snapshot).map_err(|e| e.to_string())?;
    let here = Manifest::build(&snapshot)?;
    let remote = client.head()?;
    let there = remote.as_ref().map(|(m, _)| m.hash.as_str()).unwrap_or("");
    let base = local(root)?
        .query_row(
            "SELECT local,remote FROM delta_base WHERE target=?",
            [target],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|_| LOCAL)?;
    if base.is_some() && remote.is_none() {
        return Err("增量清单已被移除，请检查同步目录".into());
    }
    let state = comparison(base, &here.hash, there);
    if state == "same" || state == "upload" {
        let sent = if state == "upload" {
            delta::upload(client, &snapshot, &here, remote.as_ref())?
        } else {
            0
        };
        // A restored copy can be byte-different from the remote after local refresh is disabled.
        let published = if state == "upload" { &here.hash } else { there };
        save_base(root, target, &here.hash, published, &learning)?;
        return Ok(Completed::Message(json!({"delta":sent})));
    }
    let incoming = work.join("incoming.zip");
    let (manifest, _) = remote.as_ref().ok_or("未找到远端清单")?;
    let partial = root.join(".feedlearn-delta.partial");
    if partial.is_symlink() {
        return Err(LOCAL.into());
    }
    let prior = std::fs::File::open(&partial).ok();
    let received =
        match delta::resume_download(client, &snapshot, &here, manifest, &incoming, prior) {
            Ok(count) => {
                let _ = std::fs::remove_file(&partial);
                count
            }
            Err(err) => {
                let have = std::fs::metadata(&partial).map(|m| m.len()).unwrap_or(0);
                if std::fs::metadata(&incoming).is_ok_and(|m| m.len() > have) {
                    let _ = std::fs::rename(&incoming, &partial);
                }
                return Err(err);
            }
        };
    let stage = tempfile::Builder::new()
        .prefix(".delta-")
        .tempdir_in(root)
        .map_err(|e| e.to_string())?;
    let counts = archive::unpack(&incoming, stage.path()).map_err(|e| e.to_string())?;
    let library = stage.path().join("library");
    let original = work.join("baseline.zip");
    let prior = archive::pack_incremental(&library, &original).map_err(|e| e.to_string())?;
    save_base(&library, target, &file_hash(&original)?, there, &prior)?;
    let mut result = state;
    if state == "conflict" {
        let before: Vec<u8> = local(root)?
            .query_row(
                "SELECT learning FROM delta_base WHERE target=?",
                [target],
                |r| r.get(0),
            )
            .map_err(|_| LOCAL)?;
        let mut copy =
            feedlearn_core::Library::open_selected(stage.path()).map_err(|e| e.to_string())?;
        match copy.reconcile_learning(&before, &learning) {
            Ok(()) => result = "merged",
            Err(feedlearn_core::Error::Stale) => (),
            Err(e) => return Err(e.to_string()),
        }
    }
    Ok(Completed::Sync(stage, counts, received, result))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn incremental_between_two_live_libraries_merges_disjoint_learning_changes() {
        use feedlearn_http::dav::delta::{Manifest, Store};
        use std::{cell::RefCell, collections::HashMap};
        #[derive(Default)]
        struct Server(RefCell<HashMap<String, Vec<u8>>>, std::cell::Cell<bool>);
        impl Store for Server {
            fn head(&self) -> Result<Option<(Manifest, Option<String>)>> {
                Ok(self
                    .0
                    .borrow()
                    .get("head")
                    .map(|v| (serde_json::from_slice(v).unwrap(), Some("rev".into()))))
            }
            fn get(&self, id: &str) -> Result<Vec<u8>> {
                if self.1.replace(false) {
                    return Err("synthetic download interrupted".into());
                }
                Ok(self.0.borrow()[id].clone())
            }
            fn put(&self, id: &str, data: &[u8]) -> Result<()> {
                self.0.borrow_mut().insert(id.into(), data.to_vec());
                Ok(())
            }
            fn publish(&self, m: &Manifest, _: Option<&str>) -> Result<()> {
                self.0
                    .borrow_mut()
                    .insert("head".into(), serde_json::to_vec(m).unwrap());
                Ok(())
            }
        }
        use feedlearn_core::{Action, Library};
        let server = Server::default();
        let first = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let mut a = Library::open(first.path().join("feedlearn.db")).unwrap();
        a.import("test.txt", "synthetic", 0).unwrap();
        let id = a.index().unwrap().cards[0].0;
        let _b = Library::open(second.path().join("feedlearn.db")).unwrap();
        let sync = |dir: &Path| {
            incremental(&server, dir, "test", tempfile::tempdir().unwrap().path()).unwrap()
        };
        assert!(matches!(sync(first.path()), Completed::Message(_)));
        let Completed::Sync(phone, _, _, "first") = sync(second.path()) else {
            panic!("expected download")
        };
        let mut b = Library::open_selected(phone.path()).unwrap();
        a.mark(id, Action::Favorite, true).unwrap();
        b.mark(id, Action::Later, true).unwrap();
        a.record_review(id, 1, "2026-04-12", 1).unwrap();
        b.record_review(b.index().unwrap().cards[1].0, 2, "2026-04-12", 1)
            .unwrap();
        assert!(matches!(sync(first.path()), Completed::Message(_)));
        let phone_root = phone.path().join("library");
        let flags = |db: &Library| {
            db.index()
                .unwrap()
                .cards
                .into_iter()
                .find(|c| c.0 == id)
                .unwrap()
                .4
                & 9
        };
        server.1.set(true);
        assert!(
            incremental(
                &server,
                &phone_root,
                "test",
                tempfile::tempdir().unwrap().path()
            )
            .is_err()
        );
        assert_eq!(flags(&b), 8);
        assert_eq!(flags(&a), 1);
        let Completed::Sync(merged, _, _, "merged") = sync(&phone_root) else {
            panic!("expected merge")
        };
        let merged_root = merged.path().join("library");
        let mut db = Library::open_selected(merged.path()).unwrap();
        assert_eq!(flags(&db), 9);
        assert_eq!(db.dashboard("2026-04-12", 2).unwrap().weak, 1);
        assert!(matches!(sync(&merged_root), Completed::Message(_)));
        let Completed::Sync(downloaded, _, _, "download") = sync(first.path()) else {
            panic!("expected return trip")
        };
        let mut desktop = Library::open_selected(downloaded.path()).unwrap();
        assert_eq!(flags(&desktop), 9);
        // Divergent bodies must stay independent. Inspecting the remote copy must
        // leave the still-open phone library and its flags intact.
        let create = |lib: &mut Library, body: &str| {
            let revision = lib.preview("diverged.txt", body).unwrap().revision;
            lib.import("diverged.txt", body, revision).unwrap()
        };
        let left = create(&mut desktop, "Desktop version");
        let right = create(&mut db, "Phone version");
        assert!(matches!(
            sync(&downloaded.path().join("library")),
            Completed::Message(_)
        ));
        let Completed::Sync(candidate, _, _, "conflict") = sync(&merged_root) else {
            panic!("expected a preview, not an overwrite")
        };
        let copy = Library::open_selected(candidate.path()).unwrap();
        assert_eq!(copy.detail(left).unwrap(), "Desktop version");
        assert_eq!(db.detail(right).unwrap(), "Phone version");
        assert_eq!(flags(&db), 9);
    }
    #[test]
    fn webdav_sync_never_overwrites_divergent_versions() {
        let state = |a, b| comparison(Some(("old".into(), "prior".into())), a, b);
        assert_eq!(state("old", "prior"), "same");
        assert_eq!(state("old", "new"), "download");
        assert_eq!(state("new", "prior"), "upload");
        assert_eq!(state("new", "other"), "conflict");
        assert_eq!(comparison(None, "local", "remote"), "first");
        assert_eq!(comparison(None, "local", ""), "upload");
    }
    #[cfg(windows)]
    #[test]
    fn webdav_local_connection_is_encrypted_and_http_needs_consent() {
        let dir = tempfile::tempdir().unwrap();
        let raw = r#"{"address":"http://example.invalid/dav/","user":"demo","password":"test-app-password","saved":false}"#;
        assert!(start(dir.path().into(), "test".into(), raw, String::new()).is_err());
        account(dir.path(), "save", raw).unwrap();
        let bytes = std::fs::read(dir.path().join("dav-local.db")).unwrap();
        assert!(!String::from_utf8_lossy(&bytes).contains("test-app-password"));
        assert_eq!(load(dir.path()).unwrap().password, "test-app-password");
        assert!(
            account(dir.path(), "load", "")
                .unwrap()
                .get("password")
                .is_none()
        );
        account(dir.path(), "forget", "").unwrap();
        assert!(load(dir.path()).is_err());
    }
}
