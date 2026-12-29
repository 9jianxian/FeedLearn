//! One immutable block set per collection. Publish the manifest last under a strong ETag.
mod cleanup;
use super::{BAD_DATA, Client, Result, file_hash};
use feedlearn_core::archive::LIMIT;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs::File,
    io::{Read, Seek, SeekFrom, Write},
    path::Path,
};
const BLOCK: usize = 256 * 1024;
const HEAD: &str = "feedlearn-delta-v1.json";
const MAX_HEAD: u64 = 4 * 1024 * 1024;
const STALE: &str = "远端已变化，请重新同步";
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Manifest {
    pub hash: String,
    size: u64,
    blocks: Vec<String>,
}
fn hash(data: &[u8]) -> String {
    Sha256::digest(data)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
fn valid(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}
fn io<T>(result: std::io::Result<T>) -> Result<T> {
    result.map_err(|e| e.to_string())
}
impl Manifest {
    fn validate(&self) -> Result<()> {
        if self.size == 0
            || self.size > LIMIT
            || self.size.div_ceil(BLOCK as u64) != self.blocks.len() as u64
            || !valid(&self.hash)
            || !self.blocks.iter().all(|s| valid(s))
        {
            return Err(BAD_DATA.into());
        }
        Ok(())
    }
    pub fn build(path: &Path) -> Result<Self> {
        let mut f = io(File::open(path))?;
        let size = io(f.metadata())?.len();
        if size == 0 || size > LIMIT {
            return Err(BAD_DATA.into());
        }
        let mut all = Sha256::new();
        let mut blocks = Vec::new();
        let mut buf = vec![0; BLOCK];
        for start in (0..size).step_by(BLOCK) {
            let data = &mut buf[..(size - start).min(BLOCK as u64) as usize];
            io(f.read_exact(data))?;
            all.update(&*data);
            blocks.push(hash(data));
        }
        Ok(Self {
            hash: all.finalize().iter().map(|b| format!("{b:02x}")).collect(),
            size,
            blocks,
        })
    }
    fn block(&self, f: &mut File, i: usize) -> Result<Vec<u8>> {
        let start = (i * BLOCK) as u64;
        io(f.seek(SeekFrom::Start(start)))?;
        let mut bytes = vec![0; (self.size - start).min(BLOCK as u64) as usize];
        io(f.read_exact(&mut bytes))?;
        if hash(&bytes) != self.blocks[i] {
            return Err(BAD_DATA.into());
        }
        Ok(bytes)
    }
}
pub trait Store {
    fn head(&self) -> Result<Option<(Manifest, Option<String>)>>;
    fn get(&self, id: &str) -> Result<Vec<u8>>;
    fn put(&self, id: &str, bytes: &[u8]) -> Result<()>;
    fn publish(&self, manifest: &Manifest, tag: Option<&str>) -> Result<()>;
}
impl Client {
    fn read_block(&self, id: &str) -> Result<Option<Vec<u8>>> {
        if !valid(id) {
            return Err(BAD_DATA.into());
        }
        let (status, _, bytes) =
            self.delta_request(&format!("feedlearn-block-{id}"), None, BLOCK as u64)?;
        if status == 404 {
            return Ok(None);
        }
        if hash(&bytes) != id {
            return Err(BAD_DATA.into());
        }
        Ok(Some(bytes))
    }
}
impl Store for Client {
    fn head(&self) -> Result<Option<(Manifest, Option<String>)>> {
        let (status, tag, data) = self.delta_request(HEAD, None, MAX_HEAD)?;
        if status == 404 {
            return Ok(None);
        }
        let m: Manifest = serde_json::from_slice(&data).map_err(|_| BAD_DATA)?;
        m.validate()?;
        Ok(Some((m, tag)))
    }
    fn get(&self, id: &str) -> Result<Vec<u8>> {
        self.read_block(id)?
            .ok_or_else(|| "远端缺少增量数据块，请检查同步目录".into())
    }
    fn put(&self, id: &str, bytes: &[u8]) -> Result<()> {
        if hash(bytes) != id || bytes.len() > BLOCK {
            return Err(BAD_DATA.into());
        }
        // An interrupted publisher may have verified the immutable block before losing the connection.
        if self.read_block(id)?.is_some() {
            return Ok(());
        }
        let (s, _, _) =
            self.delta_request(&format!("feedlearn-block-{id}"), Some((bytes, None)), 0)?;
        if !matches!(s, 200 | 201 | 204 | 412) || self.get(id)? != bytes {
            return Err(BAD_DATA.into());
        }
        Ok(())
    }
    fn publish(&self, m: &Manifest, tag: Option<&str>) -> Result<()> {
        m.validate()?;
        let bytes = serde_json::to_vec(m).map_err(|_| BAD_DATA)?;
        let (s, _, _) = self.delta_request(HEAD, Some((&bytes, tag)), 0)?;
        if !matches!(s, 200 | 201 | 204)
            || self.head()?.is_none_or(|(remote, _)| remote.hash != m.hash)
        {
            return Err(STALE.into());
        }
        Ok(())
    }
}
pub fn upload(
    client: &impl Store,
    path: &Path,
    local: &Manifest,
    remote: Option<&(Manifest, Option<String>)>,
) -> Result<usize> {
    let mut known = HashSet::new();
    let mut tag = None;
    if let Some((m, etag)) = remote {
        tag = Some(
            etag.as_deref()
                .ok_or("服务器没有提供强 ETag，无法安全写入增量清单")?,
        );
        known.extend(m.blocks.iter());
    }
    let mut f = io(File::open(path))?;
    let mut sent = 0;
    for (i, id) in local.blocks.iter().enumerate() {
        if known.insert(id) {
            client.put(id, &local.block(&mut f, i)?)?;
            sent += 1;
        }
    }
    client.publish(local, tag)?;
    Ok(sent)
}
pub fn download(
    client: &impl Store,
    path: &Path,
    local: &Manifest,
    remote: &Manifest,
    dest: &Path,
) -> Result<usize> {
    resume_download(client, path, local, remote, dest, None)
}
pub fn resume_download(
    client: &impl Store,
    path: &Path,
    local: &Manifest,
    remote: &Manifest,
    dest: &Path,
    mut prior: Option<File>,
) -> Result<usize> {
    remote.validate()?;
    let offsets: HashMap<_, _> = local
        .blocks
        .iter()
        .enumerate()
        .map(|(i, id)| (id, i))
        .collect();
    let mut f = io(File::open(path))?;
    let mut out = io(File::create_new(dest))?;
    let mut count = 0;
    for (i, id) in remote.blocks.iter().enumerate() {
        let data = if let Some(index) = offsets.get(id) {
            local.block(&mut f, *index)?
        } else if let Some(bytes) = prior.as_mut().and_then(|f| remote.block(f, i).ok()) {
            bytes
        } else {
            count += 1;
            client.get(id)?
        };
        if data.len() as u64 != (remote.size - (i * BLOCK) as u64).min(BLOCK as u64)
            || hash(&data) != *id
        {
            return Err(BAD_DATA.into());
        }
        io(out.write_all(&data))?;
    }
    drop(out);
    if file_hash(dest)? != remote.hash {
        return Err(BAD_DATA.into());
    }
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    #[derive(Default)]
    struct Mock {
        blocks: RefCell<HashMap<String, Vec<u8>>>,
        head: RefCell<Option<Vec<u8>>>,
    }
    impl Store for Mock {
        fn head(&self) -> Result<Option<(Manifest, Option<String>)>> {
            Ok(self
                .head
                .borrow()
                .as_ref()
                .map(|raw| (serde_json::from_slice(raw).unwrap(), Some(hash(raw)))))
        }
        fn get(&self, id: &str) -> Result<Vec<u8>> {
            self.blocks.borrow().get(id).cloned().ok_or(BAD_DATA.into())
        }
        fn put(&self, id: &str, bytes: &[u8]) -> Result<()> {
            self.blocks.borrow_mut().insert(id.into(), bytes.to_vec());
            Ok(())
        }
        fn publish(&self, m: &Manifest, tag: Option<&str>) -> Result<()> {
            if self.head()?.and_then(|(_, v)| v).as_deref() != tag {
                return Err(STALE.into());
            }
            self.head.replace(Some(serde_json::to_vec(m).unwrap()));
            Ok(())
        }
    }
    #[test]
    fn only_changed_blocks_cross_devices_and_stale_updates_are_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let (a, b, out) = (
            dir.path().join("a"),
            dir.path().join("b"),
            dir.path().join("out"),
        );
        let mut data = vec![11; BLOCK * 3 + 33];
        data[1] = 22;
        std::fs::write(&a, &data).unwrap();
        let first = Manifest::build(&a).unwrap();
        let dav = Mock::default();
        assert_eq!(upload(&dav, &a, &first, None).unwrap(), 3);
        let base = dav.head().unwrap();
        data[BLOCK + 3] = 42;
        std::fs::write(&b, &data).unwrap();
        let second = Manifest::build(&b).unwrap();
        assert_eq!(upload(&dav, &b, &second, base.as_ref()).unwrap(), 1);
        assert!(upload(&dav, &a, &first, base.as_ref()).is_err());
        assert_eq!(download(&dav, &a, &first, &second, &out).unwrap(), 1);
        assert_eq!(std::fs::read(&out).unwrap(), data);
        dav.blocks.borrow_mut().clear();
        assert_eq!(
            resume_download(
                &dav,
                &a,
                &first,
                &second,
                &dir.path().join("again"),
                Some(File::open(&out).unwrap())
            )
            .unwrap(),
            0
        );
        std::fs::write(&out, b"corrupt").unwrap();
        assert!(
            resume_download(
                &dav,
                &a,
                &first,
                &second,
                &dir.path().join("broken"),
                Some(File::open(&out).unwrap())
            )
            .is_err()
        );
        assert!(download(&dav, &a, &first, &second, &dir.path().join("bad")).is_err());
        assert!(
            serde_json::from_str::<Manifest>(r#"{"size":1,"hash":"bad","blocks":["../"]}"#)
                .unwrap()
                .validate()
                .is_err()
        );
    }
}
