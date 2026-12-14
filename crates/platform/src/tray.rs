//! Desktop status menu and panel probes. The host renders the model.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TrayItem {
    pub id: String,
    pub label: String,
    pub enabled: bool,
    pub checked: bool,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TrayModel {
    pub connected: bool,
    pub items: Vec<TrayItem>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TrayAction {
    Show,
    Connect,
    Disconnect,
    Quit,
}
impl TrayModel {
    pub fn new(connected: bool, toggle: Option<TrayAction>, zh: bool) -> Self {
        let item = |id: &str, en: &str, chinese: &str, enabled, checked| TrayItem {
            id: id.into(),
            label: if zh { chinese } else { en }.into(),
            enabled,
            checked,
        };
        let toggle = match toggle {
            Some(TrayAction::Disconnect) => item("toggle", "Disconnect", "断开连接", true, true),
            _ => item(
                "toggle",
                "Connect",
                "连接",
                toggle == Some(TrayAction::Connect),
                false,
            ),
        };
        Self {
            connected,
            items: vec![
                item("show", "Open main window", "打开主窗口", true, false),
                toggle,
                item("quit", "Quit", "退出", true, false),
            ],
        }
    }
    pub fn action(&self, id: &str) -> Option<TrayAction> {
        let item = self
            .items
            .iter()
            .find(|item| item.id == id && item.enabled)?;
        match id {
            "show" => Some(TrayAction::Show),
            "quit" => Some(TrayAction::Quit),
            "toggle" if item.checked => Some(TrayAction::Disconnect),
            "toggle" => Some(TrayAction::Connect),
            _ => None,
        }
    }
}

#[cfg(any(target_os = "linux", test))]
fn host_registered(mut query: impl FnMut(&[&str]) -> Option<String>) -> bool {
    query(&[
        "call",
        "org.freedesktop.DBus",
        "/org/freedesktop/DBus",
        "org.freedesktop.DBus",
        "NameHasOwner",
        "s",
        "org.kde.StatusNotifierWatcher",
    ])
    .as_deref()
        == Some("b true")
        && query(&[
            "get-property",
            "org.kde.StatusNotifierWatcher",
            "/StatusNotifierWatcher",
            "org.kde.StatusNotifierWatcher",
            "IsStatusNotifierHostRegistered",
        ])
        .as_deref()
            == Some("b true")
}
#[cfg(target_os = "linux")]
fn bus(args: &[&str]) -> Option<String> {
    let address = super::session_bus_address()?;
    let output = std::process::Command::new("/usr/bin/busctl")
        .arg(format!("--address={address}"))
        .args(["--timeout=1s", "--auto-start=no"])
        .args(args)
        .output()
        .ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).trim().to_owned())
}
pub fn supported() -> bool {
    #[cfg(target_os = "linux")]
    return super::graphical() && host_registered(bus);
    #[cfg(not(target_os = "linux"))]
    cfg!(any(windows, target_os = "macos"))
}
#[cfg(any(target_os = "linux", test))]
fn light(desktop: &str, query: impl FnOnce(&[&str]) -> Option<String>) -> bool {
    !desktop
        .split(':')
        .any(|part| part.eq_ignore_ascii_case("gnome"))
        && matches!(
            query(&[
                "call",
                "org.freedesktop.portal.Desktop",
                "/org/freedesktop/portal/desktop",
                "org.freedesktop.portal.Settings",
                "Read",
                "ss",
                "org.freedesktop.appearance",
                "color-scheme"
            ])
            .as_deref(),
            Some("v v u 2" | "v u 2")
        )
}
pub fn panel_is_light() -> bool {
    #[cfg(target_os = "linux")]
    return super::graphical()
        && light(
            &std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default(),
            bus,
        );
    #[cfg(windows)]
    return winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER)
        .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")
        .and_then(|key| key.get_value::<u32, _>("SystemUsesLightTheme"))
        .is_ok_and(|value| value != 0);
    #[cfg(not(any(target_os = "linux", windows)))]
    false
}
#[test]
fn a_panel_that_hosts_status_notifier_items_is_a_tray() {
    assert!(host_registered(|_| Some("b true".into())))
}
#[test]
fn gnome_without_the_appindicator_extension_has_no_tray() {
    assert!(!host_registered(|args| Some(format!(
        "b {}",
        args[0] == "call"
    ))))
}
#[test]
fn no_session_bus_is_no_tray() {
    assert!(!host_registered(|_| None))
}
#[test]
fn the_portal_says_whether_the_system_is_light() {
    for number in 0..4 {
        assert_eq!(
            light("KDE", |_| Some(format!("v v u {number}"))),
            number == 2
        )
    }
}
#[test]
fn gnomes_top_bar_is_dark_whatever_the_style() {
    assert!(!light("ubuntu:GNOME", |_| panic!()))
}
#[test]
fn the_session_bus_is_where_libdbus_looks() {
    use crate::bus_address;
    let root = tempfile::tempdir().unwrap();
    let runtime = Some(root.path());
    assert_eq!(bus_address(None, runtime), None);
    let bus = root.path().join("bus");
    std::fs::write(&bus, []).unwrap();
    assert_eq!(
        bus_address(None, runtime),
        Some(format!("unix:path={}", bus.display()))
    );
    assert_eq!(
        bus_address(Some("unix:path=/x".into()), runtime).as_deref(),
        Some("unix:path=/x")
    );
}
#[cfg(not(target_os = "linux"))]
#[test]
fn only_linux_asks_the_bus() {
    assert_eq!(supported(), cfg!(any(windows, target_os = "macos")));
}
#[cfg(not(any(windows, target_os = "linux")))]
#[test]
fn off_the_desktop_platforms_the_panel_is_not_asked() {
    assert!(!panel_is_light());
}
#[test]
fn disabled_actions_are_not_dispatched() {
    assert_eq!(TrayModel::new(false, None, false).action("toggle"), None);
    assert_eq!(
        TrayModel::new(false, Some(TrayAction::Disconnect), true).action("toggle"),
        Some(TrayAction::Disconnect)
    )
}
