//! Explicit, versioned WebDAV backups. Only the user-specified collection is contacted.
use base64::prelude::*;
use feedlearn_core::archive::LIMIT;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use std::{
    fs::File,
    io::{self, Read},
    path::Path,
};
use ureq::http::{HeaderValue, Request};
use url::Url;
use zeroize::Zeroizing;

pub mod delta;
const PROPS: &[u8] = br#"<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>"#;
const BAD_ADDRESS: &str = "请输入已有的 HTTP 或 HTTPS WebDAV 文件夹地址，不含账号、查询参数或片段";
const BAD_DATA: &str = "远端备份校验失败，请选择其他版本";
type Result<T> = std::result::Result<T, String>;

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
        "feedlearn-v2-{ms:013}-{:032x}",
        u128::from_be_bytes(random)
    ))
}

fn valid_id(id: &str) -> bool {
    let Some((time, suffix)) = id
        .strip_prefix("feedlearn-v2-")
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

fn status_error(status: u16) -> String {
    match status {
        301..=308 => "WebDAV 不跟随重定向，请填写最终地址".into(),
        401 | 403 => "WebDAV 授权失败，请检查账号、应用密码和文件夹权限".into(),
        404 | 409 => "未找到 WebDAV 文件夹或备份，请确认路径已存在".into(),
        412 => "同名备份已存在，已停止写入".into(),
        429 | 502..=504 => format!("WebDAV 暂时不可用（HTTP {status}），请稍后重试"),
        507 => "WebDAV 可用空间不足".into(),
        _ => format!("WebDAV 返回 HTTP {status}，操作未确认"),
    }
}

impl Client {
    pub fn new(address: &str, user: &str, password: &str) -> Result<Self> {
        let mut folder = Url::parse(address).map_err(|_| BAD_ADDRESS)?;
        if !matches!(folder.scheme(), "https" | "http")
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
            .https_only(folder.scheme() == "https")
            .max_redirects(0)
            .allow_non_standard_methods(true)
            .http_status_as_error(false)
            .timeout_connect(Some(Duration::from_secs(8)))
            .timeout_global(Some(Duration::from_secs(1800)))
            .user_agent("FeedLearn")
            .build()
            .into();
        Ok(Self {
            folder,
            agent,
            auth,
        })
    }

    fn request(
        &self,
        method: &str,
        name: &str,
        body: &[u8],
        file: Option<File>,
    ) -> Result<ureq::Body> {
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
                request = request.header("If-None-Match", "*").header(
                    "Content-Type",
                    if file.is_some() {
                        "application/zip"
                    } else {
                        "text/plain"
                    },
                );
                201
            }
            _ => 200,
        };
        let response = if let Some(file) = file {
            self.agent.run(request.body(file).map_err(|_| BAD_ADDRESS)?)
        } else if method == "GET" {
            self.agent.run(request.body(()).map_err(|_| BAD_ADDRESS)?)
        } else {
            self.agent.run(request.body(body).map_err(|_| BAD_ADDRESS)?)
        }
        .map_err(network_error)?;
        let status = response.status().as_u16();
        if status != expected {
            return Err(status_error(status));
        }
        Ok(response.into_body())
    }
    fn small(&self, method: &str, name: &str, body: &[u8], limit: u64) -> Result<Vec<u8>> {
        self.request(method, name, body, None)?
            .with_config()
            .limit(limit)
            .read_to_vec()
            .map_err(network_error)
    }

    // One compare-and-swap head. Content blocks are immutable, including across retries.
    fn delta_request(
        &self,
        name: &str,
        write: Option<(&[u8], Option<&str>)>,
        limit: u64,
    ) -> Result<(u16, Option<String>, Vec<u8>)> {
        let mut req = Request::builder()
            .uri(format!("{}{name}", self.folder))
            .header("Authorization", self.auth.clone())
            .header("Cache-Control", "no-cache")
            .header("Accept-Encoding", "identity");
        let res = if let Some((bytes, tag)) = write {
            req = if let Some(tag) = tag {
                req.header("If-Match", tag)
            } else {
                req.header("If-None-Match", "*")
            };
            self.agent.run(
                req.method("PUT")
                    .header("Content-Type", "application/octet-stream")
                    .body(bytes)
                    .map_err(|_| BAD_ADDRESS)?,
            )
        } else {
            self.agent
                .run(req.method("GET").body(()).map_err(|_| BAD_ADDRESS)?)
        }
        .map_err(network_error)?;
        let status = res.status().as_u16();
        // A missing object and a lost conditional write have protocol-specific
        // meanings. Never turn other server errors into a checksum mismatch.
        if !matches!(
            (write.is_some(), status),
            (false, 200 | 404) | (true, 200 | 201 | 204 | 412)
        ) {
            return Err(status_error(status));
        }
        let etag = res
            .headers()
            .get("ETag")
            .and_then(|s| s.to_str().ok())
            .filter(|s| {
                s.starts_with('"')
                    && s.ends_with('"')
                    && s.len() < 512
                    && !s[1..].trim_end_matches('"').contains('"')
            })
            .map(String::from);
        let data = if write.is_none() && status == 200 {
            res.into_body()
                .with_config()
                .limit(limit)
                .read_to_vec()
                .map_err(network_error)?
        } else {
            vec![]
        };
        Ok((status, etag, data))
    }
    pub fn list(&self) -> Result<Vec<String>> {
        let bytes = self.small("PROPFIND", "", PROPS, 2 * 1024 * 1024)?;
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
                .and_then(|name| name.strip_suffix(".sha256"))
            else {
                continue;
            };
            if valid_id(id) {
                versions.insert(id.to_owned());
            }
        }
        Ok(versions.into_iter().rev().collect())
    }

    pub fn checksum(&self, id: &str) -> Result<String> {
        if !valid_id(id) {
            return Err(BAD_DATA.into());
        }
        let value = String::from_utf8(self.small("GET", &format!("{id}.sha256"), &[], 128)?)
            .map_err(|_| BAD_DATA)?;
        if value.len() != 64 || !value.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(BAD_DATA.into());
        }
        Ok(value)
    }
    pub fn upload(&self, path: &Path) -> Result<(String, String)> {
        let hash = file_hash(path)?;
        let id = version_id()?;
        let payload = format!("{id}.zip");
        self.request(
            "PUT",
            &payload,
            &[],
            Some(File::open(path).map_err(|_| BAD_DATA)?),
        )?;
        let mut remote = self.request("GET", &payload, &[], None)?;
        if digest(remote.as_reader())? != hash {
            return Err(BAD_DATA.into());
        }
        self.request("PUT", &format!("{id}.sha256"), hash.as_bytes(), None)?;
        if self.checksum(&id)? != hash {
            return Err(BAD_DATA.into());
        }
        Ok((id, hash))
    }
    pub fn download(&self, id: &str, path: &Path) -> Result<String> {
        let expected = self.checksum(id)?;
        let mut response = self.request("GET", &format!("{id}.zip"), &[], None)?;
        let mut out = File::create_new(path).map_err(|_| "无法创建下载文件")?;
        let bytes = io::copy(&mut response.as_reader().take(LIMIT + 1), &mut out)
            .map_err(|_| "下载中断或磁盘空间不足")?;
        drop(out);
        if bytes > LIMIT || file_hash(path)? != expected {
            return Err(BAD_DATA.into());
        }
        Ok(expected)
    }
}
fn digest(input: impl Read) -> Result<String> {
    let mut h = Sha256::new();
    let mut input = input.take(LIMIT + 1);
    let mut buf = [0; 65536];
    let mut bytes = 0;
    loop {
        let n = input.read(&mut buf).map_err(|_| BAD_DATA)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
        bytes += n as u64;
    }
    if !(1..=LIMIT).contains(&bytes) {
        return Err(BAD_DATA.into());
    }
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}
pub fn file_hash(path: &Path) -> Result<String> {
    digest(File::open(path).map_err(|_| BAD_DATA)?)
}

#[cfg(test)]
mod tests;
