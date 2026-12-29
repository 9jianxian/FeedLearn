use super::*;
use feedlearn_core::{Library, archive};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    thread,
};

type Files = HashMap<String, Vec<u8>>;

fn fixture(bytes: &[u8]) -> tempfile::TempPath {
    let path = tempfile::NamedTempFile::new().unwrap().into_temp_path();
    std::fs::write(&path, bytes).unwrap();
    path
}
fn download(client: &Client, id: &str) -> Result<Vec<u8>> {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("backup.zip");
    client.download(id, &file)?;
    Ok(std::fs::read(file).unwrap())
}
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
            let replace = name == "feedlearn-delta-v1.json" && files.contains_key(name);
            if method == "PUT" && replace {
                assert_eq!(headers["if-match"], "\"rev1\"");
            } else if method == "PUT" {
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
                        assert_eq!(files.insert(name.into(), body).is_some(), replace);
                        (201, vec![])
                    }
                    "GET" if name.starts_with("feedlearn-block-") && !files.contains_key(name) => {
                        (404, vec![])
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
                        xml.push_str("<d:response><d:href>https://elsewhere.invalid/dav/feedlearn-v2-1700000000000-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.sha256</d:href></d:response></d:multistatus>");
                        (207, xml.into_bytes())
                    }
                    _ => panic!("unexpected operation"),
                }
            };
            if Some(i) == corrupt {
                reply[0] ^= 1;
            }
            write!(stream,"HTTP/1.1 {status} Status\r\nConnection: close\r\nETag: \"rev1\"\r\nLocation: https://elsewhere.invalid/\r\nContent-Length: {}\r\n\r\n",reply.len()).unwrap();
            stream.write_all(&reply).unwrap();
        }
        files
    });
    (client, task)
}

#[test]
fn delta_reports_transport_storage_and_integrity_errors_separately() {
    use super::delta::{Manifest, Store};
    let path = fixture(b"one");
    let id = file_hash(&path).unwrap();
    let manifest = Manifest::build(&path).unwrap();
    let (client, task) = server(1, Some((0, 503)), None);
    let error = client.get(&id).unwrap_err();
    assert!(error.contains("503") && error.contains("重试"), "{error}");
    assert!(task.join().unwrap().is_empty());

    let (client, task) = server(1, Some((0, 507)), None);
    assert_eq!(
        client.publish(&manifest, None).unwrap_err(),
        "WebDAV 可用空间不足"
    );
    assert!(task.join().unwrap().is_empty());

    let (client, task) = server(1, Some((0, 403)), None);
    assert!(client.put(&id, b"one").unwrap_err().contains("授权失败"));
    assert!(task.join().unwrap().is_empty());

    let (client, task) = server(3, None, Some(2));
    assert_eq!(client.put(&id, b"one").unwrap_err(), BAD_DATA);
    assert_eq!(task.join().unwrap().len(), 1);
}

#[test]
fn delta_http_conditional_write_and_verified_block_download() {
    use super::delta::{self, Manifest, Store};
    let (client, task) = server(15, Some((0, 404)), None);
    assert!(client.head().unwrap().is_none());
    let first = fixture(b"one");
    let here = Manifest::build(&first).unwrap();
    assert_eq!(delta::upload(&client, &first, &here, None).unwrap(), 1);
    // A retried immutable block needs exactly one verification GET and no PUT.
    client
        .put(&crate::dav::file_hash(&first).unwrap(), b"one")
        .unwrap();
    let base = client.head().unwrap();
    let next = fixture(b"two");
    let manifest = Manifest::build(&next).unwrap();
    assert_eq!(
        delta::upload(&client, &next, &manifest, base.as_ref()).unwrap(),
        1
    );
    let remote = client.head().unwrap().unwrap().0;
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("out");
    assert_eq!(
        delta::download(&client, &first, &here, &remote, &dest).unwrap(),
        1
    );
    assert_eq!(std::fs::read(dest).unwrap(), b"two");
    assert_eq!(task.join().unwrap().len(), 3);
}

#[test]
fn portable_layout_position_and_flags_cross_http_after_offline_retry() {
    use super::delta::{self, Manifest, Store};
    let root = tempfile::tempdir().unwrap();
    let mut db = Library::open_profile(root.path(), &root.path().join("empty")).unwrap();
    db.import("sample.txt", "synthetic", 0).unwrap();
    let id = db.index().unwrap().cards[0].0;
    db.mark(id, feedlearn_core::Action::Later, true).unwrap();
    db.save_anchor(id, -33, 62).unwrap();
    db.record_review(id, 1, "2026-04-12", 100).unwrap();
    let plan = db.review_delays(id, 101).unwrap();
    db.record_review(id, 2, "2026-04-12", 101).unwrap();
    db.undo_review(id).unwrap();
    let layout = r#"{"paths":["Course"],"items":[["sample.txt","Course"]]}"#;
    db.save_layout(layout).unwrap();
    let zip = root.path().join("state.zip");
    archive::pack_incremental(&root.path().join("library"), &zip).unwrap();
    let manifest = Manifest::build(&zip).unwrap();
    let blocks = serde_json::to_value(&manifest).unwrap()["blocks"]
        .as_array()
        .unwrap()
        .len();
    // All blocks committed, first manifest write unavailable. Retry reuses verified blocks.
    let (client, task) = server(5 * blocks + 4, Some((3 * blocks, 503)), None);
    assert!(delta::upload(&client, &zip, &manifest, None).is_err());
    delta::upload(&client, &zip, &manifest, None).unwrap();
    let remote = client.head().unwrap().unwrap().0;
    let initial = fixture(b"empty");
    let dest = root.path().join("received.zip");
    delta::download(
        &client,
        &initial,
        &Manifest::build(&initial).unwrap(),
        &remote,
        &dest,
    )
    .unwrap();
    task.join().unwrap();
    let stage = tempfile::tempdir().unwrap();
    archive::unpack(&dest, stage.path()).unwrap();
    let copy = Library::open_selected(stage.path()).unwrap();
    assert_eq!(copy.anchor().unwrap(), Some((id, -33, 62)));
    assert_eq!(copy.review_delays(id, 101).unwrap(), plan);
    assert_eq!(copy.dashboard("2026-04-12", 101).unwrap().weak, 1);
    assert_eq!(copy.shelf_layout().unwrap().as_deref(), Some(layout));
    assert_eq!(copy.flag_dates().unwrap(), db.flag_dates().unwrap());
}

#[test]
fn roundtrip_lists_versions_and_validates_download_before_preview() {
    let (client, task) = server(7, None, None);
    let root = tempfile::tempdir().unwrap();
    let mut source = Library::open_profile(root.path(), &root.path().join("empty")).unwrap();
    source.import("资料.txt", "正文", 0).unwrap();
    let file = root.path().join("upload.zip");
    archive::pack(&root.path().join("library"), &file).unwrap();
    let (id, _) = client.upload(&file).unwrap();
    assert_eq!(client.list().unwrap(), std::slice::from_ref(&id));
    let copy = root.path().join("copy.zip");
    client.download(&id, &copy).unwrap();
    assert_eq!(std::fs::read(file).unwrap(), std::fs::read(&copy).unwrap());
    let out = tempfile::tempdir().unwrap();
    assert_eq!(archive::unpack(&copy, out.path()).unwrap(), [1, 1]);
    assert_eq!(
        Library::open_selected(out.path())
            .unwrap()
            .index()
            .unwrap()
            .cards
            .len(),
        7
    );
    assert_eq!(task.join().unwrap().len(), 2);
}

#[test]
fn failed_verification_never_publishes_and_previous_version_survives() {
    let (client, task) = server(7, None, Some(5));
    let (first, _) = client.upload(&fixture(b"old")).unwrap();
    assert!(client.upload(&fixture(b"new")).is_err());
    assert_eq!(client.list().unwrap(), [first]);
    assert_eq!(task.join().unwrap().len(), 3);
}

#[test]
fn download_rejects_modified_manifest_and_payload() {
    for step in [4, 5] {
        let (client, task) = server(step + 1, None, Some(step));
        let (id, _) = client.upload(&fixture(b"backup")).unwrap();
        assert!(download(&client, &id).is_err());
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
        let error = client.upload(&fixture(b"private")).unwrap_err();
        assert!(!error.contains("private") && !error.contains("fake"));
        task.join().unwrap();
    }
}

#[test]
fn strict_destination_and_version_checks() {
    for bad in [
        "ftp://example.org",
        "https://test@host/",
        "https://host/dav?k=1",
        "https://host/#foo",
    ] {
        assert!(Client::new(bad, "user", "fake").is_err());
    }
    assert!(Client::new("http://example.org/", "user", "secret").is_ok());
    assert!(Client::new("https://example.org/", "bad:name", "secret").is_err());
    let client = Client::new("https://example.org/dav/文档", "test", "fake").unwrap();
    assert_eq!(
        client.folder.as_str(),
        "https://example.org/dav/%E6%96%87%E6%A1%A3/"
    );
    assert!(download(&client, "../../bad").is_err());
    assert!(client.upload(&fixture(&[])).is_err());
}

#[test]
fn interruption_before_publication_preserves_the_local_and_last_published_copy() {
    let (client, task) = server(9, Some((5, 0)), None);
    let root = tempfile::tempdir().unwrap();
    let mut db = Library::open_profile(root.path(), &root.path().join("empty")).unwrap();
    let prior = root.path().join("old.zip");
    let current = root.path().join("current.zip");
    archive::pack(&root.path().join("library"), &prior).unwrap();
    let (id, _) = client.upload(&prior).unwrap();
    db.import("new.txt", "local change", 0).unwrap();
    archive::pack(&root.path().join("library"), &current).unwrap();
    let hash = file_hash(&current).unwrap();
    assert!(client.upload(&current).is_err());
    assert_eq!(client.list().unwrap(), std::slice::from_ref(&id));
    assert_eq!(
        download(&client, &id).unwrap(),
        std::fs::read(prior).unwrap()
    );
    let after = root.path().join("after.zip");
    archive::pack(&root.path().join("library"), &after).unwrap();
    assert_eq!(file_hash(&after).unwrap(), hash);
    task.join().unwrap();
}

#[test]
fn sweep_fences_writers_and_releases_lock_after_delete_or_failure() {
    use super::delta::Manifest;
    for failure in [false, true] {
        let socket = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut client = Client::new(
            &format!("http://{}/dav/", socket.local_addr().unwrap()),
            "test",
            "fake",
        )
        .unwrap();
        client.agent = ureq::Agent::config_builder()
            .proxy(None)
            .allow_non_standard_methods(true)
            .max_redirects(0)
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs(3)))
            .build()
            .into();
        let live = fixture(b"live");
        let old = fixture(b"old");
        let mut head = serde_json::to_vec(&Manifest::build(&live).unwrap()).unwrap();
        let live_name = format!("feedlearn-block-{}", file_hash(&live).unwrap());
        let old_name = format!("feedlearn-block-{}", file_hash(&old).unwrap());
        let task = thread::spawn(move || {
            let mut version = 1;
            for step in [
                "LOCK", "GET", "GET", "PROPFIND", "PUT", "GET", "GET", "DELETE", "PUT", "GET",
                "UNLOCK",
            ] {
                let (mut stream, _) = socket.accept().unwrap();
                let mut reader = BufReader::new(&stream);
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                let mut parts = line.split_whitespace();
                assert_eq!(parts.next(), Some(step));
                let path = parts.next().unwrap().strip_prefix("/dav/").unwrap();
                let mut headers = HashMap::new();
                loop {
                    let mut header = String::new();
                    reader.read_line(&mut header).unwrap();
                    if header.trim().is_empty() {
                        break;
                    }
                    let (key, value) = header.split_once(':').unwrap();
                    headers.insert(key.to_lowercase(), value.trim().to_owned());
                }
                let mut body = vec![
                    0;
                    headers
                        .get("content-length")
                        .map(|v| v.parse().unwrap())
                        .unwrap_or(0)
                ];
                reader.read_exact(&mut body).unwrap();
                if step == "DELETE" || step == "PUT" {
                    assert_eq!(headers["if"], "(<urn:uuid:demo>)");
                    assert_eq!(headers["if-match"], format!("\"v{version}\""));
                }
                let (status,reply)=match step{
                    "LOCK"=>{assert_eq!(headers["depth"],"infinity");(200,vec![])},
                    "GET" if path==live_name=>(200,b"live".to_vec()),
                    "GET" if path==old_name=>(200,b"old".to_vec()),
                    "GET"=>{assert_eq!(path,"feedlearn-delta-v1.json");(200,head.clone())},
                    "PROPFIND"=>(207,format!("<d:multistatus xmlns:d=\"DAV:\"><d:response><d:href>/dav/{live_name}</d:href></d:response><d:response><d:href>/dav/{old_name}</d:href></d:response></d:multistatus>").into_bytes()),
                    "PUT"=>{assert_eq!(path,"feedlearn-delta-v1.json");head=body;version+=1;(204,vec![])},
                    "DELETE"=>{
                        assert_eq!(path,old_name);
                        assert!(serde_json::from_slice::<Manifest>(&head).is_err());
                        (if failure{412}else{204},vec![])
                    },
                    "UNLOCK"=>{
                        assert_eq!(headers["lock-token"],"<urn:uuid:demo>");
                        assert_eq!(serde_json::from_slice::<Manifest>(&head).unwrap().hash,file_hash(&live).unwrap());
                        (204,vec![])
                    },
                    _=>unreachable!()
                };
                write!(stream,"HTTP/1.1 {status} Status\r\nConnection: close\r\nETag: \"v{version}\"\r\nLock-Token: <urn:uuid:demo>\r\nContent-Length: {}\r\n\r\n",reply.len()).unwrap();
                stream.write_all(&reply).unwrap();
            }
        });
        let result = client.cleanup_delta();
        if failure {
            assert!(result.is_err())
        } else {
            assert_eq!(result.unwrap(), 1);
        }
        task.join().unwrap();
    }
}
