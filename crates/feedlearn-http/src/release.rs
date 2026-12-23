//! Fetch public metadata without a WebDAV session or library identifiers.
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::time::Duration;
use url::Url;
const API: &str = "https://api.github.com/repos/9jianxian/FeedLearn/releases/latest";
const REPO: &str = "https://github.com/9jianxian/FeedLearn/releases/download/";
const BAD: &str = "更新信息或安装包校验失败";
const LIMIT: u64 = 160 * 1024 * 1024;
type Result<T> = std::result::Result<T, String>;
#[derive(Deserialize)]
struct Release {
    body: Option<String>,
    tag_name: String,
    prerelease: bool,
    draft: bool,
    assets: Vec<Asset>,
}
#[derive(Deserialize)]
struct Asset {
    name: String,
    digest: Option<String>,
    size: u64,
    browser_download_url: String,
}
pub struct Update {
    pub notes: String,
    pub version: String,
    pub digest: String,
    pub size: u64,
    url: String,
}
fn version(s: &str) -> Option<[u32; 3]> {
    let parts = s
        .split('.')
        .map(|n| {
            if !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()) {
                n.parse().ok()
            } else {
                None
            }
        })
        .collect::<Option<Vec<_>>>()?;
    parts.try_into().ok()
}
fn select(release: Release, current: &str, android: bool) -> Result<Option<Update>> {
    let tag = &release.tag_name;
    let next = tag.strip_prefix('v').unwrap_or(tag);
    if release.prerelease
        || release.draft
        || version(next).ok_or(BAD)? <= version(current).ok_or(BAD)?
    {
        return Ok(None);
    }
    for item in release.assets {
        let matches = if android {
            item.name == "FeedLearn.apk" || item.name == format!("FeedLearn-{next}-android.apk")
        } else {
            item.name == format!("FeedLearn-{next}-windows-setup.exe")
        };
        if !matches {
            continue;
        }
        let digest = item
            .digest
            .as_deref()
            .and_then(|s| s.strip_prefix("sha256:"))
            .ok_or(BAD)?;
        if digest.len() != 64
            || !digest.bytes().all(|b| b.is_ascii_hexdigit())
            || item.size == 0
            || item.size > LIMIT
            || item.browser_download_url != format!("{REPO}{tag}/{}", item.name)
        {
            return Err(BAD.into());
        }
        return Ok(Some(Update {
            version: next.into(),
            notes: release
                .body
                .unwrap_or_default()
                .chars()
                .take(2400)
                .collect(),
            digest: digest.to_ascii_lowercase(),
            size: item.size,
            url: item.browser_download_url,
        }));
    }
    Err("新版本尚未提供本平台的安装包".into())
}
fn get(url: &str, limit: u64, progress: impl Fn(u64)) -> Result<Option<Vec<u8>>> {
    let client = ureq::Agent::config_builder()
        .https_only(true)
        .max_redirects(0)
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(180)))
        .user_agent("FeedLearn-update")
        .build()
        .new_agent();
    let mut url = Url::parse(url).map_err(|_| BAD)?;
    for _ in 0..4 {
        let response = client
            .get(url.as_str())
            .call()
            .map_err(|_| "无法连接 GitHub，请检查网络")?;
        match response.status().as_u16() {
            404 if url.as_str() == API => return Ok(None),
            200 => {
                use std::io::Read;
                let mut body = response.into_body();
                let mut stream = body.as_reader().take(limit + 1);
                let mut data = Vec::new();
                let mut block = [0; 32768];
                loop {
                    let n = stream.read(&mut block).map_err(|_| BAD)?;
                    if n == 0 {
                        break;
                    }
                    data.extend_from_slice(&block[..n]);
                    if data.len() as u64 > limit {
                        return Err(BAD.into());
                    }
                    progress(data.len() as u64);
                }
                return Ok(Some(data));
            }
            301 | 302 | 303 | 307 | 308 => {
                let next = response
                    .headers()
                    .get("Location")
                    .and_then(|h| h.to_str().ok())
                    .ok_or(BAD)?;
                url = url.join(next).map_err(|_| BAD)?;
                if url.scheme() != "https"
                    || !url.username().is_empty()
                    || url.password().is_some()
                    || url.port().is_some()
                    || !matches!(
                        url.host_str(),
                        Some(
                            "github.com"
                                | "release-assets.githubusercontent.com"
                                | "objects.githubusercontent.com"
                        )
                    )
                {
                    return Err(BAD.into());
                }
            }
            status => return Err(format!("GitHub · HTTP {status}")),
        }
    }
    Err(BAD.into())
}
pub fn latest(current: &str, android: bool) -> Result<Option<Update>> {
    let Some(raw) = get(API, 2 * 1024 * 1024, |_| {})? else {
        return Err("未找到公开发布的正式版本".into());
    };
    select(
        serde_json::from_slice(&raw).map_err(|_| BAD)?,
        current,
        android,
    )
}
impl Update {
    fn verify(&self, data: &[u8]) -> Result<()> {
        let hash: String = Sha256::digest(data)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        if data.len() as u64 != self.size || hash != self.digest {
            return Err(BAD.into());
        }
        Ok(())
    }
    pub fn download(&self) -> Result<Vec<u8>> {
        self.download_with(|_| {})
    }
    pub fn download_with(&self, progress: impl Fn(u64)) -> Result<Vec<u8>> {
        let data = get(&self.url, self.size, progress)?.ok_or(BAD)?;
        self.verify(&data)?;
        Ok(data)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn platform_channel_and_digest_are_mandatory() {
        let make = || Release {
            tag_name: "v0.20.1".into(),
            body: Some("Notes".into()),
            draft: false,
            prerelease: false,
            assets: vec![Asset {
                name: "FeedLearn.apk".into(),
                size: 3,
                digest: Some(
                    "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
                        .into(),
                ),
                browser_download_url: format!("{REPO}v0.20.1/FeedLearn.apk"),
            }],
        };
        let asset = select(make(), "0.9.0", true).unwrap().unwrap();
        assert_eq!(asset.notes, "Notes");
        asset.verify(b"abc").unwrap();
        assert!(asset.verify(b"abd").is_err());
        assert!(select(make(), "0.20.1", true).unwrap().is_none());
        assert!(select(make(), "0.16.1", false).is_err());
        let mut bad = make();
        bad.assets[0].browser_download_url = "https://example.org/FeedLearn.apk".into();
        assert!(select(bad, "0.18.0", true).is_err());
        let mut bad = make();
        bad.assets[0].digest = None;
        assert!(select(bad, "0.18.0", true).is_err());
    }
}
