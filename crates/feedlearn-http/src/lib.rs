//! Feed refresh never sends library text or state. Only an explicitly requested
//! WebDAV backup uses the separate authenticated client.
pub mod dav;
pub mod release;
use feedlearn_core::feeds::{MAX_BYTES, Request, Response, feed_url, parse_with_rules};
use std::time::Duration;

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .https_only(true)
        .http_status_as_error(false)
        .max_redirects(0)
        .timeout_global(Some(Duration::from_secs(18)))
        .timeout_connect(Some(Duration::from_secs(6)))
        .user_agent("FeedLearn/0.4")
        .build()
        .into()
}

pub fn fetch(req: &Request) -> Result<Response, String> {
    let url = feed_url(&req.url).map_err(|e| e.to_string())?;
    exchange(&agent(), url.as_str(), req)
}

/// A single user-requested image. Every hop gets a fresh, credential-free GET.
pub fn picture(src: &str) -> Result<Vec<u8>, String> {
    let url = feed_url(src).map_err(|_| "仅支持无凭据的 HTTPS 图片")?;
    use ureq::unversioned::transport::DefaultConnector;
    let config = ureq::Agent::config_builder()
        .https_only(true)
        .http_status_as_error(false)
        .max_redirects(0)
        .timeout_global(Some(Duration::from_secs(18)))
        .timeout_connect(Some(Duration::from_secs(6)))
        .proxy(None)
        .build();
    let client = ureq::Agent::with_parts(config, DefaultConnector::default(), PublicResolver);
    picture_request(&client, url.as_str())
}

#[derive(Debug)]
struct PublicResolver;
use ureq::unversioned::resolver::{DefaultResolver, ResolvedSocketAddrs, Resolver};
impl Resolver for PublicResolver {
    fn resolve(
        &self,
        uri: &ureq::http::Uri,
        config: &ureq::config::Config,
        timeout: ureq::unversioned::transport::NextTimeout,
    ) -> Result<ResolvedSocketAddrs, ureq::Error> {
        let addresses = DefaultResolver::default().resolve(uri, config, timeout)?;
        if addresses.iter().any(|a| {
            let ip = a.ip().to_canonical();
            !public(ip) && !virtual_dns_route(uri, ip)
        }) {
            return Err(ureq::Error::HostNotFound);
        }
        Ok(addresses)
    }
}
// Fake-IP TUNs map DNS names to benchmark addresses. Only accept that mapping
// when the OS selects a source on the virtual network. No UDP packet is sent.
fn virtual_dns_route(uri: &ureq::http::Uri, ip: std::net::IpAddr) -> bool {
    use std::net::{IpAddr, SocketAddr, UdpSocket};
    let IpAddr::V4(dest) = ip else { return false };
    let [198, second @ (18 | 19), _, _] = dest.octets() else {
        return false;
    };
    let Some(host) = uri.host() else { return false };
    if uri.scheme_str() != Some("https")
        || uri.port_u16().unwrap_or(443) != 443
        || !host.contains('.')
        || host.parse::<IpAddr>().is_ok()
        || host.ends_with(".local")
    {
        return false;
    }
    UdpSocket::bind("0.0.0.0:0")
        .and_then(|socket| {
            socket.connect(SocketAddr::new(ip, 443))?;
            socket.local_addr()
        })
        .is_ok_and(|local| {
            local.ip() != ip
                && matches!(local.ip(),IpAddr::V4(src) if src.octets()[..2]==[198, second])
        })
}
fn public(ip: std::net::IpAddr) -> bool {
    use std::net::IpAddr::*;
    match ip {
        V4(ip) => {
            !ip.is_private()
                && !ip.is_loopback()
                && !ip.is_link_local()
                && !ip.is_documentation()
                && !matches!(
                    ip.octets(),
                    [0 | 224..=255, ..] | [100, 64..=127, ..] | [198, 18..=19, ..] | [192, 0, 0, _]
                )
        }
        V6(ip) => {
            matches!(ip.segments()[0], 0x2000..=0x3fff)
                && !matches!(ip.segments(), [0x2001, 0 | 0xdb8, ..] | [0x2002, ..])
        }
    }
}
fn picture_request(agent: &ureq::Agent, url: &str) -> Result<Vec<u8>, String> {
    let mut current = url.to_owned();
    let mut visited = std::collections::HashSet::new();
    for _ in 0..=4 {
        if !visited.insert(current.clone()) {
            break;
        }
        let mut response = agent
            .get(&current)
            .header("Accept", "image/png,image/jpeg,image/webp,image/gif")
            .call()
            .map_err(|_| "无法加载网络图片")?;
        if matches!(response.status().as_u16(), 301 | 302 | 303 | 307 | 308) {
            let next = response
                .headers()
                .get("location")
                .and_then(|v| v.to_str().ok())
                .ok_or("无效的图片跳转地址")?;
            current = image_destination(&current, next)?;
            continue;
        }
        if response.status().as_u16() != 200 {
            return Err("无法加载网络图片".into());
        }
        return response
            .body_mut()
            .with_config()
            .limit(feedlearn_core::pictures::MAX_BYTES as u64)
            .read_to_vec()
            .map_err(|_| "图片读取失败或超过 8 MiB".into());
    }
    Err("图片跳转过多或循环跳转".into())
}

fn image_destination(current: &str, next: &str) -> Result<String, String> {
    let invalid = "无效的图片跳转地址";
    let base = feed_url(current).map_err(|_| invalid)?;
    let dest = base.join(next).map_err(|_| invalid)?;
    let checked = feed_url(dest.as_str()).map_err(|_| invalid)?;
    if let Some(url::Host::Ipv4(ip)) = checked.host()
        && !public(ip.into())
    {
        return Err(invalid.into());
    }
    if let Some(url::Host::Ipv6(ip)) = checked.host()
        && !public(ip.to_canonical())
    {
        return Err(invalid.into());
    }
    Ok(checked.into())
}

fn message(error: ureq::Error) -> String {
    match error {
        ureq::Error::BodyExceedsLimit(_) => "订阅超过 2 MiB 限制",
        ureq::Error::Timeout(_) => "连接超时，请稍后重试",
        _ => "无法读取订阅，请检查网络、证书或地址",
    }
    .to_owned()
}

fn exchange(agent: &ureq::Agent, address: &str, req: &Request) -> Result<Response, String> {
    let mut call = agent.get(address).header(
        "Accept",
        "application/rss+xml, application/atom+xml, application/xml, text/xml",
    );
    if let Some(v) = &req.etag {
        call = call.header("If-None-Match", v);
    }
    if let Some(v) = &req.modified {
        call = call.header("If-Modified-Since", v);
    }
    let mut result = call.call().map_err(message)?;
    match result.status().as_u16() {
        200 => {}
        304 if req.etag.is_some() || req.modified.is_some() => return Ok(Response::Unchanged),
        301 | 302 | 303 | 307 | 308 => return Err("地址已重定向，请使用最终 HTTPS 订阅地址".into()),
        status => return Err(format!("服务器返回 HTTP {status}")),
    }
    let header = |key: &str| {
        result
            .headers()
            .get(key)
            .and_then(|v| v.to_str().ok())
            .filter(|s| !s.is_empty() && s.len() <= 1024)
            .map(str::to_owned)
    };
    let etag = header("etag");
    let modified = header("last-modified");
    let bytes = result
        .body_mut()
        .with_config()
        .limit(MAX_BYTES as u64)
        .read_to_vec()
        .map_err(message)?;
    let feed = parse_with_rules(&bytes, &req.url, &req.rules.clone().unwrap_or_default())
        .map_err(|e| e.to_string())?;
    Ok(Response::Fresh {
        feed,
        etag,
        modified,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use feedlearn_core::Library;
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
        thread,
    };

    #[test]
    fn image_redirects_revalidate_https_and_keep_signed_queries() {
        let base = "https://example.org/a?private=yes";
        assert_eq!(
            image_destination(base, "//cdn.example.org/b.jpg?sig=v#x").unwrap(),
            "https://cdn.example.org/b.jpg?sig=v"
        );
        assert_eq!(
            image_destination(base, "../file").unwrap(),
            "https://example.org/file"
        );
        for dest in [
            "http://example.org/a",
            "https://user:pass@example.org/",
            "https://127.1/",
            "https://[::1]/",
            "https://198.18.0.35/a",
            "file:///x",
        ] {
            assert!(image_destination(base, dest).is_err());
        }
    }

    #[test]
    fn image_load_is_independent_of_credentials_and_never_follows_http_redirects() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}/image.png", server.local_addr().unwrap());
        let handle = thread::spawn(move || {
            for response in ["200 OK", "302 Found"] {
                let (mut socket, _) = server.accept().unwrap();
                let mut reader = BufReader::new(&socket);
                loop {
                    let mut header = String::new();
                    assert!(reader.read_line(&mut header).unwrap() > 0);
                    if header == "\r\n" {
                        break;
                    }
                    let name = header.to_ascii_lowercase();
                    assert!(
                        !["referer:", "cookie:", "authorization:"]
                            .iter()
                            .any(|p| name.starts_with(p))
                    );
                }
                write!(socket, "HTTP/1.1 {response}\r\nContent-Length: 4\r\nLocation: /other\r\nConnection: close\r\n\r\ndata").unwrap();
            }
        });
        let client: ureq::Agent = ureq::Agent::config_builder()
            .max_redirects(0)
            .build()
            .into();
        assert_eq!(picture_request(&client, &address).unwrap(), b"data");
        assert!(picture_request(&client, &address).is_err());
        handle.join().unwrap();
    }

    #[test]
    fn reject_non_https_and_credentialed_images_before_requests() {
        for src in [
            "http://example.org/x.png",
            "file:///test",
            "https://user@example.org/image",
        ] {
            assert!(picture(src).is_err());
        }
    }

    #[test]
    fn conditional_get_and_failed_responses_keep_offline_data() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}/feed", server.local_addr().unwrap());
        let handle = thread::spawn(move || {
            let xml = "<rss><channel><title>News</title><item><guid>a</guid><title>Entry</title><description>offline</description></item></channel></rss>";
            for (i, status) in [
                "200 OK",
                "304 Not Modified",
                "503 Unavailable",
                "200 OK",
                "302 Found",
            ]
            .iter()
            .enumerate()
            {
                let (mut socket, _) = server.accept().unwrap();
                let mut headers = String::new();
                for line in BufReader::new(&socket).lines() {
                    let line = line.unwrap();
                    if line.is_empty() {
                        break;
                    }
                    headers.push_str(&line.to_ascii_lowercase());
                }
                assert!(!headers.contains("authorization:"));
                assert_eq!(headers.contains("if-none-match: \"v1\""), i > 0);
                assert_eq!(
                    headers.contains("if-modified-since: wed, 21 oct 2015 07:28:00 gmt"),
                    i > 0
                );
                let body = match i {
                    0 => xml,
                    3 => "<html>error</html>",
                    _ => "",
                };
                write!(socket,"HTTP/1.1 {status}\r\nETag: \"v1\"\r\nLast-Modified: Wed, 21 Oct 2015 07:28:00 GMT\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",body.len()).unwrap();
            }
        });
        let mut db = Library::open(":memory:").unwrap();
        let id = db.subscribe("https://example.org/feed").unwrap();
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .proxy(None)
            .max_redirects(0)
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs(4)))
            .build()
            .into();
        for i in 0..5 {
            let req = db.refresh_requests(Some(id)).unwrap().pop().unwrap();
            let response = exchange(&agent, &address, &req);
            assert_eq!(response.is_err(), i >= 2);
            assert_eq!(
                db.apply_refresh(&req, response).unwrap(),
                usize::from(i == 0)
            );
            let source = &db.subscriptions().unwrap()[0];
            assert_eq!(source.count, 1);
            assert_eq!(source.error.is_some(), i >= 2);
            assert_eq!(
                db.detail(db.stream_ids(false).unwrap()[0]).unwrap(),
                "offline"
            );
        }
        handle.join().unwrap();
    }
}
