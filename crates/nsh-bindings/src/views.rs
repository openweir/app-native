use super::*;

pub(super) fn policy(host: &'static Services) -> &'static app::PolicyPanel {
    static POLICY: std::sync::OnceLock<app::PolicyPanel> = std::sync::OnceLock::new();
    POLICY.get_or_init(|| {
        let mut library = host.library.state();
        library.mark_changed();
        let mut edits = host.library.dependencies().db.policy_changes();
        let mut tunnel = TUNNEL.subscribe();
        host.runtime.spawn(async move {
            loop {
                let (changed, reload) = tokio::select! {
                    changed = edits.changed() => (changed, true),
                    changed = library.changed() => (changed, true),
                    changed = tunnel.changed() => (changed, false),
                };
                if changed.is_err() {
                    return;
                }
                let state = tunnel.borrow_and_update().clone();
                let live = state.phase == Phase::Connected;
                let _ = policy(host)
                    .refresh(state.mode.into(), live, live || reload)
                    .await;
            }
        });
        app::PolicyPanel::new(host.library.clone())
    })
}

impl From<&app::HomePanel> for HomePanel {
    fn from(panel: &app::HomePanel) -> Self {
        Self {
            source: match panel.source {
                app::PanelSource::Kernel => PanelSource::Kernel,
                app::PanelSource::Configuration => PanelSource::Configuration,
            },
            mode: panel.mode.into(),
            groups: panel
                .groups
                .iter()
                .map(|group| Group {
                    name: group.name.clone(),
                    kind: group.kind.clone(),
                    now: group.now.clone(),
                    selectable: group.selectable,
                    auto_member: group.auto_member.clone(),
                    others: group.others.clone(),
                    regions: group
                        .regions
                        .iter()
                        .map(|region| Region {
                            code: region.code.clone(),
                            nodes: region
                                .nodes
                                .iter()
                                .map(|node| Node {
                                    name: node.name.clone(),
                                    kind: node.kind.clone(),
                                    delay_ms: node.delay_ms.map(f64::from),
                                    selected: node.selected,
                                })
                                .collect(),
                        })
                        .collect(),
                })
                .collect(),
        }
    }
}

pub(super) fn provider_url(id: &str, security: bool) -> String {
    let Some(origin) = services().ok().and_then(|host| {
        host.library
            .state()
            .borrow()
            .accounts
            .iter()
            .find(|row| row.provider.id == id)
            .and_then(|row| accounts::origin(&row.provider.origin).ok())
    }) else {
        return String::new();
    };
    if security {
        accounts::web::security(&origin)
    } else {
        accounts::web::devices(&origin)
    }
    .to_string()
}

pub(super) fn hours(value: Option<f64>) -> Result<Option<i32>, String> {
    value
        .map(|number| {
            if number.fract() != 0. || !(1.0..=f64::from(i32::MAX)).contains(&number) {
                Err("invalid_update_interval".into())
            } else {
                Ok(number as i32)
            }
        })
        .transpose()
}

#[test]
fn update_interval_rejects_lossy_conversions() {
    assert_eq!(hours(None), Ok(None));
    assert_eq!(hours(Some(24.)), Ok(Some(24)));
    for invalid in [
        0.,
        -1.,
        1.5,
        f64::NAN,
        f64::INFINITY,
        f64::from(i32::MAX) + 1.,
    ] {
        assert_eq!(hours(Some(invalid)), Err("invalid_update_interval".into()));
    }
}

impl From<&app::AccountsView> for AccountsView {
    fn from(value: &app::AccountsView) -> Self {
        Self {
            rows: value.rows.iter().map(Into::into).collect(),
        }
    }
}
impl From<&app::ProfilesView> for ProfilesView {
    fn from(value: &app::ProfilesView) -> Self {
        Self {
            active: value.active.clone(),
            rows: value.rows.iter().map(Into::into).collect(),
        }
    }
}
impl From<&app::SettingsView> for SettingsView {
    fn from(value: &app::SettingsView) -> Self {
        Self {
            language: match value.language {
                app::LanguagePref::System => LanguagePref::System,
                app::LanguagePref::Zh => LanguagePref::Zh,
                app::LanguagePref::En => LanguagePref::En,
            },
            appearance: match value.appearance {
                app::Appearance::System => Appearance::System,
                app::Appearance::Light => Appearance::Light,
                app::Appearance::Dark => Appearance::Dark,
            },
            close_action: match value.close_action {
                app::CloseAction::Hide => CloseAction::Hide,
                app::CloseAction::Quit => CloseAction::Quit,
            },
            launch_at_login: value.launch_at_login,
            tun: value.tun,
            system_proxy: value.system_proxy,
            mixed_port: f64::from(value.mixed_port),
            allow_lan: value.allow_lan,
            tun_stack: match value.tun_stack {
                app::TunStack::Profile => TunStack::Profile,
                app::TunStack::System => TunStack::System,
                app::TunStack::Mips => TunStack::Mips,
                app::TunStack::Gvisor => TunStack::Gvisor,
                app::TunStack::Mixed => TunStack::Mixed,
            },
            include_all_networks: value.include_all_networks,
            warp_protocol: value.warp_protocol.clone(),
            delay_test: match value.delay_test {
                app::DelayTest::Http => DelayTest::Http,
                app::DelayTest::Tcp => DelayTest::Tcp,
            },
            per_app_mode: match value.per_app_mode {
                app::PerAppMode::Off => PerAppMode::Off,
                app::PerAppMode::Include => PerAppMode::Include,
                app::PerAppMode::Exclude => PerAppMode::Exclude,
            },
            per_app_packages: value.per_app_packages.clone(),
            notifications: value.notifications,
            tunnel_settings: value.tunnel_settings.clone(),
            network_settings: value.network_settings.clone(),
            desktop_settings: value.desktop_settings.clone(),
        }
    }
}

macro_rules! preference {
    ($kind:ident: $default:ident => $initial:literal, $($variant:ident => $value:literal),+) => {
        impl $kind {
            fn stored(self) -> String { match self { Self::$default => $initial.into(), $(Self::$variant => $value.into(),)+ } }
        }
    };
}

preference!(LanguagePref: System=>"system", Zh=>"zh", En=>"en");
preference!(Appearance: System=>"system", Light=>"light", Dark=>"dark");
preference!(CloseAction: Hide=>"tray", Quit=>"quit");
preference!(TunStack: Profile=>"profile", System=>"system", Mixed=>"mixed", Mips=>"mips", Gvisor=>"gvisor");
preference!(DelayTest: Http=>"http", Tcp=>"tcp");
preference!(PerAppMode: Off=>"off", Include=>"include", Exclude=>"exclude");

impl TryFrom<SettingsPatch> for store::SettingsPatch {
    type Error = String;
    fn try_from(value: SettingsPatch) -> Result<Self, String> {
        if value
            .mixed_port
            .is_some_and(|port| port.fract() != 0. || !(1024.0..=65535.).contains(&port))
        {
            return Err("invalid_port".into());
        }
        Ok(Self {
            language: value.language.map(LanguagePref::stored),
            appearance: value.appearance.map(Appearance::stored),
            close_action: value.close_action.map(CloseAction::stored),
            launch_at_login: value.launch_at_login,
            mode: None,
            tun: value.tun,
            system_proxy: value.system_proxy,
            mixed_port: value.mixed_port.map(|port| port as u16),
            allow_lan: value.allow_lan,
            tun_stack: value.tun_stack.map(TunStack::stored),
            include_all_networks: value.include_all_networks,
            warp_protocol: value.warp_protocol,
            delay_test: value.delay_test.map(DelayTest::stored),
            per_app_mode: value.per_app_mode.map(PerAppMode::stored),
            per_app_packages: value.per_app_packages,
            notifications: value.notifications,
            tunnel_settings: value.tunnel_settings,
            network_settings: value.network_settings,
            desktop_settings: value.desktop_settings,
        })
    }
}

/// The credential-store key of one of the app's own secrets (D155): `tunnel.` or `network.` and a
/// short name, kept apart from the business layer's own credentials under `settings.`.
pub(super) fn secret_key(key: &str) -> Result<String, String> {
    let name = key
        .strip_prefix("tunnel.")
        .or_else(|| key.strip_prefix("network."))
        .ok_or("invalid_key")?;
    if name.is_empty()
        || key.len() > 128
        || !name
            .chars()
            .all(|letter| letter.is_ascii_alphanumeric() || matches!(letter, '.' | '-' | '_'))
    {
        return Err("invalid_key".into());
    }
    Ok(format!("settings.{key}"))
}

pub(super) async fn snapshot(path: String) -> Result<backup::Snapshot, app::AppError> {
    use tokio::io::AsyncReadExt;
    let file = tokio::fs::File::open(path)
        .await
        .map_err(|_| backup::BackupError::NotFound)?;
    let mut bytes = Vec::new();
    file.take(64 * 1024 * 1024 + 1)
        .read_to_end(&mut bytes)
        .await
        .map_err(|_| backup::BackupError::InvalidFormat)?;
    Ok(backup::Snapshot::decode(&bytes)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bound_provider_rows_keep_billing_status() {
        for (status, condition, expected) in [
            ("expired", app::Condition::Expired, Condition::Expired),
            (
                "traffic_used_up",
                app::Condition::TrafficUsedUp,
                Condition::TrafficUsedUp,
            ),
        ] {
            let view = app::ProfilesView {
                active: None,
                suggested: None,
                rows: vec![app::ProfileRow {
                    id: "subscription".into(),
                    name: "Plan".into(),
                    kind: app::ProfileKind::Provider,
                    provider_id: Some("provider".into()),
                    remote_id: Some(1.),
                    active: false,
                    in_pool: true,
                    has_rules: None,
                    auto_update: true,
                    hours: 12.,
                    updated_at: 0.,
                    usage: None,
                    proxy_count: None,
                    nodes_left_out: 0,
                    status: status.into(),
                    condition: Some(condition),
                    notice: None,
                    update_failed: false,
                }],
            };
            let bound = ProfilesView::from(&view);
            assert_eq!(bound.rows[0].status, status);
            assert_eq!(bound.rows[0].condition, Some(expected));
        }
    }

    #[test]
    fn secrets_keep_to_the_apps_own_keys() {
        assert_eq!(
            super::secret_key("tunnel.front.password").unwrap(),
            "settings.tunnel.front.password"
        );
        assert_eq!(
            super::secret_key("network.network-3.secret").unwrap(),
            "settings.network.network-3.secret"
        );
        for key in [
            "session.token",
            "tunnel.",
            "network",
            "tunnel.a b",
            "network.x/y",
            "",
        ] {
            assert!(super::secret_key(key).is_err(), "{key}");
        }
        assert!(super::secret_key(&format!("tunnel.{}", "x".repeat(128))).is_err());
    }
}
