//! Hand an explicit web link to the default Windows URL handler.
use windows::{
    Foundation::Uri,
    System::Launcher,
    Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize, RoUninitialize},
    core::{HSTRING, Result},
};

pub fn launch(url: String) -> Result<bool> {
    if url.contains('\\') || !(url.starts_with("https://") || url.starts_with("http://")) {
        return Ok(false);
    }
    let Some(url) = feedlearn_core::feeds::valid_link(url) else {
        return Ok(false);
    };
    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { RoUninitialize() }
        }
    }
    // Run on a dedicated worker, never block the window's message pump.
    unsafe {
        RoInitialize(RO_INIT_MULTITHREADED)?;
    }
    let _apartment = Apartment;
    let uri = Uri::CreateUri(&HSTRING::from(url))?;
    Launcher::LaunchUriAsync(&uri)?.join()
}

#[cfg(test)]
mod tests {
    #[test]
    fn reject_non_web_links_before_launch() {
        for url in [
            "file:///example.txt",
            "javascript:void(0)",
            "https://name@example.org",
            "https://example.org/\n",
        ] {
            assert!(!super::launch(url.into()).unwrap());
        }
    }
}
