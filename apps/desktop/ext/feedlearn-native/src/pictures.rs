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
    pub current: Option<(i64, String)>,
    pub last: Vec<u8>,
    bytes: Vec<u8>,
}

pub(super) fn save(bytes: &[u8]) -> Result<bool, String> {
    let meta = metadata(bytes)?;
    let ext = match meta["mime"].as_str() {
        Some("image/png") => "png",
        Some("image/jpeg") => "jpg",
        Some("image/webp") => "webp",
        Some("image/gif") => "gif",
        _ => return Err(BAD.into()),
    };
    #[cfg(target_os = "android")]
    {
        let result = super::android::call(json!({"op":format!("image-{ext}")}), bytes)?;
        Ok(!result.is_empty())
    }
    #[cfg(windows)]
    {
        use std::io::Write;
        let Some(directory) = super::folders::pick_folder()? else {
            return Ok(false);
        };
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let path = directory.join(format!("FeedLearn-{stamp}.{ext}"));
        let mut file = std::fs::File::create_new(&path).map_err(|e| e.to_string())?;
        if let Err(error) = file.write_all(bytes).and_then(|_| file.sync_all()) {
            drop(file);
            let _ = std::fs::remove_file(path);
            return Err(error.to_string());
        }
        Ok(true)
    }
    #[cfg(not(any(windows, target_os = "android")))]
    {
        let _ = ext;
        Err("Unsupported platform".into())
    }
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

// Decode in the background, never in the reader's synchronous cache lookup.
pub(super) fn decodable(bytes: &[u8]) -> bool {
    use image::{
        AnimationDecoder, DynamicImage, ImageDecoder,
        codecs::{gif::GifDecoder, png::PngDecoder, webp::WebPDecoder},
    };
    use std::io::Cursor;
    fn frames<'a>(decoder: impl AnimationDecoder<'a>) -> image::ImageResult<bool> {
        let mut pixels = 0u64;
        for frame in decoder.into_frames() {
            let frame = frame?;
            pixels += u64::from(frame.buffer().width()) * u64::from(frame.buffer().height());
            // Retain very long animations when the inspection budget is exhausted.
            if pixels >= 256_000_000 {
                return Ok(true);
            }
        }
        Ok(pixels > 0)
    }
    fn check(bytes: &[u8]) -> image::ImageResult<bool> {
        let cursor = Cursor::new(bytes);
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(8192);
        limits.max_image_height = Some(8192);
        limits.max_alloc = Some(192 * 1024 * 1024);
        match image::guess_format(bytes)? {
            image::ImageFormat::Gif => {
                let mut gif = GifDecoder::new(cursor)?;
                gif.set_limits(limits)?;
                frames(gif)
            }
            image::ImageFormat::WebP => {
                let mut web = WebPDecoder::new(cursor)?;
                web.set_limits(limits)?;
                if web.has_animation() {
                    frames(web)
                } else {
                    DynamicImage::from_decoder(web).map(|_| true)
                }
            }
            image::ImageFormat::Png => {
                let png = PngDecoder::with_limits(cursor, limits)?;
                if png.is_apng()? {
                    frames(png.apng()?)
                } else {
                    DynamicImage::from_decoder(png).map(|_| true)
                }
            }
            _ => {
                let mut reader = image::ImageReader::new(cursor).with_guessed_format()?;
                reader.limits(limits);
                reader.decode().map(|_| true)
            }
        }
    }
    metadata(bytes).is_ok() && check(bytes).unwrap_or(false)
}

#[cfg(test)]
#[test]
fn truncated_pixels_fail_even_with_correct_dimensions() {
    let mut data = std::io::Cursor::new(Vec::new());
    image::DynamicImage::new_rgb8(4, 4)
        .write_to(&mut data, image::ImageFormat::Png)
        .unwrap();
    let bytes = data.into_inner();
    assert!(decodable(&bytes));
    assert!(metadata(&bytes[..33]).is_ok());
    assert!(!decodable(&bytes[..33]));
}

pub struct Request {
    pub id: i64,
    pub index: usize,
    pub choose: bool,
    pub pdf: std::sync::Arc<Vec<u8>>,
    pub link: Option<String>,
    pub limit: u64,
    pub offline: bool,
}
pub(super) struct SourceRequest {
    pub id: i64,
    pub src: String,
    pub online: bool,
    pub limit: u64,
    pub root: Option<Folder>,
    pub choose: bool,
}
impl Pictures {
    // The current file may contain pictures that were never on an imported card.
    pub fn source(&mut self, db: &Library, request: SourceRequest) -> Result<(), String> {
        let SourceRequest {
            id,
            src,
            online,
            limit,
            root,
            choose,
        } = request;
        let name = db.picture_document(id).map_err(|_| LOCAL)?;
        let root = self
            .choice
            .as_ref()
            .filter(|(doc, _)| doc == &name)
            .map(|(_, dir)| dir.clone())
            .or(root);
        self.name = name;
        let store = db.store().ok();
        let saved = db.document_image_copy(id, &src).map_err(|_| LOCAL)?;
        let remote = src.to_ascii_lowercase().starts_with("https://");
        self.bytes.clear();
        self.worker = Some(
            std::thread::Builder::new()
                .name("original-image".into())
                .spawn(move || {
                    if !remote {
                        let dir = if choose {
                            super::folders::pick_folder()?.map(|r| (r, PathBuf::new()))
                        } else {
                            root
                        };
                        if let Some((root, parent)) = dir {
                            #[cfg(target_os = "android")]
                            let bytes = pictures::relative_path(&root, &parent, &src)
                                .ok()
                                .and_then(|p| super::android::child_image(&p).ok());
                            #[cfg(not(target_os = "android"))]
                            let bytes = pictures::local_bytes(&root, &parent, &src).ok();
                            if let Some(bytes) = bytes.filter(|b| metadata(b).is_ok()) {
                                return Ok((bytes, choose.then_some((root, parent))));
                            }
                        }
                    }
                    if let (Some(s), Some(hash)) = (&store, saved)
                        && let Ok(bytes) = s.read(&hash)
                    {
                        return Ok((bytes, None));
                    }
                    if !remote {
                        return Err(LOCAL.into());
                    }
                    if let Some(b) = store.as_ref().and_then(|s| super::media::cached(s, &src)) {
                        return Ok((b, None));
                    }
                    if !online {
                        return Err("请手动加载网络图片".into());
                    }
                    let bytes = super::media::download(&src)?;
                    if let Some(s) = store {
                        let _ = s.cache(&src, &bytes, limit);
                    }
                    Ok((bytes, None))
                })
                .map_err(|_| LOCAL)?,
        );
        Ok(())
    }

    pub fn start(&mut self, db: &Library, request: Request) -> Result<(), String> {
        let Request {
            id,
            index,
            choose,
            pdf,
            link,
            limit,
            offline,
        } = request;
        let blocks = db.media_blocks(id).map_err(|e| e.to_string())?;
        let Some(Block::Picture {
            src, host, local, ..
        }) = blocks.get(index)
        else {
            return Err(LOCAL.into());
        };
        let src = src.clone();
        let remote = host.is_some();
        let is_pdf = super::media::crop(&src).is_some();
        let store = db.store().ok();
        let saved = db.copied(id, &src).map_err(|e| e.to_string())?;
        let original = if is_pdf {
            db.copied(id, feedlearn_core::media::PDF_ORIGINAL)
                .map_err(|e| e.to_string())?
        } else {
            None
        };
        self.current = Some((id, src.clone()));
        self.last.clear();
        if !is_pdf && !remote && !local {
            return Err(LOCAL.into());
        }
        let linked = db.picture_root(id).map_err(|_| LOCAL)?;
        let name = if *local {
            db.picture_document(id).map_err(|_| LOCAL)?
        } else {
            String::new()
        };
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
                    if let Some(hash) = original {
                        let (_, page, rect) = super::media::crop(&src)
                            .filter(|c| c.0 == hash)
                            .ok_or("原件版本不符，请重新关联或更新笔记")?;
                        let bytes = store
                            .as_ref()
                            .ok_or(LOCAL)?
                            .read(&hash)
                            .map_err(|_| "PDF 副本缺失或损坏，请重新保存")?;
                        let image = super::page::render(&bytes, page, Some(rect))
                            .map_err(|_| "无法显示插图，请查看原页")?;
                        return Ok((image, None));
                    }
                    if !choose
                        && let (Some(store), Some(hash)) = (&store, &saved)
                        && let Ok(data) = store.read(hash)
                    {
                        return Ok((data, None));
                    }
                    if is_pdf {
                        let bytes = if let Some(path) = link {
                            std::sync::Arc::new(super::page::read_local(std::path::Path::new(
                                &path,
                            ))?)
                        } else {
                            pdf
                        };
                        if bytes.is_empty() {
                            return Err("找不到原件，请关联 PDF".into());
                        }
                        return Ok((super::media::render(&src, &bytes)?, None));
                    }
                    if remote {
                        if let Some(bytes) =
                            store.as_ref().and_then(|s| super::media::cached(s, &src))
                        {
                            return Ok((bytes, None));
                        }
                        if offline {
                            return Err("图片缓存不可用，请手动加载".into());
                        }
                        let data = super::media::download(&src)?;
                        if let Some(s) = store {
                            let _ = s.cache(&src, &data, limit);
                        }
                        return Ok((data, None));
                    }
                    if offline {
                        return Err(LOCAL.into());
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
        self.last = bytes.clone();
        self.bytes = bytes;
        Ok(info)
    }
    pub fn take(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.bytes)
    }
    pub fn cancel(&mut self) {
        self.current = None;
        self.last.clear();
        self.worker = None;
        self.bytes.clear();
    }
}
