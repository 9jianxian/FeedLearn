//! Manual garbage collection requires an exclusive collection lock and a fenced manifest.
//! A client that started before maintenance must fail its stale If-Match after we unlock.
use super::{BLOCK, Client, HEAD, MAX_HEAD, Manifest, Store, hash, valid};
use crate::dav::{BAD_DATA, PROPS, Result, network_error};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use ureq::http::Request;
const UNSUPPORTED: &str = "清理需要支持独占锁和强 ETag 的 WebDAV 目录";
const PAUSED: &str = "清理中断，请稍后重新执行清理以恢复同步";
const LOCK:&[u8]=br#"<?xml version="1.0" encoding="utf-8"?><d:lockinfo xmlns:d="DAV:"><d:lockscope><d:exclusive/></d:lockscope><d:locktype><d:write/></d:locktype></d:lockinfo>"#;
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Maintenance {
    feedlearn_gc_v1: Manifest,
}

fn candidates(root: &url::Url, listing: &[u8], head: &Manifest) -> Result<Vec<String>> {
    let xml = roxmltree::Document::parse(std::str::from_utf8(listing).map_err(|_| BAD_DATA)?)
        .map_err(|_| BAD_DATA)?;
    let live: HashSet<_> = head.blocks.iter().map(String::as_str).collect();
    let mut ids = std::collections::BTreeSet::new();
    let top = xml.root_element();
    if !top.has_tag_name(("DAV:", "multistatus")) {
        return Err(BAD_DATA.into());
    }
    for response in top
        .children()
        .filter(|n| n.has_tag_name(("DAV:", "response")))
    {
        if response
            .descendants()
            .any(|n| n.has_tag_name(("DAV:", "collection")))
        {
            continue;
        }
        let Some(href) = response
            .children()
            .find(|n| n.has_tag_name(("DAV:", "href")))
            .and_then(|n| n.text())
        else {
            continue;
        };
        let Ok(url) = root.join(href) else { continue };
        let Some(id) = url
            .as_str()
            .strip_prefix(root.as_str())
            .and_then(|v| v.strip_prefix("feedlearn-block-"))
        else {
            continue;
        };
        if valid(id) && !id.bytes().any(|c| c.is_ascii_uppercase()) && !live.contains(id) {
            ids.insert(id.to_owned());
        }
    }
    Ok(ids.into_iter().take(100).collect())
}

impl Client {
    fn cleanup_request(&self, method: &str, name: &str) -> ureq::http::request::Builder {
        Request::builder()
            .method(method)
            .uri(format!("{}{name}", self.folder))
            .header("Authorization", self.auth.clone())
            .header("Cache-Control", "no-cache")
    }
    fn replace_head(&self, token: &str, etag: &str, bytes: &[u8]) -> Result<String> {
        let request = self
            .cleanup_request("PUT", HEAD)
            .header("If", format!("({token})"))
            .header("If-Match", etag)
            .header("Content-Type", "application/octet-stream")
            .body(bytes)
            .map_err(|_| UNSUPPORTED)?;
        if !self
            .agent
            .run(request)
            .map_err(network_error)?
            .status()
            .is_success()
        {
            return Err(UNSUPPORTED.into());
        }
        let (s, tag, data) = self.delta_request(HEAD, None, MAX_HEAD + 256)?;
        tag.filter(|v| s == 200 && v != etag && data == bytes)
            .ok_or(PAUSED.into())
    }
    fn cleanup_locked(&self, token: &str) -> Result<usize> {
        let (s, tag, data) = self.delta_request(HEAD, None, MAX_HEAD + 256)?;
        let etag = tag.filter(|_| s == 200).ok_or(UNSUPPORTED)?;
        let (m, paused) = if let Ok(m) = serde_json::from_slice::<Manifest>(&data) {
            (m, false)
        } else {
            (
                serde_json::from_slice::<Maintenance>(&data)
                    .map_err(|_| BAD_DATA)?
                    .feedlearn_gc_v1,
                true,
            )
        };
        m.validate()?;
        let mut published = serde_json::to_vec(&m).map_err(|_| BAD_DATA)?;
        // A fresh representation changes content-based ETags even after an interrupted sweep.
        let mut nonce = [0u8; 16];
        getrandom::fill(&mut nonce).map_err(|_| UNSUPPORTED)?;
        for byte in nonce {
            for bit in 0..8 {
                published.push(if byte & (1 << bit) == 0 { b' ' } else { b'\t' });
            }
        }
        if published.len() as u64 > MAX_HEAD {
            return Err(UNSUPPORTED.into());
        }
        if paused {
            self.replace_head(token, &etag, &published)?;
            return Ok(0);
        }
        // A damaged live snapshot must not be used as the sole source of liveness.
        let mut all = sha2::Sha256::new();
        use sha2::Digest;
        for (i, id) in m.blocks.iter().enumerate() {
            let bytes = self.get(id)?;
            if bytes.len() as u64 != (m.size - i as u64 * BLOCK as u64).min(BLOCK as u64) {
                return Err(BAD_DATA.into());
            }
            all.update(&bytes);
        }
        if all
            .finalize()
            .iter()
            .map(|v| format!("{v:02x}"))
            .collect::<String>()
            != m.hash
        {
            return Err(BAD_DATA.into());
        }
        let ids = candidates(
            &self.folder,
            &self.small("PROPFIND", "", PROPS, 2 * 1024 * 1024)?,
            &m,
        )?;
        if ids.is_empty() {
            return Ok(0);
        }
        let marker =
            serde_json::to_vec(&Maintenance { feedlearn_gc_v1: m }).map_err(|_| BAD_DATA)?;
        let lease = self.replace_head(token, &etag, &marker)?;
        let result = (|| -> Result<usize> {
            let mut removed = 0;
            for id in ids {
                let name = format!("feedlearn-block-{id}");
                let (s, tag, bytes) = self.delta_request(&name, None, BLOCK as u64)?;
                let Some(tag) = tag.filter(|_| s == 200 && hash(&bytes) == id) else {
                    continue;
                };
                let request = self
                    .cleanup_request("DELETE", &name)
                    .header("If", format!("({token})"))
                    .header("If-Match", tag)
                    .body(())
                    .map_err(|_| UNSUPPORTED)?;
                let response = self.agent.run(request).map_err(network_error)?;
                if !matches!(response.status().as_u16(), 200 | 204) {
                    return Err(UNSUPPORTED.into());
                }
                removed += 1;
            }
            Ok(removed)
        })();
        self.replace_head(token, &lease, &published)
            .map_err(|_| PAUSED)?;
        result
    }
    pub fn cleanup_delta(&self) -> Result<usize> {
        let lock = self
            .cleanup_request("LOCK", "")
            .header("Depth", "infinity")
            .header("Timeout", "Second-600")
            .header("Content-Type", "application/xml; charset=utf-8")
            .body(LOCK)
            .map_err(|_| UNSUPPORTED)?;
        let response = self.agent.run(lock).map_err(network_error)?;
        if response.status().as_u16() != 200 {
            return Err(UNSUPPORTED.into());
        }
        let token = response
            .headers()
            .get("Lock-Token")
            .and_then(|v| v.to_str().ok())
            .filter(|v| {
                v.len() > 4
                    && v.len() < 512
                    && v.starts_with('<')
                    && v.ends_with('>')
                    && v[1..v.len() - 1]
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || b":-._/".contains(&c))
            })
            .ok_or(UNSUPPORTED)?
            .to_owned();
        drop(response);
        let result = self.cleanup_locked(&token);
        let unlock = self
            .cleanup_request("UNLOCK", "")
            .header("Lock-Token", token)
            .body(())
            .map_err(|_| UNSUPPORTED)?;
        let released = self
            .agent
            .run(unlock)
            .is_ok_and(|r| r.status().as_u16() == 204);
        if result.is_ok() && !released {
            return Err("远端目录尚未解锁，请等待锁过期".into());
        }
        result
    }
}
#[test]
fn only_direct_unreferenced_immutable_blocks_are_candidates() {
    let root = url::Url::parse("https://local.test/dav/").unwrap();
    let live = hash(b"live");
    let old = hash(b"old");
    let other = hash(b"other");
    let m = Manifest {
        hash: live.clone(),
        size: 4,
        blocks: vec![live.clone()],
    };
    let mut xml = String::from("<d:multistatus xmlns:d=\"DAV:\">");
    for path in [
        format!("/dav/feedlearn-block-{old}"),
        format!("/dav/feedlearn-block-{live}"),
        format!("/dav/sub/feedlearn-block-{other}"),
        format!("https://other.test/dav/feedlearn-block-{other}"),
        format!("/dav/feedlearn-block-{other}.zip"),
        "/dav/feedlearn-delta-v1.json".into(),
    ] {
        xml.push_str(&format!("<d:response><d:href>{path}</d:href></d:response>"));
    }
    xml.push_str("</d:multistatus>");
    assert_eq!(candidates(&root, xml.as_bytes(), &m).unwrap(), vec![old]);
}
