//! Render one explicitly selected source page. No paths or external viewers.
use std::thread::JoinHandle;
pub(super) type Render = JoinHandle<Result<Vec<u8>, String>>;

pub(super) fn start(bytes: Vec<u8>, trail: String, body: String) -> Result<Render, String> {
    let page = feedlearn_core::pdf::page_number(&trail).ok_or("缺少原始页码")?;
    if bytes.len() > feedlearn_pdf::MAX_BYTES {
        return Err("PDF 文件超过 128 MiB".into());
    }
    std::thread::Builder::new()
        .name("pdf-page".into())
        .stack_size(8 * 1024 * 1024)
        .spawn(move || {
            let source = feedlearn_pdf::Source::load(&bytes).map_err(str::to_owned)?;
            if !source.contains(page, &body) {
                return Err("所选文件的对应页与卡片内容不符，请重新选择原件".into());
            }
            drop(source);
            render(&bytes, (page - 1) as u32)
                .map_err(|_| "无法显示原页，请检查 PDF 或重新选择文件".into())
        })
        .map_err(|_| "无法启动原页预览".into())
}

#[cfg(not(windows))]
fn render(_: &[u8], _: u32) -> Result<Vec<u8>, ()> {
    Err(())
}

#[cfg(windows)]
fn render(bytes: &[u8], index: u32) -> windows::core::Result<Vec<u8>> {
    use windows::{
        Data::Pdf::{PdfDocument, PdfPageRenderOptions},
        Storage::Streams::{
            Buffer, DataReader, DataWriter, InMemoryRandomAccessStream, InputStreamOptions,
        },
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
    let page = doc.GetPage(index)?;
    let size = page.Size()?;
    let options = PdfPageRenderOptions::new()?;
    let ratio = size.Height / size.Width;
    if !(0.1..=10.).contains(&ratio) {
        return Err(windows::core::Error::empty());
    }
    let width = 1280f32.min(2200. / ratio);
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
