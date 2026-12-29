//! Render a verified original from the current import or a local device association.
use std::thread::JoinHandle;
#[derive(Clone)]
pub(super) struct Book {
    bytes: std::sync::Arc<Vec<u8>>,
    pub pages: usize,
    pub changed: bool,
    pub chapters: std::sync::Arc<Vec<(usize, usize, String)>>,
    pub page: usize,
}
pub(super) type Render = JoinHandle<Result<(Vec<u8>, Option<String>, Option<Book>), String>>;

// Only a verified preview can create a book. Never accept a path from a page jump.
pub(super) fn leaf(mut book: Book, page: i32) -> Result<Render, String> {
    if page < 1 || page as usize > book.pages {
        return Err("页码超出范围".into());
    }
    book.page = page as usize;
    std::thread::Builder::new()
        .name("pdf-leaf".into())
        .stack_size(8 * 1024 * 1024)
        .spawn(move || {
            render(&book.bytes, (page - 1) as u32, None)
                .map(|png| (png, None, Some(book)))
                .map_err(|_| "无法显示这一页".into())
        })
        .map_err(|_| "无法启动原页预览".into())
}

const ERROR: &str = "无法读取关联的 PDF，请重新关联原件";

pub(super) fn check_local(path: &std::path::Path) -> Result<(), String> {
    #[cfg(target_os = "android")]
    if super::android::is_document(path) {
        return Ok(());
    }
    if local_present(path)? {
        Ok(())
    } else {
        Err(ERROR.into())
    }
}

// A missing volume is different from an absent file on a present volume.
// In the former case keep the grant and offer a retry instead of a picker.
pub(super) fn source_error(error: &std::io::Error, root: bool) -> Option<&'static str> {
    use std::io::ErrorKind;
    match error.kind() {
        ErrorKind::PermissionDenied => {
            Some("原件读取权限不足，请检查文件权限后重试。已保留原路径。")
        }
        ErrorKind::NotFound if !root => None,
        _ if root || cfg!(windows) && matches!(error.raw_os_error(), Some(15 | 21 | 1167)) => {
            Some("原件所在磁盘暂不可用，请连接磁盘后重试。已保留原路径。")
        }
        _ => Some("原件暂时无法读取，请稍后重试。已保留原路径。"),
    }
}

#[test]
fn missing_file_is_distinct_from_denied_or_unmounted_source() {
    use std::io::{Error, ErrorKind};
    let missing = Error::from(ErrorKind::NotFound);
    assert_eq!(source_error(&missing, false), None);
    assert!(source_error(&missing, true).unwrap().contains("磁盘"));
    assert!(
        source_error(&Error::from(ErrorKind::PermissionDenied), false)
            .unwrap()
            .contains("权限")
    );
}

// Only a missing regular file should prompt for another location. Do not
// retry an untrusted path or discard a grant after a permissions error.
pub(super) fn local_present(path: &std::path::Path) -> Result<bool, String> {
    use std::{fs, path::Component};
    if !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("pdf"))
        || path.components().any(|p| matches!(p, Component::ParentDir))
    {
        return Err(ERROR.into());
    }
    #[cfg(windows)]
    if !matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(),std::path::Prefix::Disk(_)))
    {
        return Err(ERROR.into());
    }
    for dir in path.ancestors().collect::<Vec<_>>().into_iter().rev() {
        let meta = match fs::symlink_metadata(dir) {
            Ok(meta) => meta,
            Err(e) => {
                return match source_error(&e, dir.parent().is_none()) {
                    None => Ok(false),
                    Some(message) => Err(message.into()),
                };
            }
        };
        if meta.is_symlink() || (dir == path && !meta.is_file()) {
            return Err(ERROR.into());
        }
        #[cfg(windows)]
        if std::os::windows::fs::MetadataExt::file_attributes(&meta) & 0x400 != 0 {
            return Err(ERROR.into());
        }
    }
    Ok(true)
}

pub(super) fn read_local(path: &std::path::Path) -> Result<Vec<u8>, String> {
    #[cfg(target_os = "android")]
    if super::android::is_document(path) {
        return super::android::document_bytes(path.to_str().unwrap_or_default(), true);
    }
    use std::{fs, io::Read};
    check_local(path)?;
    let mut bytes = vec![];
    fs::File::open(path)
        .and_then(|f| {
            f.take(feedlearn_pdf::MAX_BYTES as u64 + 1)
                .read_to_end(&mut bytes)
        })
        .map_err(|e| source_error(&e, false).unwrap_or(ERROR))?;
    Ok(bytes)
}

pub(super) fn stored(
    store: feedlearn_core::media::Store,
    hash: String,
    trail: String,
    offset: i32,
    phrase: String,
) -> Result<Render, String> {
    let (first, last) = feedlearn_core::pdf::page_span(&trail).ok_or("缺少原始页码")?;
    let page = first + usize::try_from(offset).map_err(|_| "缺少原始页码")?;
    if page > last {
        return Err("缺少原始页码".into());
    }
    std::thread::Builder::new()
        .name("stored-pdf".into())
        .spawn(move || {
            let bytes = store
                .read(&hash)
                .map_err(|_| "PDF 副本缺失或损坏，请重新保存")?;
            let source = feedlearn_pdf::Source::load(&bytes).ok();
            let pages = source.as_ref().map_or(page, |s| s.pages());
            let page = source
                .as_ref()
                .and_then(|s| s.locate_text(first, last, &phrase))
                .unwrap_or(page);
            let chapters = source.as_ref().map(|s| s.chapters()).unwrap_or_default();
            drop(source);
            render(&bytes, (page - 1) as u32, None)
                .map(|png| {
                    (
                        png,
                        None,
                        Some(Book {
                            changed: false,
                            bytes: bytes.into(),
                            pages,
                            chapters: chapters.into(),
                            page,
                        }),
                    )
                })
                .map_err(|_| "无法显示原页".into())
        })
        .map_err(|_| "无法启动原页预览".into())
}

pub(super) fn start(
    bytes: Vec<u8>,
    link: Option<(String, bool)>,
    trail: String,
    body: String,
    offset: i32,
    fingerprint: Option<String>,
    phrase: String,
) -> Result<Render, String> {
    let (first, last) = feedlearn_core::pdf::page_span(&trail).ok_or("缺少原始页码")?;
    let page = first + usize::try_from(offset).map_err(|_| "缺少原始页码")?;
    if page > last {
        return Err("缺少原始页码".into());
    }
    if bytes.len() > feedlearn_pdf::MAX_BYTES {
        return Err("PDF 文件超过 128 MiB".into());
    }
    std::thread::Builder::new()
        .name("pdf-page".into())
        .stack_size(8 * 1024 * 1024)
        .spawn(move || {
            #[cfg(target_os = "android")]
            let mut pending = super::android::Grant::default();
            let trusted = link.as_ref().is_some_and(|(_, trusted)| *trusted);
            let (bytes, linked) = if let Some((path, _)) = link {
                let file = if path.is_empty() {
                    let Some(file) = super::folders::pick_path(false)? else {
                        return Ok((vec![], None, None));
                    };
                    #[cfg(target_os = "android")]
                    {
                        pending.0 = file.to_string_lossy().into_owned();
                    }
                    file
                } else {
                    std::path::PathBuf::from(path)
                };
                (
                    read_local(&file)?,
                    Some(file.to_string_lossy().into_owned()),
                )
            } else {
                (bytes, None)
            };
            let source = feedlearn_pdf::Source::load(&bytes).map_err(str::to_owned)?;
            let changed = !fingerprint.as_ref().map_or_else(
                || source.contains_span(first, last, &body),
                |v| *v == feedlearn_core::media::digest(&bytes),
            );
            if changed && !trusted {
                return Err("所选文件的对应页与卡片内容不符，请重新选择原件".into());
            }
            let pages = source.pages();
            if pages == 0 {
                return Err("没有可读页面".into());
            }
            let page = source
                .locate_text(first.min(pages), last.min(pages), &phrase)
                .unwrap_or(page)
                .min(pages);
            let chapters = source.chapters();
            drop(source);
            render(&bytes, (page - 1) as u32, None)
                .map(|png| {
                    #[cfg(target_os = "android")]
                    pending.0.clear();
                    (
                        png,
                        linked,
                        Some(Book {
                            bytes: bytes.into(),
                            pages,
                            chapters: chapters.into(),
                            changed,
                            page,
                        }),
                    )
                })
                .map_err(|_| "无法显示原页，请检查 PDF 或重新选择文件".into())
        })
        .map_err(|_| "无法启动原页预览".into())
}

#[cfg(target_os = "android")]
pub(super) fn render(bytes: &[u8], index: u32, rect: Option<[f32; 4]>) -> Result<Vec<u8>, ()> {
    super::android::page(bytes, index, rect).map_err(|_| ())
}
#[cfg(not(any(windows, target_os = "android")))]
pub(super) fn render(_: &[u8], _: u32, _: Option<[f32; 4]>) -> Result<Vec<u8>, ()> {
    Err(())
}

#[cfg(windows)]
pub(super) fn render(
    bytes: &[u8],
    index: u32,
    rect: Option<[f32; 4]>,
) -> windows::core::Result<Vec<u8>> {
    let mut result = vec![];
    render_many(bytes, |doc| {
        result = render_page(doc, index, rect)?;
        Ok(())
    })?;
    Ok(result)
}
#[cfg(windows)]
pub(super) fn render_many(
    bytes: &[u8],
    run: impl FnOnce(&windows::Data::Pdf::PdfDocument) -> windows::core::Result<()>,
) -> windows::core::Result<()> {
    use windows::{
        Data::Pdf::PdfDocument,
        Storage::Streams::{DataWriter, InMemoryRandomAccessStream},
        Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize, RoUninitialize},
    };
    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { RoUninitialize() }
        }
    }
    // SAFETY: a new worker owns this MTA and releases all objects before teardown.
    unsafe { RoInitialize(RO_INIT_MULTITHREADED)? };
    let _apartment = Apartment;
    let stream = InMemoryRandomAccessStream::new()?;
    for chunk in bytes.chunks(1024 * 1024) {
        let writer = DataWriter::new()?;
        writer.WriteBytes(chunk)?;
        if stream.WriteAsync(&writer.DetachBuffer()?)?.join()? as usize != chunk.len() {
            return Err(windows::core::Error::empty());
        }
    }
    stream.Seek(0)?;
    let doc = PdfDocument::LoadFromStreamAsync(&stream)?.join()?;
    run(&doc)
}
#[cfg(windows)]
pub(super) fn render_page(
    doc: &windows::Data::Pdf::PdfDocument,
    index: u32,
    rect: Option<[f32; 4]>,
) -> windows::core::Result<Vec<u8>> {
    use windows::{
        Data::Pdf::PdfPageRenderOptions,
        Storage::Streams::{Buffer, DataReader, InMemoryRandomAccessStream, InputStreamOptions},
    };
    let page = doc.GetPage(index)?;
    let size = page.Size()?;
    let options = PdfPageRenderOptions::new()?;
    let [x, y, w, h] = rect.unwrap_or([0., 0., 1., 1.]);
    if rect.is_some() {
        options.SetSourceRect(windows::Foundation::Rect {
            X: x * size.Width,
            Y: y * size.Height,
            Width: w * size.Width,
            Height: h * size.Height,
        })?;
    }
    let ratio = h * size.Height / (w * size.Width);
    if !(0.1..=10.).contains(&ratio) {
        return Err(windows::core::Error::empty());
    }
    let width = if rect.is_some() {
        (size.Width * w * 2.).clamp(360., 1500.).min(2000. / ratio)
    } else {
        1800f32.min(2800. / ratio)
    };
    options.SetDestinationWidth(width as u32)?;
    options.SetDestinationHeight((width * ratio) as u32)?;
    let target = InMemoryRandomAccessStream::new()?;
    page.RenderWithOptionsToStreamAsync(&target, &options)?
        .join()?;
    page.Close()?;
    let size = target.Size()?;
    if !(8..=16 * 1024 * 1024).contains(&size) {
        return Err(windows::core::Error::empty());
    }
    let count = size as u32;
    target.Seek(0)?;
    let buffer = target
        .ReadAsync(&Buffer::Create(count)?, count, InputStreamOptions::None)?
        .join()?;
    let mut png = vec![0; count as usize];
    DataReader::FromBuffer(&buffer)?.ReadBytes(&mut png)?;
    if !png.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err(windows::core::Error::empty());
    }
    Ok(png)
}
