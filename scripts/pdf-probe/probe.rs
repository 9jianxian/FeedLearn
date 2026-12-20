//! Disposable Windows x64 probe. The harness supplies only its generated fixtures.
use std::{env, time::Instant};

#[derive(Default)]
struct Pages {
    text: Vec<String>,
    bookmarks: Vec<(usize, String)>,
}

#[cfg(feature = "rust")]
fn extract(bytes: &[u8]) -> Result<Pages, String> {
    let doc = lopdf::Document::load_mem(bytes).map_err(|e| e.to_string())?;
    let mut pages = Pages::default();
    for &page in doc.get_pages().keys() {
        pages
            .text
            .push(doc.extract_text(&[page]).map_err(|e| e.to_string())?);
    }
    if let Ok(toc) = doc.get_toc() {
        pages.bookmarks = toc.toc.into_iter().map(|b| (b.page, b.title)).collect();
    }
    Ok(pages)
}

#[cfg(not(any(feature = "rust", feature = "pdfium")))]
fn extract(_: &[u8]) -> Result<Pages, String> {
    Ok(Pages::default())
}

#[cfg(all(feature = "pdfium", not(feature = "rust")))]
fn extract(bytes: &[u8]) -> Result<Pages, String> {
    use std::ffi::{c_int, c_ulong, c_void};
    type Handle = *mut c_void;
    let dll = std::path::PathBuf::from(env::args_os().nth(2).unwrap())
        .canonicalize()
        .unwrap();
    let null = std::ptr::null_mut();
    let mut out = Pages::default();
    // Pinned PDFium Windows x64 C ABI. Bind every symbol before allocating handles.
    // The byte buffer and library outlive the document. No handle leaves this process.
    unsafe {
        let lib = libloading::Library::new(dll).map_err(|e| e.to_string())?;
        macro_rules! bind {
            ($name:literal, $( $ty:tt )+) => {lib.get::<unsafe extern "system" $( $ty )+>($name).map_err(|e|e.to_string())?};
        }
        let init = bind!(b"FPDF_InitLibrary", fn());
        let destroy = bind!(b"FPDF_DestroyLibrary", fn());
        let load = bind!(
            b"FPDF_LoadMemDocument64",
            fn(*const c_void, usize, *const i8) -> Handle
        );
        let close = bind!(b"FPDF_CloseDocument", fn(Handle));
        let count = bind!(b"FPDF_GetPageCount", fn(Handle) -> c_int);
        let page = bind!(b"FPDF_LoadPage", fn(Handle, c_int) -> Handle);
        let close_page = bind!(b"FPDF_ClosePage", fn(Handle));
        let text = bind!(b"FPDFText_LoadPage", fn(Handle) -> Handle);
        let close_text = bind!(b"FPDFText_ClosePage", fn(Handle));
        let chars = bind!(b"FPDFText_CountChars", fn(Handle) -> c_int);
        let get = bind!(
            b"FPDFText_GetText",
            fn(Handle, c_int, c_int, *mut u16) -> c_int
        );
        let first = bind!(b"FPDFBookmark_GetFirstChild", fn(Handle, Handle) -> Handle);
        let next = bind!(b"FPDFBookmark_GetNextSibling", fn(Handle, Handle) -> Handle);
        let title = bind!(
            b"FPDFBookmark_GetTitle",
            fn(Handle, Handle, c_ulong) -> c_ulong
        );
        let dest = bind!(b"FPDFBookmark_GetDest", fn(Handle, Handle) -> Handle);
        let index = bind!(b"FPDFDest_GetDestPageIndex", fn(Handle, Handle) -> c_int);
        init();
        let doc = load(bytes.as_ptr().cast(), bytes.len(), std::ptr::null());
        if doc.is_null() {
            destroy();
            return Err("load".into());
        }
        let result = (|| {
            for i in 0..count(doc) {
                let p = page(doc, i);
                if p.is_null() {
                    return Err("page".into());
                }
                let t = text(p);
                if t.is_null() {
                    close_page(p);
                    return Err("text".into());
                }
                let n = chars(t);
                let mut buf = vec![0u16; n.max(0) as usize + 1];
                let used = if n > 0 {
                    get(t, 0, n, buf.as_mut_ptr())
                } else {
                    0
                };
                close_text(t);
                close_page(p);
                if n < 0 || (n > 0 && used <= 0) {
                    return Err("extract".into());
                }
                out.text
                    .push(String::from_utf16_lossy(&buf[..(used - 1).max(0) as usize]));
            }
            // The fixture generator writes a single level of bookmarks.
            let mut b = first(doc, null);
            while !b.is_null() && out.bookmarks.len() < 100 {
                let mut buf = [0u16; 256];
                let size = title(b, buf.as_mut_ptr().cast(), 512);
                if !(2..=512).contains(&size) {
                    return Err("title".into());
                }
                let d = dest(doc, b);
                let pos = if d.is_null() {
                    0
                } else {
                    (index(doc, d) + 1) as usize
                };
                out.bookmarks
                    .push((pos, String::from_utf16_lossy(&buf[..size as usize / 2 - 1])));
                b = next(doc, b);
            }
            Ok(out)
        })();
        close(doc);
        destroy();
        result
    }
}

// PROCESS_MEMORY_COUNTERS on Windows x64. Query before the child exits so even
// very short runs contribute their actual peak working set.
#[cfg(all(windows, target_pointer_width = "64"))]
fn peak_bytes() -> usize {
    #[repr(C)]
    struct Counters {
        size: u32,
        faults: u32,
        peak: usize,
        rest: [usize; 7],
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentProcess() -> *mut std::ffi::c_void;
        fn K32GetProcessMemoryInfo(
            process: *mut std::ffi::c_void,
            data: *mut Counters,
            size: u32,
        ) -> i32;
    }
    let size = std::mem::size_of::<Counters>() as u32;
    let mut data = Counters {
        size,
        faults: 0,
        peak: 0,
        rest: [0; 7],
    };
    // The handle is the current process pseudo-handle. The buffer lives through the call.
    assert_ne!(
        unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut data, size) },
        0
    );
    data.peak
}

fn main() {
    let bytes = std::fs::read(env::args_os().nth(1).unwrap()).unwrap();
    let start = Instant::now();
    let pages = extract(&bytes);
    println!("us {}", start.elapsed().as_micros());
    println!("peak {}", peak_bytes());
    match pages {
        Err(_) => println!("rejected"),
        Ok(pages) => {
            for text in pages.text {
                println!("page {}", text.split_whitespace().collect::<String>());
            }
            for (page, title) in pages.bookmarks {
                println!("bookmark {page} {title}");
            }
        }
    }
}
