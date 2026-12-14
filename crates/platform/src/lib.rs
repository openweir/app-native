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
    /// Resolve the platform application data directory.
    pub fn data_dir() -> PathBuf {
        todo!()
    }

    /// Return system languages in priority order.
    pub fn ui_languages() -> Vec<String> {
        todo!()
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
}
