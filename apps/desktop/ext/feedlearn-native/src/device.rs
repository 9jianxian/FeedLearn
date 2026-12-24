//! Windows device-local permissions and system URL activation.
use std::{
    path::{Path, PathBuf},
    sync::OnceLock,
};
use windows::Win32::{
    Foundation::{CloseHandle, HANDLE},
    Security::{
        GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, TOKEN_MANDATORY_LABEL,
        TOKEN_QUERY, TokenIntegrityLevel,
    },
    System::{
        Com::CoTaskMemFree,
        Threading::{GetCurrentProcess, OpenProcessToken},
    },
    UI::Shell::{FOLDERID_LocalAppDataLow, KF_FLAG_DEFAULT, SHGetKnownFolderPath},
};

fn integrity_level() -> windows::core::Result<u32> {
    let mut token = HANDLE::default();
    // TOKEN_MANDATORY_LABEL followed by the integrity SID. The aligned buffer
    // has room for a full SID. The SID returned by Windows lives in this buffer.
    let mut buffer = [0usize; 32];
    let mut length = 0;
    unsafe {
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token)?;
        let read = GetTokenInformation(
            token,
            TokenIntegrityLevel,
            Some(buffer.as_mut_ptr().cast()),
            size_of_val(&buffer) as u32,
            &mut length,
        );
        let _ = CloseHandle(token);
        read?;
        let sid = (*buffer.as_ptr().cast::<TOKEN_MANDATORY_LABEL>()).Label.Sid;
        let count = *GetSidSubAuthorityCount(sid);
        if count == 0 {
            return Err(windows::Win32::Foundation::E_UNEXPECTED.into());
        }
        Ok(*GetSidSubAuthority(sid, u32::from(count - 1)))
    }
}

pub fn low_integrity() -> bool {
    static LOW: OnceLock<bool> = OnceLock::new();
    const MEDIUM: u32 = 0x2000;
    *LOW.get_or_init(|| integrity_level().is_ok_and(|rid| rid < MEDIUM))
}

pub fn policy_root(host: &Path) -> Option<PathBuf> {
    super::storage::Profile::from_host(host)?;
    if !low_integrity() {
        return None;
    }
    low_root(host)
}

pub fn low_root(host: &Path) -> Option<PathBuf> {
    // The shell resolves redirected user profiles. Never make a portable file
    // an authority for device permissions.
    let folder = unsafe {
        let raw = SHGetKnownFolderPath(&FOLDERID_LocalAppDataLow, KF_FLAG_DEFAULT, None).ok()?;
        let value = raw.to_string();
        CoTaskMemFree(Some(raw.as_ptr().cast()));
        PathBuf::from(value.ok()?)
    };
    Some(folder.join(host.file_name()?))
}
