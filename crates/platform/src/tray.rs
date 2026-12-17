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
    /// The menu, its labels from `label` by name: show, connect, disconnect, quit.
    pub fn new(
        connected: bool,
        toggle: Option<TrayAction>,
        label: impl Fn(&str) -> String,
    ) -> Self {
        let item = |id: &str, name: &str, enabled, checked| TrayItem {
            id: id.into(),
            label: label(name),
            enabled,
            checked,
        };
        let toggle = match toggle {
            Some(TrayAction::Disconnect) => item("toggle", "disconnect", true, true),
            _ => item(
                "toggle",
                "connect",
                toggle == Some(TrayAction::Connect),
                false,
            ),
        };
        Self {
            connected,
            items: vec![
                item("show", "show", true, false),
                toggle,
                item("quit", "quit", true, false),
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
#[test]
fn disabled_actions_are_not_dispatched() {
    assert_eq!(
        TrayModel::new(false, None, str::to_owned).action("toggle"),
        None
    );
    assert_eq!(
        TrayModel::new(false, Some(TrayAction::Disconnect), str::to_owned).action("toggle"),
        Some(TrayAction::Disconnect)
    )
}
