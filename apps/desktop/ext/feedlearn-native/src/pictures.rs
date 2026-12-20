use feedlearn_core::{
    Library,
    pictures::{self, Block},
};
use serde_json::{Value, json};
use std::{path::PathBuf, thread::JoinHandle};

const BAD: &str = "图片格式不支持、尺寸过大或已损坏";
const LOCAL: &str = "找不到图片，请检查相对路径或选择原图片";
type Folder = (PathBuf, PathBuf);
type Loaded = (Vec<u8>, Option<Folder>);

#[derive(Default)]
pub(super) struct Pictures {
    choice: Option<(String, Folder)>,
    worker: Option<JoinHandle<Result<Loaded, String>>>,
    name: String,
    bytes: Vec<u8>,
}

pub(super) fn metadata(bytes: &[u8]) -> Result<Value, String> {
    let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "image/png"
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        "image/jpeg"
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        "image/gif"
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        "image/webp"
    } else {
        return Err(BAD.into());
    };
    let size = imagesize::blob_size(bytes).map_err(|_| BAD)?;
    if size.width == 0
        || size.height == 0
        || size.width.saturating_mul(size.height) > 16_000_000
        || size.width.max(size.height) > 8192
        || bytes.len() > pictures::MAX_BYTES
    {
        return Err(BAD.into());
    }
    Ok(json!({"mime":mime,"width":size.width,"height":size.height}))
}

impl Pictures {
    pub fn start(
        &mut self,
        db: &Library,
        id: i64,
        index: usize,
        choose: bool,
    ) -> Result<(), String> {
        let body = db.detail(id).map_err(|e| e.to_string())?;
        let blocks = pictures::blocks(&body);
        let Some(Block::Picture {
            src, host, local, ..
        }) = blocks.get(index)
        else {
            return Err(LOCAL.into());
        };
        let src = src.clone();
        let remote = host.is_some();
        if !remote && !local {
            return Err(LOCAL.into());
        }
        let linked = db.picture_root(id).map_err(|_| LOCAL)?;
        let name = db.picture_document(id).map_err(|_| LOCAL)?;
        let previous = self
            .choice
            .as_ref()
            .filter(|(n, _)| n == &name)
            .map(|(_, p)| p.clone());
        self.name = name;
        self.bytes.clear();
        self.worker = Some(
            std::thread::Builder::new()
                .name("note-image".into())
                .spawn(move || {
                    if remote {
                        return Ok((feedlearn_http::picture(&src)?, None));
                    }
                    let root = if choose { None } else { previous.or(linked) };
                    let dir = match root {
                        Some(folder) => folder,
                        None => match super::folders::pick_folder()? {
                            Some(root) => (root, PathBuf::new()),
                            None => return Ok((vec![], None)),
                        },
                    };
                    let bytes = pictures::local_bytes(&dir.0, &dir.1, &src).map_err(|_| LOCAL)?;
                    if bytes.is_empty() {
                        return Err(BAD.into());
                    }
                    Ok((bytes, Some(dir)))
                })
                .map_err(|_| LOCAL)?,
        );
        Ok(())
    }

    pub fn poll(&mut self) -> Result<Value, String> {
        if !self.worker.as_ref().ok_or(LOCAL)?.is_finished() {
            return Ok(Value::Null);
        }
        let (bytes, folder) = self
            .worker
            .take()
            .ok_or(LOCAL)?
            .join()
            .map_err(|_| LOCAL)??;
        if bytes.is_empty() {
            return Ok(json!(false));
        }
        let info = metadata(&bytes)?;
        if let Some(folder) = folder {
            self.choice = Some((self.name.clone(), folder));
        }
        self.bytes = bytes;
        Ok(info)
    }
    pub fn take(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.bytes)
    }
    pub fn cancel(&mut self) {
        self.worker = None;
        self.bytes.clear();
    }
}
