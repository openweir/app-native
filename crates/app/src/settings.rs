use super::*;
use tokio::sync::Mutex;

#[cfg(test)]
mod tests;

macro_rules! choice {
    ($kind:ident, $default:ident => $fallback:literal, $($variant:ident => $key:literal),+) => {
        impl $kind {
            fn stored(self) -> String {
                match self {
                    Self::$default => $fallback,
                    $(Self::$variant => $key),+
                }.into()
            }
            fn read(value: &str) -> Self {
                match value {
                    $($key => Self::$variant,)+
                    _ => Self::$default,
                }
            }
        }
    };
}
impl LanguagePref {
    fn stored(self) -> String {
        match self {
            Self::System => "system",
            Self::Fixed(language) => language.id(),
        }
        .into()
    }
    fn read(value: &str) -> Self {
        Language::of_tag(value).map_or(Self::System, Self::Fixed)
    }
}
choice!(Appearance, System => "system", Light => "light", Dark => "dark");
choice!(CloseAction, Hide => "tray", Quit => "quit");
choice!(TunStack, Profile => "profile", System => "system", Mixed => "mixed", Mips => "mips", Gvisor => "gvisor");
choice!(DelayTest, Connect => "connect", Tcp => "tcp", Icmp => "icmp");
choice!(PerAppMode, Off => "off", Include => "include", Exclude => "exclude");

impl Default for SettingsView {
    fn default() -> Self {
        let settings = store::Settings::default();
        view(&settings, true, true, true, settings.launch_at_login)
    }
}
fn view(
    current: &store::Settings,
    tray: bool,
    mac: bool,
    proxy: bool,
    login: bool,
) -> SettingsView {
    SettingsView {
        language: LanguagePref::read(&current.language),
        appearance: Appearance::read(&current.appearance),
        close_action: if tray {
            CloseAction::read(&current.close_action)
        } else {
            CloseAction::Quit
        },
        launch_at_login: login,
        tun: current.tun,
        system_proxy: proxy && current.system_proxy,
        mixed_port: current.mixed_port,
        allow_lan: current.allow_lan,
        tun_stack: TunStack::read(&current.tun_stack),
        include_all_networks: mac && current.include_all_networks,
        warp_protocol: current.warp_protocol.clone(),
        url_test_interval: current.url_test_interval,
        url_test_timeout: current.url_test_timeout,
        url_test_tolerance: current.url_test_tolerance,
        url_test_url: current.url_test_url.clone(),
        sort_by_latency: current.sort_by_latency,
        subscription_auto_update: current.subscription_auto_update,
        subscription_update_hours: current.subscription_update_hours,
        delay_test: DelayTest::read(&current.delay_test),
        per_app_mode: PerAppMode::read(&current.per_app_mode),
        per_app_packages: current.per_app_packages.clone(),
        notifications: current.notifications,
        tunnel_settings: current.tunnel_settings.clone(),
        dns_settings: current.dns_settings.clone(),
        network_settings: current.network_settings.clone(),
        desktop_settings: current.desktop_settings.clone(),
    }
}

#[derive(Clone)]
pub struct SettingsService {
    tunnel: TunnelService,
    tray: watch::Receiver<bool>,
    login: watch::Sender<LoginItemStatus>,
    proxy: watch::Sender<bool>,
    writer: Arc<Mutex<()>>,
}

impl SettingsService {
    pub(super) fn new(tunnel: TunnelService, tray: watch::Receiver<bool>) -> Self {
        let shared = &tunnel._shared;
        let mut refused = shared._library.tunnel.system_proxy_unavailable();
        let proxy = watch::Sender::new(!*refused.borrow());
        let available = proxy.clone();
        let store = shared._settings.clone();
        shared.handle.spawn(async move {
            if refused.wait_for(|value| *value).await.is_ok() {
                let _ = store.update(store::SettingsPatch {
                    system_proxy: Some(false),
                    ..Default::default()
                });
                available.send_replace(false);
            }
        });
        let service = Self {
            tunnel,
            tray,
            login: watch::Sender::new(LoginItemStatus {
                enabled: false,
                needs_approval: false,
            }),
            proxy,
            writer: Arc::default(),
        };
        if service.tunnel._shared.config.login_item.available() {
            let initial = service.clone();
            service.tunnel._shared.handle.spawn(async move {
                let _guard = initial.writer.lock().await;
                let _ = initial.registration(None).await;
            });
        }
        service
    }

    pub fn settings(&self) -> watch::Receiver<SettingsView> {
        let shared = &self.tunnel._shared;
        let mac = shared.config.platform == ClientPlatform::MacOs;
        let mut store = shared._settings.subscribe();
        let mut tray = self.tray.clone();
        let mut login = self.login.subscribe();
        let mut proxy = self.proxy.subscribe();
        let snapshot = move |store: &watch::Receiver<store::Settings>,
                             tray: &watch::Receiver<bool>,
                             proxy: &watch::Receiver<bool>,
                             login: &watch::Receiver<LoginItemStatus>| {
            view(
                &store.borrow(),
                *tray.borrow(),
                mac,
                *proxy.borrow(),
                login.borrow().enabled,
            )
        };
        let (sender, receiver) = watch::channel(snapshot(&store, &tray, &proxy, &login));
        shared.handle.spawn(async move {
            loop {
                let changed = tokio::select! {
                    _ = sender.closed() => return,
                    change = store.changed() => change,
                    change = tray.changed() => change,
                    change = login.changed() => change,
                    change = proxy.changed() => change,
                };
                if changed.is_err() {
                    return;
                }
                let next = snapshot(&store, &tray, &proxy, &login);
                sender.send_if_modified(|current| std::mem::replace(current, next) != *current);
            }
        });
        receiver
    }

    pub async fn update(&self, patch: SettingsPatch) -> Result<(), AppError> {
        let service = self.clone();
        self.tunnel
            ._shared
            .run(async move {
                let _guard = service.writer.lock().await;
                service.apply(patch).await
            })
            .await
    }

    /// The password of the shared or the front proxy, in turn with `update`, which saves the rest.
    pub async fn set_proxy_password(&self, key: String, password: String) -> Result<(), AppError> {
        let service = self.clone();
        self.tunnel
            ._shared
            .run(async move {
                let _guard = service.writer.lock().await;
                let tunnel = &service.tunnel._shared._library.tunnel;
                if key == profiles::FRONT_PASSWORD {
                    tunnel.set_front_password(&password).await?;
                } else {
                    tunnel.set_sharing_password(&password).await?;
                }
                Ok(())
            })
            .await
    }

    async fn apply(&self, mut patch: SettingsPatch) -> Result<(), AppError> {
        let shared = &self.tunnel._shared;
        let current = shared._settings.current();
        if patch.mixed_port.is_some_and(|port| port < 1024)
            || patch
                .subscription_update_hours
                .is_some_and(|hours| !(1..=720).contains(&hours))
            || patch
                .warp_protocol
                .as_deref()
                .is_some_and(|value| !matches!(value, "masque-h2" | "masque-h3" | "wireguard"))
            || patch
                .per_app_packages
                .as_ref()
                .is_some_and(|packages| packages.iter().any(|name| name.trim().is_empty()))
        {
            return Err(store::StoreError::Unusable("invalid settings".into()).into());
        }
        if shared.config.platform != ClientPlatform::MacOs {
            patch.include_all_networks = None;
        } else if patch
            .include_all_networks
            .unwrap_or(current.include_all_networks)
        {
            if matches!(patch.tun_stack, Some(TunStack::Mixed | TunStack::System)) {
                patch.tun_stack = None;
            }
            if patch.tun_stack.is_none() && matches!(current.tun_stack.as_str(), "mixed" | "system")
            {
                patch.tun_stack = Some(TunStack::Gvisor);
            }
        }
        let mut candidate = current.patched(store::SettingsPatch {
            url_test_interval: patch.url_test_interval,
            url_test_timeout: patch.url_test_timeout,
            url_test_tolerance: patch.url_test_tolerance,
            url_test_url: patch.url_test_url.clone(),
            ..Default::default()
        })?;
        candidate.mixed_port = patch.mixed_port.unwrap_or(current.mixed_port);
        candidate.allow_lan = patch.allow_lan.unwrap_or(current.allow_lan);
        let preferred = candidate.patched(store::SettingsPatch {
            tunnel_settings: patch.tunnel_settings.clone(),
            dns_settings: patch.dns_settings.clone(),
            ..Default::default()
        })?;
        if profiles::tunnel_preferences_changed(&candidate, &preferred) {
            candidate = preferred;
        }
        if let Some(stack) = patch.tun_stack {
            candidate.tun_stack = stack.stored();
        }
        if let Some(on) = patch.tun {
            self.tunnel.set_tun(on).await?;
        }
        if let Some(on) = patch.system_proxy
            && *self.proxy.borrow()
        {
            self.tunnel.set_system_proxy(on).await?;
        }
        if let Some(on) = patch.launch_at_login {
            self.registration(Some(on)).await?;
        }
        if candidate != current {
            candidate.include_all_networks = patch
                .include_all_networks
                .unwrap_or(current.include_all_networks);
            shared._library.tunnel.apply_preferences(&candidate).await?;
        }
        let networks_changed = patch
            .network_settings
            .as_ref()
            .is_some_and(|value| value != &current.network_settings);
        shared._settings.update(store::SettingsPatch {
            language: patch.language.map(LanguagePref::stored),
            appearance: patch.appearance.map(Appearance::stored),
            close_action: patch
                .close_action
                .filter(|action| *action == CloseAction::Quit || *self.tray.borrow())
                .map(CloseAction::stored),
            mixed_port: patch.mixed_port,
            allow_lan: patch.allow_lan,
            tun_stack: patch.tun_stack.map(TunStack::stored),
            include_all_networks: patch.include_all_networks,
            warp_protocol: patch.warp_protocol,
            url_test_interval: patch.url_test_interval,
            url_test_timeout: patch.url_test_timeout,
            url_test_tolerance: patch.url_test_tolerance,
            url_test_url: patch.url_test_url,
            sort_by_latency: patch.sort_by_latency,
            subscription_auto_update: patch.subscription_auto_update,
            subscription_update_hours: patch.subscription_update_hours,
            delay_test: patch.delay_test.map(DelayTest::stored),
            per_app_mode: patch.per_app_mode.map(PerAppMode::stored),
            per_app_packages: patch.per_app_packages,
            notifications: patch.notifications,
            tunnel_settings: patch.tunnel_settings,
            dns_settings: patch.dns_settings,
            network_settings: patch.network_settings,
            desktop_settings: patch.desktop_settings,
            ..Default::default()
        })?;
        if networks_changed {
            shared._library.tunnel.refresh_networks().await?;
        }
        Ok(())
    }

    async fn registration(&self, on: Option<bool>) -> Result<(), AppError> {
        let shared = &self.tunnel._shared;
        let item = shared.config.login_item.clone();
        let login = self.login.clone();
        let store = shared._settings.clone();
        let tunnel = self.tunnel.clone();
        tokio::task::spawn_blocking(move || {
            let result = match on {
                Some(value) => item.set_enabled(value),
                None => item.status(),
            };
            let state = result.map_err(|error| {
                AppError::new(
                    "login_item_failed",
                    match error {
                        platform::PlatformError::Failed(message) => message,
                        _ => "Login item unavailable".into(),
                    },
                    false,
                )
            })?;
            if !state.enabled {
                tunnel.cancel_login();
            }
            let saved = store.update(store::SettingsPatch {
                launch_at_login: Some(state.enabled),
                ..Default::default()
            });
            let next = LoginItemStatus {
                enabled: state.enabled,
                needs_approval: state.needs_approval,
            };
            login.send_if_modified(|current| std::mem::replace(current, next) != *current);
            saved.map(|_| ()).map_err(AppError::from)
        })
        .await
        .map_err(|_| AppError::new("login_item_failed", "Login item worker stopped", false))?
    }

    pub fn login_item(&self) -> watch::Receiver<LoginItemStatus> {
        self.login.subscribe()
    }
    pub async fn refresh_login_item(&self) -> Result<(), AppError> {
        let service = self.clone();
        self.tunnel
            ._shared
            .run(async move {
                let _guard = service.writer.lock().await;
                service.registration(None).await
            })
            .await
    }
    pub fn open_login_settings(&self) {
        let item = self.tunnel._shared.config.login_item.clone();
        self.tunnel
            ._shared
            .handle
            .spawn_blocking(move || item.open_settings());
    }
    pub fn connects_at_login(&self) -> bool {
        matches!(
            self.tunnel._shared.config.platform,
            ClientPlatform::Windows | ClientPlatform::Linux
        )
    }
    pub async fn set_launch_at_login(&self, on: bool) -> Result<(), AppError> {
        self.update(SettingsPatch {
            launch_at_login: Some(on),
            ..Default::default()
        })
        .await
    }
    pub fn system_proxy_available(&self) -> watch::Receiver<bool> {
        self.proxy.subscribe()
    }
}
