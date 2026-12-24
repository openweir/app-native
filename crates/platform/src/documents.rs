use std::path::PathBuf;

/// The user's Documents folder, where the system keeps it.
pub fn folder() -> Option<PathBuf> {
    system().or_else(|| Some(std::env::home_dir()?.join("Documents")))
}

#[cfg(windows)]
fn system() -> Option<PathBuf> {
    use std::{ffi::OsString, os::windows::ffi::OsStringExt, ptr};
    use windows_sys::Win32::{
        System::Com::CoTaskMemFree,
        UI::Shell::{FOLDERID_Documents, SHGetKnownFolderPath},
    };
    let mut text = ptr::null_mut();
    // SAFETY: the identifier is static, no token means the current user, and `text` is written once.
    let found =
        unsafe { SHGetKnownFolderPath(&FOLDERID_Documents, 0, ptr::null_mut(), &mut text) } == 0;
    let path = (found && !text.is_null()).then(|| {
        // SAFETY: a successful call gives a string that ends in NUL.
        let units = unsafe {
            let length = (0..).take_while(|&at| *text.add(at) != 0).count();
            std::slice::from_raw_parts(text, length)
        };
        OsString::from_wide(units).into()
    });
    // SAFETY: the caller frees `text`, also after a failure; null is accepted.
    unsafe { CoTaskMemFree(text.cast()) };
    path
}

#[cfg(target_os = "linux")]
fn system() -> Option<PathBuf> {
    let home = std::env::home_dir()?;
    let config = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .unwrap_or_else(|| home.join(".config"));
    user_dirs(
        &std::fs::read_to_string(config.join("user-dirs.dirs")).ok()?,
        &home,
    )
}

#[cfg(not(any(windows, target_os = "linux")))]
fn system() -> Option<PathBuf> {
    None
}

#[cfg(any(target_os = "linux", all(test, unix)))]
fn user_dirs(text: &str, home: &std::path::Path) -> Option<PathBuf> {
    let value = text
        .lines()
        .find_map(|line| line.trim().strip_prefix("XDG_DOCUMENTS_DIR="))?
        .trim_matches('"');
    let path = match value.strip_prefix("$HOME") {
        Some(rest) => home.join(rest.trim_start_matches('/')),
        None => value.into(),
    };
    path.is_absolute().then_some(path)
}

#[cfg(all(test, unix))]
#[test]
fn the_documents_folder_follows_user_dirs() {
    let home = std::path::Path::new("/home/a");
    for (text, folder) in [
        ("XDG_DOCUMENTS_DIR=\"$HOME/文档\"\n", Some("/home/a/文档")),
        (
            "# x\nXDG_MUSIC_DIR=\"$HOME/m\"\nXDG_DOCUMENTS_DIR=\"/data/docs\"",
            Some("/data/docs"),
        ),
        ("XDG_DOCUMENTS_DIR=\"docs\"", None),
        ("", None),
    ] {
        assert_eq!(user_dirs(text, home), folder.map(PathBuf::from), "{text}");
    }
}
