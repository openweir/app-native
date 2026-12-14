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
                tokio::select! {
                    changed = edits.changed() => if changed.is_err() { return; },
                    changed = library.changed() => if changed.is_err() { return; },
                    changed = tunnel.changed() => if changed.is_err() { return; },
                }
                let state = tunnel.borrow_and_update().clone();
                let mode = match state.mode {
                    Mode::Rule => app::Mode::Rule,
                    Mode::Global => app::Mode::Global,
                    Mode::Direct => app::Mode::Direct,
                };
                let _ = policy(host)
                    .refresh(mode, state.phase == Phase::Connected, true)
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
            mode: match panel.mode {
                app::Mode::Rule => Mode::Rule,
                app::Mode::Global => Mode::Global,
                app::Mode::Direct => Mode::Direct,
            },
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

impl AccountsView {
    pub(super) fn read(rows: &[accounts::AccountSummary]) -> Self {
        let now = services().map_or(0., |host| host.db.now());
        Self {
            rows: rows
                .iter()
                .map(|row| {
                    let names = accounts::sync::names(&row.subscriptions);
                    AccountRow {
                        id: row.provider.id.clone(),
                        name: row.provider.name.clone(),
                        origin: row.provider.origin.clone(),
                        account: row.provider.account.clone(),
                        state: match row.state {
                            accounts::ProviderState::SignedIn => ProviderState::SignedIn,
                            accounts::ProviderState::SignInRequired => {
                                ProviderState::SignInRequired
                            }
                            accounts::ProviderState::CredentialsUnavailable => {
                                ProviderState::CredentialsUnavailable
                            }
                            accounts::ProviderState::AccountDisabled => {
                                ProviderState::AccountDisabled
                            }
                        },
                        active: row.active.map(|id| id as f64),
                        synced_at: row.synced_at,
                        error: (!row.error.is_empty()).then(|| AppError {
                            code: "sync_failed".into(),
                            message: "sync_failed".into(),
                            retryable: true,
                            retry_after_s: None,
                        }),
                        subscriptions: row
                            .subscriptions
                            .iter()
                            .map(|sub| Subscription {
                                id: sub.id as f64,
                                plan_id: sub.plan_id.clone(),
                                name: names.get(&sub.id).cloned().unwrap_or_default(),
                                status: sub.status.clone(),
                                usable: sub.usable,
                                usage: (&sub.usage()).into(),
                                notice: row.notices.get(&sub.id).cloned(),
                                condition: match sub.condition(now) {
                                    accounts::Condition::Active => Condition::Active,
                                    accounts::Condition::Expiring => Condition::Expiring,
                                    accounts::Condition::TrafficLow => Condition::TrafficLow,
                                    accounts::Condition::Expired => Condition::Expired,
                                    accounts::Condition::TrafficUsedUp => Condition::TrafficUsedUp,
                                    accounts::Condition::NotStarted => Condition::NotStarted,
                                    accounts::Condition::Disabled => Condition::Disabled,
                                    accounts::Condition::Unusable => Condition::Unusable,
                                },
                            })
                            .collect(),
                    }
                })
                .collect(),
        }
    }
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

impl From<&store::Usage> for Usage {
    fn from(value: &store::Usage) -> Self {
        Self {
            upload: value.upload as f64,
            download: value.download as f64,
            total: value.total as f64,
            expire: value.expire as f64,
        }
    }
}

impl ProfilesView {
    pub(super) fn read(list: &store::ProfileList) -> Self {
        Self {
            active: list.active.as_ref().map(|id| id.as_str().into()),
            rows: list
                .profiles
                .iter()
                .map(|profile| ProfileRow::read(profile, list))
                .collect(),
        }
    }
}

impl ProfileRow {
    pub(super) fn read(profile: &store::Profile, list: &store::ProfileList) -> Self {
        let update_failed = list.update_failed.contains(&profile.id);
        Self {
            id: profile.id.as_str().into(),
            name: profile.name.clone(),
            provider_id: profile
                .provider_identity()
                .map(|(provider, _)| provider.into()),
            remote_id: profile.provider_identity().map(|(_, remote)| remote as f64),
            kind: match profile.kind {
                store::ProfileKind::Subscription { .. } => ProfileKind::Link,
                _ if profile.is_manual() => ProfileKind::Manual,
                store::ProfileKind::File { .. } => ProfileKind::File,
                store::ProfileKind::Provider { .. } => ProfileKind::Provider,
            },
            active: list.active.as_ref() == Some(&profile.id),
            in_pool: profile.in_pool,
            has_rules: profile.has_rules,
            auto_update: profile.auto_update_hours > 0,
            hours: f64::from(profile.auto_update_hours.unsigned_abs()),
            updated_at: profile.updated_at,
            usage: profile.usage.as_ref().map(Into::into),
            proxy_count: profile.proxy_count.map(f64::from),
            status: if update_failed {
                "update_failed"
            } else if profile.unread {
                "unread"
            } else {
                ""
            }
            .into(),
            condition: None,
            notice: None,
            update_failed,
        }
    }
}

macro_rules! preference {
    ($kind:ident: $default:ident => $initial:literal, $($variant:ident => $value:literal),+) => {
        impl $kind {
            fn stored(self) -> String { match self { Self::$default => $initial.into(), $(Self::$variant => $value.into(),)+ } }
            fn read(value:&str) -> Self { match value { $($value => Self::$variant,)+ _ => Self::$default } }
        }
    };
}

preference!(LanguagePref: System=>"system", Zh=>"zh", En=>"en");
preference!(Appearance: System=>"system", Light=>"light", Dark=>"dark");
preference!(CloseAction: Hide=>"tray", Quit=>"quit");
preference!(TunStack: Profile=>"profile", System=>"system", Mixed=>"mixed", Mips=>"mips", Gvisor=>"gvisor");
preference!(DelayTest: Http=>"http", Tcp=>"tcp");
preference!(PerAppMode: Off=>"off", Include=>"include", Exclude=>"exclude");

impl SettingsView {
    pub(super) fn read(value: &store::Settings) -> Self {
        Self {
            language: LanguagePref::read(&value.language),
            appearance: Appearance::read(&value.appearance),
            close_action: CloseAction::read(&value.close_action),
            launch_at_login: value.launch_at_login,
            tun: value.tun,
            system_proxy: value.system_proxy,
            mixed_port: f64::from(value.mixed_port),
            allow_lan: value.allow_lan,
            tun_stack: TunStack::read(&value.tun_stack),
            include_all_networks: value.include_all_networks,
            warp_protocol: value.warp_protocol.clone(),
            delay_test: DelayTest::read(&value.delay_test),
            per_app_mode: PerAppMode::read(&value.per_app_mode),
            per_app_packages: value.per_app_packages.clone(),
            notifications: value.notifications,
            tunnel_settings: value.tunnel_settings.clone(),
            network_settings: value.network_settings.clone(),
            desktop_settings: value.desktop_settings.clone(),
        }
    }
}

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
    #[test]
    fn secrets_keep_to_the_apps_own_keys() {
        assert_eq!(super::secret_key("tunnel.front.password").unwrap(), "settings.tunnel.front.password");
        assert_eq!(super::secret_key("network.network-3.secret").unwrap(), "settings.network.network-3.secret");
        for key in ["session.token", "tunnel.", "network", "tunnel.a b", "network.x/y", ""] {
            assert!(super::secret_key(key).is_err(), "{key}");
        }
        assert!(super::secret_key(&format!("tunnel.{}", "x".repeat(128))).is_err());
    }
}
