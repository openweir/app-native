//! System integration behind injectable interfaces.
#![allow(
    unused_variables,
    reason = "Contract parameters are consumed by the implementing tasks"
)]
#[cfg(any(target_os = "linux", target_os = "macos", windows, test))]
use std::path::Path;
#[cfg(target_os = "linux")]
fn graphical() -> bool {
    ["DISPLAY", "WAYLAND_DISPLAY"]
        .iter()
        .any(|key| std::env::var_os(key).is_some_and(|value| !value.is_empty()))
}
#[cfg(target_os = "linux")]
fn session_bus_address() -> Option<String> {
    bus_address(
        std::env::var("DBUS_SESSION_BUS_ADDRESS").ok(),
        std::env::var_os("XDG_RUNTIME_DIR")
            .as_deref()
            .map(Path::new),
    )
}
#[cfg(any(test, target_os = "linux"))]
fn bus_address(explicit: Option<String>, runtime: Option<&Path>) -> Option<String> {
    explicit.filter(|value| !value.is_empty()).or_else(|| {
        let path = runtime?.join("bus");
        (path.is_absolute() && path.exists()).then(|| format!("unix:path={}", path.display()))
    })
}
#[cfg(any(target_os = "linux", all(test, unix)))]
fn installed_package(exe: &Path) -> bool {
    exe.file_name()
        .is_some_and(|name| name == product::LINUX_UI_EXECUTABLE)
        && exe
            .parent()
            .and_then(|dir| std::fs::read_to_string(dir.join("package-format")).ok())
            .is_some_and(|marker| matches!(marker.trim(), "deb" | "rpm"))
}
/// Platform service failure.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PlatformError {
    Unsupported,
    Unavailable,
    PermissionDenied,
    Cancelled,
    Failed(String),
}
impl PlatformError {
    /// Stable, untranslated error identifier for feedback and diagnostics.
    pub fn code(&self) -> &str {
        match self {
            Self::Unsupported => "unsupported_method",
            Self::Unavailable => "unavailable",
            Self::PermissionDenied => "permission_denied",
            Self::Cancelled => "cancelled",
            Self::Failed(_) => "operation_failed",
        }
    }
}

/// Process termination intent.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum QuitReason {
    User,
    Logout,
    Shutdown,
    Restart,
    Update,
}

pub mod credentials;
/// Launch at login.
pub mod autostart {
    use super::*;
    #[cfg(any(target_os = "linux", all(test, unix)))]
    mod linux;
    #[cfg(any(target_os = "macos", test))]
    mod mac;
    #[cfg(any(windows, test))]
    mod windows;

    const BACKGROUND: &str = "--background";

    fn status(enabled: bool) -> LoginItemStatus {
        LoginItemStatus {
            enabled,
            needs_approval: false,
        }
    }

    struct Unavailable;
    impl LoginItem for Unavailable {
        fn available(&self) -> bool {
            false
        }
        fn status(&self) -> Result<LoginItemStatus, PlatformError> {
            Ok(status(false))
        }
        fn set_enabled(&self, _: bool) -> Result<LoginItemStatus, PlatformError> {
            Err(PlatformError::Unavailable)
        }
        fn open_settings(&self) {}
    }
    /// Effective registration and approval state.
    #[derive(Clone)]
    pub struct LoginItemStatus {
        pub enabled: bool,
        pub needs_approval: bool,
    }

    /// Native launch-at-login integration.
    pub trait LoginItem: Send + Sync {
        /// Whether login items can be configured.
        fn available(&self) -> bool;
        /// Query the effective login item state.
        fn status(&self) -> Result<LoginItemStatus, PlatformError>;
        /// Request a change and return effective state.
        fn set_enabled(&self, on: bool) -> Result<LoginItemStatus, PlatformError>;
        /// Open system approval settings.
        fn open_settings(&self);
    }

    /// Get the current platform implementation.
    pub fn system() -> Box<dyn LoginItem> {
        if let Ok(exe) = std::env::current_exe() {
            #[cfg(target_os = "linux")]
            if let Some(item) = linux::installed(&exe) {
                return Box::new(item);
            }
            #[cfg(windows)]
            if let Some(item) = windows::installed(&exe) {
                return Box::new(item);
            }
            #[cfg(target_os = "macos")]
            if let Some(item) = mac::installed(&exe) {
                return Box::new(item);
            }
        }
        Box::new(Unavailable)
    }

    /// Check for a background launch argument.
    pub fn launched_at_login(args: &[String]) -> bool {
        args.iter().any(|arg| arg == BACKGROUND)
    }

    #[test]
    fn source_runs_have_no_login_item() {
        let item = system();
        assert!(!item.available());
        assert!(!item.status().unwrap().enabled);
        assert!(item.set_enabled(true).is_err());
        assert!(launched_at_login(&["app".into(), BACKGROUND.into()]));
        assert!(!launched_at_login(&["--background=false".into()]));
    }
}

pub mod associations;
pub mod elevation;
pub mod single_instance;
pub mod tray;
/// Platform environment.
pub mod system {
    use std::path::PathBuf;

    /// Environment override of the data directory (development runs and review builds keep
    /// their data apart from an installed app's).
    pub const DATA_DIR: &str = "OPENWEIR_DATA_DIR";

    /// Resolve the platform application data directory: `OPENWEIR_DATA_DIR` when set, else
    /// macOS's Application Support folder under the bundle id, Windows' local application data
    /// under the product name, and the XDG data home under the product id on Linux.
    pub fn data_dir() -> PathBuf {
        resolve_data_dir(|key| std::env::var_os(key).filter(|value| !value.is_empty()))
    }

    pub(crate) fn resolve_data_dir(env: impl Fn(&str) -> Option<std::ffi::OsString>) -> PathBuf {
        if let Some(path) = env(DATA_DIR) {
            return path.into();
        }
        let home = || {
            PathBuf::from(
                env("HOME")
                    .or_else(|| env("USERPROFILE"))
                    .unwrap_or_default(),
            )
        };
        if cfg!(target_os = "macos") {
            home()
                .join("Library/Application Support")
                .join(product::MACOS_BUNDLE_ID)
        } else if cfg!(windows) {
            env("LOCALAPPDATA")
                .map(PathBuf::from)
                .unwrap_or_else(|| home().join("AppData").join("Local"))
                .join(product::DISPLAY_NAME)
        } else {
            env("XDG_DATA_HOME")
                .map(PathBuf::from)
                .filter(|path| path.is_absolute())
                .unwrap_or_else(|| home().join(".local/share"))
                .join(product::PRODUCT_ID)
        }
    }

    /// Return system languages in priority order, as POSIX locale variables name them
    /// (`LANGUAGE`, then `LC_ALL`, `LC_MESSAGES`, `LANG`), as BCP 47 tags. Hosts that know the
    /// user's languages better (the UI toolkit) pass their own list instead.
    pub fn ui_languages() -> Vec<String> {
        languages_from(|key| std::env::var(key).ok())
    }

    pub(crate) fn languages_from(env: impl Fn(&str) -> Option<String>) -> Vec<String> {
        let mut found = Vec::new();
        let list = env("LANGUAGE").unwrap_or_default();
        let single = ["LC_ALL", "LC_MESSAGES", "LANG"]
            .into_iter()
            .filter_map(&env);
        for raw in list.split(':').map(str::to_owned).chain(single) {
            let tag = raw
                .split(['.', '@'])
                .next()
                .unwrap_or_default()
                .replace('_', "-");
            if tag.is_empty() || tag == "C" || tag == "POSIX" || found.contains(&tag) {
                continue;
            }
            found.push(tag);
        }
        found
    }

    /// Return the user-visible device name.
    pub fn device_name() -> String {
        todo!()
    }
    #[cfg(target_os = "macos")]
    /// Read the system termination reason.
    pub fn quit_reason() -> super::QuitReason {
        todo!()
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::collections::HashMap;

        #[test]
        fn the_data_directory_follows_the_override_then_the_platform() {
            let env = |pairs: &[(&str, &str)]| {
                let map: HashMap<String, String> = pairs
                    .iter()
                    .map(|(key, value)| (key.to_string(), value.to_string()))
                    .collect();
                move |key: &str| map.get(key).map(Into::into)
            };
            assert_eq!(
                resolve_data_dir(env(&[(DATA_DIR, "/tmp/weir"), ("HOME", "/home/a")])),
                PathBuf::from("/tmp/weir")
            );
            let default = resolve_data_dir(env(&[("HOME", "/home/a"), ("LOCALAPPDATA", "C:\\L")]));
            if cfg!(target_os = "macos") {
                assert_eq!(
                    default,
                    PathBuf::from("/home/a/Library/Application Support/org.openweir.mac")
                );
            } else if cfg!(windows) {
                assert_eq!(default, PathBuf::from("C:\\L").join("OpenWeir"));
            } else {
                assert_eq!(default, PathBuf::from("/home/a/.local/share/openweir"));
                assert_eq!(
                    resolve_data_dir(env(&[("HOME", "/home/a"), ("XDG_DATA_HOME", "/d")])),
                    PathBuf::from("/d/openweir")
                );
                // A relative XDG_DATA_HOME is invalid by the specification: the default stands.
                assert_eq!(
                    resolve_data_dir(env(&[("HOME", "/home/a"), ("XDG_DATA_HOME", "d")])),
                    PathBuf::from("/home/a/.local/share/openweir")
                );
            }
        }

        #[test]
        fn languages_come_from_the_locale_variables_in_order() {
            let env = |key: &str| match key {
                "LANGUAGE" => Some("zh_CN:en_US".into()),
                "LANG" => Some("en_US.UTF-8".into()),
                "LC_ALL" => Some("C".into()),
                _ => None,
            };
            assert_eq!(languages_from(env), ["zh-CN", "en-US"]);
            assert!(languages_from(|_| None).is_empty());
            assert_eq!(
                languages_from(|key| (key == "LANG").then(|| "de_DE@euro".into())),
                ["de-DE"]
            );
        }
    }
}
