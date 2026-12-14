use super::*;
use std::sync::OnceLock;
use tokio::{runtime::Handle, sync::watch};

/// Shared host handles for services not yet exposed by the application facade.
pub struct Services {
    pub runtime: Handle,
    pub library: Arc<profiles::Library>,
    pub backend: Arc<dyn client::KernelBackend>,
    pub settings: store::SettingsStore,
    pub db: Arc<store::Database>,
    pub provider: Arc<dyn accounts::ProviderApi>,
}

static SERVICES: OnceLock<Services> = OnceLock::new();
pub(super) static TUNNEL: std::sync::LazyLock<watch::Sender<TunnelState>> =
    std::sync::LazyLock::new(|| watch::Sender::new(TunnelState::unavailable()));

/// Supply the host's existing handles once, before opening the first surface.
pub fn install_services(services: Services) -> Result<(), String> {
    let mode = app::saved_mode(&services.settings.current());
    SERVICES
        .set(services)
        .map_err(|_| "already_installed".to_owned())?;
    TUNNEL.send_modify(|state| state.mode = mode.into());
    Ok(())
}

impl From<app::Mode> for Mode {
    fn from(mode: app::Mode) -> Self {
        match mode {
            app::Mode::Rule => Self::Rule,
            app::Mode::Global => Self::Global,
            app::Mode::Direct => Self::Direct,
        }
    }
}

impl From<Mode> for app::Mode {
    fn from(mode: Mode) -> Self {
        match mode {
            Mode::Rule => Self::Rule,
            Mode::Global => Self::Global,
            Mode::Direct => Self::Direct,
        }
    }
}

pub(super) fn services() -> Result<&'static Services, String> {
    if let Some(host) = SERVICES.get() {
        return Ok(host);
    }
    let app = app::App::try_global().ok_or("unavailable")?;
    Ok(SERVICES.get_or_init(|| {
        let (runtime, library) = app.binding_handles();
        let deps = library.dependencies();
        Services {
            runtime,
            backend: deps.backend.clone(),
            db: deps.db.clone(),
            settings: deps.settings.clone(),
            provider: deps.provider_api.clone(),
            library,
        }
    }))
}

impl From<&app::TunnelState> for TunnelState {
    fn from(state: &app::TunnelState) -> Self {
        Self {
            phase: match state.phase {
                app::Phase::Idle => Phase::Idle,
                app::Phase::Connecting => Phase::Connecting,
                app::Phase::Connected => Phase::Connected,
                app::Phase::Disconnecting => Phase::Disconnecting,
                app::Phase::Recovering => Phase::Recovering,
                app::Phase::RecoveryFailed => Phase::RecoveryFailed,
                app::Phase::OtherUser => Phase::OtherUser,
                app::Phase::Unavailable => Phase::Unavailable,
                app::Phase::NeedsApproval => Phase::NeedsApproval,
                app::Phase::NeedsReboot => Phase::NeedsReboot,
            },
            mode: state.mode.into(),
            takeover: match state.takeover {
                app::Takeover::Settings => Takeover::Settings,
                app::Takeover::Tun => Takeover::Tun,
                app::Takeover::None => Takeover::None,
            },
            started_at_ms: state.started_at_ms as f64,
            tun_enabled: state.tun_enabled,
            system_proxy_enabled: state.system_proxy_enabled,
            can_take_over: state.can_take_over,
            core_available: state.core_available,
            traffic: Traffic {
                up: state.traffic.up as f64,
                down: state.traffic.down as f64,
                up_total: state.traffic.up_total as f64,
                down_total: state.traffic.down_total as f64,
            },
            history: History {
                up: state.history.up.map(|sample| sample as f64).into(),
                down: state.history.down.map(|sample| sample as f64).into(),
            },
            last_error: state.last_error.as_ref().map(|error| AppError {
                code: error.code.clone(),
                message: error.code.clone(),
                retryable: error.retryable,
                retry_after_s: error.retry_after_s,
            }),
        }
    }
}

pub(super) async fn run<
    Output: Send + 'static,
    Task: Future<Output = Result<Output, app::AppError>> + Send + 'static,
>(
    command: impl FnOnce(&'static Services) -> Task,
) -> Result<Output, String> {
    let host = services()?;
    host.runtime
        .spawn(command(host))
        .await
        .map_err(|error| {
            if error.is_cancelled() {
                "cancelled"
            } else {
                "internal_error"
            }
        })?
        .map_err(|error| error.code)
}

pub(super) fn bridge<Input: 'static, Output: PartialEq + 'static>(
    mut source: watch::Receiver<Input>,
    project: impl Fn(&Input) -> Output + 'static,
) -> Signal<Output> {
    let output = signal(project(&source.borrow_and_update()));
    spawn(async move {
        while source.changed().await.is_ok() {
            let next = project(&source.borrow_and_update());
            output.set(next);
        }
    });
    output
}

impl From<app::AppEvent> for Event {
    fn from(value: app::AppEvent) -> Self {
        let (kind, link) = match value {
            app::AppEvent::LinkReceived(action) => (EventKind::Link, Some(action.into())),
            app::AppEvent::ShowWindow => (EventKind::ShowWindow, None),
            app::AppEvent::SystemProxyUnavailable => (EventKind::SystemProxyUnavailable, None),
            app::AppEvent::RestoreCompleted => (EventKind::RestoreCompleted, None),
        };
        Self { kind, link }
    }
}

impl From<app::LinkAction> for LinkAction {
    fn from(action: app::LinkAction) -> Self {
        Self {
            kind: match action.kind {
                app::LinkKind::Install => LinkKind::Install,
                app::LinkKind::Provider => LinkKind::Provider,
                app::LinkKind::Ignored => LinkKind::Ignored,
            },
            origin: action.origin,
            name: action.name,
            handle: action.handle,
        }
    }
}

impl TunnelState {
    fn unavailable() -> Self {
        Self {
            phase: Phase::Unavailable,
            mode: Mode::Rule,
            started_at_ms: 0.,
            tun_enabled: false,
            system_proxy_enabled: false,
            takeover: Takeover::None,
            can_take_over: false,
            core_available: false,
            traffic: Traffic {
                up: 0.,
                down: 0.,
                up_total: 0.,
                down_total: 0.,
            },
            history: History {
                up: vec![0.; 40],
                down: vec![0.; 40],
            },
            last_error: None,
        }
    }
}

pub(super) enum Command {
    Start,
    Stop,
    Toggle,
    Mode(Mode),
    Tun(bool),
    Proxy(bool),
    Deactivate,
    Refresh,
}

impl Services {
    async fn refresh(&self) -> Result<(), app::AppError> {
        use client::{RecoveryState, RunState};
        let caps = self.backend.capabilities();
        let mut state = TunnelState::unavailable();
        let saved = app::saved_mode(&self.settings.current());
        state.mode = saved.into();
        state.can_take_over = caps.can_take_over;
        state.core_available = self.backend.core_available();
        if self.backend.get_info().await?.ownership == client::Ownership::Other {
            state.phase = Phase::OtherUser;
            TUNNEL.send_replace(state);
            return Ok(());
        }
        let status = self.backend.get_status().await?;
        state.phase = match (status.recovery_state, status.state) {
            (RecoveryState::Failed, _) => Phase::RecoveryFailed,
            (
                RecoveryState::Sleeping | RecoveryState::WaitingNetwork | RecoveryState::Connecting,
                _,
            ) => Phase::Recovering,
            (_, RunState::Running) => Phase::Connected,
            (_, RunState::Starting) => Phase::Connecting,
            (_, RunState::Stopping) => Phase::Disconnecting,
            (_, RunState::Stopped) => Phase::Idle,
            _ => Phase::Unavailable,
        };
        state.takeover = match caps.takeover {
            client::Takeover::Settings => Takeover::Settings,
            client::Takeover::Tun => Takeover::Tun,
            client::Takeover::None => Takeover::None,
        };
        state.started_at_ms = status.started_at_unix_ms as f64;
        state.tun_enabled = status.tun_enabled;
        state.system_proxy_enabled = status.system_proxy_enabled;
        if state.phase == Phase::Connected {
            let previous = TUNNEL.borrow().clone();
            if previous.phase == Phase::Connected && previous.started_at_ms == state.started_at_ms {
                state.mode = status.mode.into();
            } else if status.mode != saved {
                self.backend.set_mode(saved).await?;
            }
            if previous.started_at_ms == state.started_at_ms {
                state.history = previous.history;
                state.traffic = previous.traffic;
            }
            for sample in self.backend.poll_traffic().await.unwrap_or_default() {
                state.traffic = Traffic {
                    up: sample.up_bps as f64,
                    down: sample.down_bps as f64,
                    up_total: sample.up_total as f64,
                    down_total: sample.down_total as f64,
                };
                state.history.up.rotate_left(1);
                state.history.down.rotate_left(1);
                state.history.up[39] = state.traffic.up;
                state.history.down[39] = state.traffic.down;
            }
        }
        TUNNEL.send_replace(state);
        Ok(())
    }

    async fn execute(&self, command: Command) -> Result<(), app::AppError> {
        let tunnel = &self.library.tunnel;
        match command {
            Command::Start => tunnel.start().await?,
            Command::Stop => tunnel.stop().await?,
            Command::Toggle => match self.backend.get_status().await?.state {
                client::RunState::Running | client::RunState::Starting => tunnel.stop().await?,
                _ => tunnel.start().await?,
            },
            Command::Mode(mode) => {
                let live = TUNNEL.borrow().phase == Phase::Connected;
                let backend = live.then_some(self.backend.as_ref());
                app::change_mode(&self.settings, backend, mode.into()).await?;
                TUNNEL.send_modify(|state| state.mode = mode);
                return Ok(());
            }
            Command::Tun(on) => {
                tunnel.set_tun(on).await?;
                self.settings.update(store::SettingsPatch {
                    tun: Some(on),
                    ..Default::default()
                })?;
            }
            Command::Proxy(on) => {
                tunnel.set_system_proxy(on).await?;
                self.settings.update(store::SettingsPatch {
                    system_proxy: Some(on),
                    ..Default::default()
                })?;
            }
            Command::Deactivate => tunnel.deactivate_extension().await?,
            Command::Refresh => (),
        }
        self.refresh().await
    }
}

pub(super) async fn tunnel(command: Command) -> Result<(), String> {
    if let Some(app) = app::App::try_global() {
        let tunnel = &app.tunnel;
        return match command {
            Command::Start => tunnel.connect().await,
            Command::Stop => tunnel.disconnect().await,
            Command::Toggle => tunnel.toggle().await,
            Command::Mode(mode) => tunnel.set_mode(mode.into()).await,
            Command::Tun(on) => tunnel.set_tun(on).await,
            Command::Proxy(on) => tunnel.set_system_proxy(on).await,
            Command::Deactivate => tunnel.deactivate_extension().await,
            Command::Refresh => tunnel.refresh().await,
        }
        .map_err(|error| error.code);
    }
    static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    run(|host| async move {
        let _guard = LOCK.lock().await;
        let result = host.execute(command).await;
        if let Err(error) = &result {
            TUNNEL.send_modify(|state| {
                state.phase = match error.code.as_str() {
                    "owned_by_other_user" => Phase::OtherUser,
                    "extension_needs_approval" => Phase::NeedsApproval,
                    "extension_needs_reboot" => Phase::NeedsReboot,
                    "service_unavailable" | "connection_closed" => Phase::Unavailable,
                    _ => state.phase,
                };
                state.last_error = Some(AppError {
                    code: error.code.clone(),
                    message: if error.code == "invalid_config" {
                        error.message.clone()
                    } else {
                        error.code.clone()
                    },
                    retryable: error.retryable,
                    retry_after_s: error.retry_after_s,
                })
            });
        }
        result
    })
    .await
}
