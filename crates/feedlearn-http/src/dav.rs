//! Explicit, versioned WebDAV backups. Only the user-specified collection is contacted.
use base64::prelude::*;
use feedlearn_core::transfer::LIMIT;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use ureq::http::{HeaderValue, Request};
use url::Url;
use zeroize::Zeroizing;

const PROPS: &[u8] = br#"<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>"#;
const BAD_ADDRESS: &str = "请输入已有的 HTTPS WebDAV 文件夹地址，不含账号、查询参数或片段";
const BAD_DATA: &str = "远端备份校验失败，请选择其他版本";
type Result<T> = std::result::Result<T, String>;

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    version: u8,
    id: String,
    bytes: usize,
    sha256: [u8; 32],
}

pub struct Client {
    agent: ureq::Agent,
    folder: Url,
    auth: HeaderValue,
}

fn version_id() -> Result<String> {
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "系统时间无效")?
        .as_millis();
    let mut random = [0; 16];
    getrandom::fill(&mut random).map_err(|_| "无法生成备份编号")?;
    Ok(format!(
        "feedlearn-v1-{ms:013}-{:032x}",
        u128::from_be_bytes(random)
    ))
}

fn valid_id(id: &str) -> bool {
    let Some((time, suffix)) = id
        .strip_prefix("feedlearn-v1-")
        .and_then(|s| s.split_once('-'))
    else {
        return false;
    };
    time.len() == 13
        && time.bytes().all(|b| b.is_ascii_digit())
        && suffix.len() == 32
        && suffix.bytes().all(|b| b.is_ascii_hexdigit())
}

fn network_error(e: ureq::Error) -> String {
    match e {
        ureq::Error::Timeout(_) => "WebDAV 请求超时，请检查连接后重试",
        ureq::Error::BodyExceedsLimit(_) => "WebDAV 响应超过允许大小",
        _ => "WebDAV 连接或传输失败，请检查网络、地址和证书",
    }
    .into()
}

impl Client {
    pub fn new(address: &str, user: &str, password: &str) -> Result<Self> {
        let mut folder = Url::parse(address).map_err(|_| BAD_ADDRESS)?;
        if folder.scheme() != "https"
            || folder.host().is_none()
            || !folder.username().is_empty()
            || folder.password().is_some()
            || folder.query().is_some()
            || folder.fragment().is_some()
            || address.contains('\\')
            || address.chars().any(char::is_control)
        {
            return Err(BAD_ADDRESS.into());
        }
        if !folder.path().ends_with('/') {
            folder
                .path_segments_mut()
                .map_err(|_| BAD_ADDRESS)?
                .push("");
        }
        if user.trim().is_empty()
            || user.contains(':')
            || user.chars().any(char::is_control)
            || password.is_empty()
            || password.chars().any(char::is_control)
        {
            return Err("请检查 WebDAV 账号和应用密码".into());
        }
        let plain = Zeroizing::new(format!("{user}:{password}"));
        let mut token = Zeroizing::new(String::from("Basic "));
        BASE64_STANDARD.encode_string(plain.as_bytes(), &mut token);
        let mut auth = HeaderValue::from_str(&token).map_err(|_| "认证信息无效")?;
        auth.set_sensitive(true);
        let agent = ureq::Agent::config_builder()
            .https_only(true)
            .max_redirects(0)
            .allow_non_standard_methods(true)
            .http_status_as_error(false)
            .timeout_connect(Some(Duration::from_secs(8)))
            .timeout_global(Some(Duration::from_secs(90)))
            .user_agent("FeedLearn/0.6")
            .build()
            .into();
        Ok(Self {
            folder,
            agent,
            auth,
        })
    }

    fn request(&self, method: &str, name: &str, body: &[u8], limit: usize) -> Result<Vec<u8>> {
        let mut request = Request::builder()
            .uri(format!("{}{name}", self.folder))
            .method(method)
            .header("Authorization", self.auth.clone())
            .header("Accept-Encoding", "identity")
            .header("Cache-Control", "no-cache");
        let expected = match method {
            "PROPFIND" => {
                request = request
                    .header("Depth", "1")
                    .header("Content-Type", "application/xml; charset=utf-8");
                207
            }
            "PUT" => {
                request = request
                    .header("If-None-Match", "*")
                    .header("Content-Type", "application/json");
                201
            }
            _ => 200,
        };
        let mut response = if method == "GET" {
            self.agent.run(request.body(()).map_err(|_| BAD_ADDRESS)?)
        } else {
            self.agent.run(request.body(body).map_err(|_| BAD_ADDRESS)?)
        }
        .map_err(network_error)?;
        let status = response.status().as_u16();
        if status != expected {
            return Err(match status {
                301..=308 => "WebDAV 不跟随重定向，请填写最终 HTTPS 地址".into(),
                401 | 403 => "WebDAV 授权失败，请检查账号、应用密码和文件夹权限".into(),
                404 | 409 => "未找到 WebDAV 文件夹或备份，请确认路径已存在".into(),
                412 => "同名备份已存在，已停止写入".into(),
                507 => "WebDAV 可用空间不足".into(),
                _ => format!("WebDAV 返回 HTTP {status}，操作未确认"),
            });
        }
        if method == "PUT" {
            return Ok(Vec::new());
        }
        response
            .body_mut()
            .with_config()
            .limit(limit as u64)
            .read_to_vec()
            .map_err(network_error)
    }

    pub fn list(&self) -> Result<Vec<String>> {
        let bytes = self.request("PROPFIND", "", PROPS, 2 * 1024 * 1024)?;
        let error = "无法识别 WebDAV 目录列表";
        let text = std::str::from_utf8(&bytes).map_err(|_| error)?;
        let document = roxmltree::Document::parse(text).map_err(|_| error)?;
        let root = document.root_element();
        if !root.has_tag_name(("DAV:", "multistatus")) {
            return Err(error.into());
        }
        // Never follow an href from the server. Only take exact version identifiers.
        let mut versions = BTreeSet::new();
        for response in root
            .children()
            .filter(|n| n.has_tag_name(("DAV:", "response")))
        {
            let Some(href) = response
                .children()
                .find(|n| n.has_tag_name(("DAV:", "href")))
                .and_then(|n| n.text())
            else {
                continue;
            };
            let Ok(url) = self.folder.join(href.trim()) else {
                continue;
            };
            let Some(id) = url
                .as_str()
                .strip_prefix(self.folder.as_str())
                .and_then(|name| name.strip_suffix(".meta.json"))
            else {
                continue;
            };
            if valid_id(id) {
                versions.insert(id.to_owned());
            }
        }
        Ok(versions.into_iter().rev().collect())
    }

    pub fn upload(&self, bytes: &[u8]) -> Result<String> {
        if bytes.is_empty() || bytes.len() > LIMIT {
            return Err("迁移包为空或超过 64 MiB".into());
        }
        let id = version_id()?;
        let payload = format!("{id}.json");
        self.request("PUT", &payload, bytes, 0)?;
        let remote = self.request("GET", &payload, &[], bytes.len())?;
        if remote != bytes {
            return Err(BAD_DATA.into());
        }
        drop(remote);
        let manifest = Manifest {
            version: 1,
            id: id.clone(),
            bytes: bytes.len(),
            sha256: Sha256::digest(bytes).into(),
        };
        let meta = serde_json::to_vec(&manifest).map_err(|_| BAD_DATA)?;
        let name = format!("{id}.meta.json");
        self.request("PUT", &name, &meta, 0)?;
        if self.request("GET", &name, &[], 4096)? != meta {
            return Err(BAD_DATA.into());
        }
        Ok(id)
    }

    pub fn download(&self, id: &str) -> Result<Vec<u8>> {
        if !valid_id(id) {
            return Err("备份版本无效".into());
        }
        let meta = self.request("GET", &format!("{id}.meta.json"), &[], 4096)?;
        let manifest: Manifest = serde_json::from_slice(&meta).map_err(|_| BAD_DATA)?;
        if manifest.version != 1 || manifest.id != id || !(1..=LIMIT).contains(&manifest.bytes) {
            return Err(BAD_DATA.into());
        }
        let bytes = self.request("GET", &format!("{id}.json"), &[], manifest.bytes)?;
        if bytes.len() != manifest.bytes
            || <[u8; 32]>::from(Sha256::digest(&bytes)) != manifest.sha256
        {
            return Err(BAD_DATA.into());
        }
        Ok(bytes)
    }
}

#[cfg(test)]
mod tests;
