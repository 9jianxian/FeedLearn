use super::*;
use feedlearn_core::Library;
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    thread,
};

type Files = HashMap<String, Vec<u8>>;

// Only the test transport may use a loopback HTTP endpoint.
fn server(
    steps: usize,
    fail: Option<(usize, u16)>,
    corrupt: Option<usize>,
) -> (Client, thread::JoinHandle<Files>) {
    let socket = TcpListener::bind("127.0.0.1:0").unwrap();
    let mut client = Client::new("https://example.org/dav", "test", "fake").unwrap();
    client.folder = Url::parse(&format!("http://{}/dav/", socket.local_addr().unwrap())).unwrap();
    client.agent = ureq::Agent::config_builder()
        .proxy(None)
        .allow_non_standard_methods(true)
        .max_redirects(0)
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(3)))
        .build()
        .into();
    let task = thread::spawn(move || {
        let mut files = Files::new();
        for i in 0..steps {
            let (mut stream, _) = socket.accept().unwrap();
            let mut input = BufReader::new(&stream);
            let mut line = String::new();
            input.read_line(&mut line).unwrap();
            let mut parts = line.split_whitespace();
            let method = parts.next().unwrap();
            let name = parts.next().unwrap().strip_prefix("/dav/").unwrap();
            let mut headers = HashMap::new();
            loop {
                let mut header = String::new();
                input.read_line(&mut header).unwrap();
                if header.trim().is_empty() {
                    break;
                }
                let (key, val) = header.trim().split_once(':').unwrap();
                headers.insert(key.to_ascii_lowercase(), val.trim().to_owned());
            }
            assert_eq!(headers["authorization"], "Basic dGVzdDpmYWtl");
            let mut body = vec![
                0;
                headers
                    .get("content-length")
                    .map(|s| s.parse().unwrap())
                    .unwrap_or(0)
            ];
            input.read_exact(&mut body).unwrap();
            if method == "PUT" {
                assert_eq!(headers["if-none-match"], "*");
            }
            // Close the connection without a response to simulate a broken transport.
            if fail == Some((i, 0)) {
                continue;
            }
            let (status, mut reply) = if let Some((_, status)) = fail.filter(|(n, _)| *n == i) {
                (status, b"private server response".to_vec())
            } else {
                match method {
                    "PUT" => {
                        assert!(files.insert(name.into(), body).is_none());
                        (201, vec![])
                    }
                    "GET" => (200, files.get(name).unwrap().clone()),
                    "PROPFIND" => {
                        assert_eq!(name, "");
                        assert_eq!(headers["depth"], "1");
                        assert_eq!(body, PROPS);
                        let mut xml = String::from("<d:multistatus xmlns:d=\"DAV:\">");
                        for key in files.keys() {
                            xml.push_str(&format!(
                                "<d:response><d:href>/dav/{key}</d:href></d:response>"
                            ));
                        }
                        xml.push_str("<d:response><d:href>https://elsewhere.invalid/dav/feedlearn-v1-1700000000000-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.meta.json</d:href></d:response></d:multistatus>");
                        (207, xml.into_bytes())
                    }
                    _ => panic!("unexpected operation"),
                }
            };
            if Some(i) == corrupt {
                reply[0] ^= 1;
            }
            write!(stream,"HTTP/1.1 {status} Status\r\nConnection: close\r\nLocation: https://elsewhere.invalid/\r\nContent-Length: {}\r\n\r\n",reply.len()).unwrap();
            stream.write_all(&reply).unwrap();
        }
        files
    });
    (client, task)
}

#[test]
fn roundtrip_lists_versions_and_validates_download_before_preview() {
    let (client, task) = server(7, None, None);
    let mut source = Library::open(":memory:").unwrap();
    source.import("资料.txt", "正文", 0).unwrap();
    let bytes = source.export_json().unwrap();
    let id = client.upload(&bytes).unwrap();
    assert_eq!(client.list().unwrap(), std::slice::from_ref(&id));
    let downloaded = client.download(&id).unwrap();
    assert_eq!(downloaded, bytes);
    let target = Library::open(":memory:").unwrap();
    assert_eq!(
        target.preview_json(&downloaded).unwrap().preview.documents,
        2
    );
    assert_eq!(task.join().unwrap().len(), 2);
}

#[test]
fn failed_verification_never_publishes_and_previous_version_survives() {
    let (client, task) = server(7, None, Some(5));
    let first = client.upload(b"old").unwrap();
    assert!(client.upload(b"new").is_err());
    assert_eq!(client.list().unwrap(), [first]);
    assert_eq!(task.join().unwrap().len(), 3);
}

#[test]
fn download_rejects_modified_manifest_and_payload() {
    for step in [4, 5] {
        let (client, task) = server(step + 1, None, Some(step));
        let id = client.upload(b"backup").unwrap();
        assert!(client.download(&id).is_err());
        task.join().unwrap();
    }
}

#[test]
fn refused_creation_redirect_or_failure_never_succeeds_or_leaks_response() {
    for (index, status) in [
        (0, 401),
        (0, 302),
        (0, 412),
        (0, 204),
        (1, 404),
        (2, 507),
        (3, 503),
    ] {
        let (client, task) = server(index + 1, Some((index, status)), None);
        let error = client.upload(b"private").unwrap_err();
        assert!(!error.contains("private") && !error.contains("fake"));
        task.join().unwrap();
    }
}

#[test]
fn strict_destination_and_version_checks() {
    for bad in [
        "http://example.org",
        "https://test@host/",
        "https://host/dav?k=1",
        "https://host/#foo",
    ] {
        assert!(Client::new(bad, "user", "fake").is_err());
    }
    assert!(Client::new("https://example.org/", "bad:name", "secret").is_err());
    let client = Client::new("https://example.org/dav/文档", "test", "fake").unwrap();
    assert_eq!(
        client.folder.as_str(),
        "https://example.org/dav/%E6%96%87%E6%A1%A3/"
    );
    assert!(client.download("../../bad").is_err());
    assert!(client.upload(&[]).is_err());
}

#[test]
fn interruption_before_publication_preserves_the_local_and_last_published_copy() {
    let (client, task) = server(9, Some((5, 0)), None);
    let mut db = Library::open(":memory:").unwrap();
    let prior = db.export_json().unwrap();
    let id = client.upload(&prior).unwrap();
    db.import("new.txt", "local change", 0).unwrap();
    let current = db.export_json().unwrap();
    assert!(client.upload(&current).is_err());
    assert_eq!(client.list().unwrap(), std::slice::from_ref(&id));
    assert_eq!(client.download(&id).unwrap(), prior);
    assert_eq!(db.export_json().unwrap(), current);
    task.join().unwrap();
}
