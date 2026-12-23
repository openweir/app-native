use super::*;
#[cfg(test)]
pub(crate) mod tests;
use client::{ErrorCode, HostStatus, RecoveryState, RunState, TrafficSample};
use std::sync::{
    Weak,
    atomic::{AtomicBool, AtomicU64, Ordering},
};
use tokio::{
    sync::{Mutex, Notify},
    time::{Duration, Instant, sleep, timeout},
};

const EMPTY: Traffic = Traffic {
    up: 0,
    down: 0,
    up_total: 0,
    down_total: 0,
};
const BLANK: History = History {
    up: [0; 40],
    down: [0; 40],
};

pub use profiles::saved_mode;

async fn apply_mode(backend: &dyn KernelBackend, mode: Mode) {
    let mut delay = Duration::from_millis(250);
    loop {
        if let Ok(status) = backend.get_status().await {
            match phase(&status) {
                Phase::Connected | Phase::Recovering => {
                    if status.mode == mode {
                        return;
                    }
                    if backend.set_mode(mode).await.is_ok()
                        && backend
                            .get_status()
                            .await
                            .is_ok_and(|current| current.mode == mode)
                    {
                        return;
                    }
                }
                Phase::Connecting => {}
                _ if status.state == RunState::Unspecified => {}
                _ => return,
            }
        }
        sleep(delay).await;
        delay = (delay * 2).min(Duration::from_secs(5));
    }
}

fn save_mode(settings: &store::SettingsStore, mode: Mode) -> Result<(), AppError> {
    let value = match mode {
        Mode::Rule => "rule",
        Mode::Global => "global",
        Mode::Direct => "direct",
    };
    settings.update(store::SettingsPatch {
        mode: Some(value.into()),
        ..Default::default()
    })?;
    Ok(())
}

fn phase(status: &HostStatus) -> Phase {
    match status.recovery_state {
        RecoveryState::Failed => Phase::RecoveryFailed,
        RecoveryState::None => match status.state {
            RunState::Starting => Phase::Connecting,
            RunState::Running => Phase::Connected,
            RunState::Stopping => Phase::Disconnecting,
            _ => Phase::Idle,
        },
        _ => Phase::Recovering,
    }
}

fn pace(visible: bool, rates: bool, quiet: bool, phase: Phase, login: bool) -> Duration {
    Duration::from_secs(
        if visible
            || login
            || matches!(
                phase,
                Phase::Connecting | Phase::Disconnecting | Phase::Recovering
            )
        {
            1
        } else if rates && phase == Phase::Connected {
            if quiet { 5 } else { 1 }
        } else {
            30
        },
    )
}

impl TunnelState {
    fn sample(&mut self, sample: Option<TrafficSample>) {
        self.traffic = sample.map_or(EMPTY, |sample| Traffic {
            up: sample.up_bps,
            down: sample.down_bps,
            up_total: sample.up_total,
            down_total: sample.down_total,
        });
        self.history.up.rotate_left(1);
        self.history.down.rotate_left(1);
        self.history.up[39] = self.traffic.up;
        self.history.down[39] = self.traffic.down;
    }
}

pub(super) struct Session {
    pub panel: PolicyPanel,
    state: watch::Sender<TunnelState>,
    backend: Arc<dyn KernelBackend>,
    helper: bool,
    settings: store::SettingsStore,
    visible: watch::Receiver<bool>,
    rates: watch::Receiver<bool>,
    reads: Mutex<Result<(), AppError>>,
    generation: AtomicU64,
    action: Mutex<()>,
    pending_mode: Mutex<Option<tokio::sync::oneshot::Sender<()>>>,
    login: AtomicBool,
    wake: Notify,
}

impl Session {
    pub(super) fn subscribe_state(&self) -> watch::Receiver<TunnelState> {
        self.state.subscribe()
    }

    fn publish(&self, mut state: TunnelState) {
        self.state.send_if_modified(|current| {
            state.mode = self.settings.with(saved_mode);
            std::mem::replace(current, state) != *current
        });
    }

    async fn read(&self, groups_due: bool) -> Result<(), AppError> {
        let status = self.backend.get_status().await?;
        self.read_status(status, groups_due).await
    }

    async fn read_status(&self, status: HostStatus, groups_due: bool) -> Result<(), AppError> {
        let mut state = self.state.borrow().clone();
        let was_connected = state.phase == Phase::Connected;
        let (tun, system_proxy, saved) = self
            .settings
            .with(|s| (s.tun, s.system_proxy, saved_mode(s)));
        let running = status.state == RunState::Running;
        if !matches!(state.phase, Phase::NeedsApproval | Phase::NeedsReboot)
            || phase(&status) != Phase::Idle
        {
            if matches!(
                state.phase,
                Phase::Unavailable
                    | Phase::OtherUser
                    | Phase::RecoveryFailed
                    | Phase::NeedsApproval
                    | Phase::NeedsReboot
            ) {
                state.last_error = None;
            }
            state.phase = phase(&status);
        }
        if state.phase == Phase::RecoveryFailed {
            state.last_error = Some(AppError::new(
                "recovery_failed",
                &status.recovery_error,
                true,
            ));
        }
        if status.state != RunState::Stopped || status.recovery_state != RecoveryState::None {
            self.login.store(false, Ordering::Release);
        }
        state.can_take_over = false;
        state.core_available = self.backend.core_available();
        state.tun_enabled = if running { status.tun_enabled } else { tun };
        state.system_proxy_enabled = if running {
            status.system_proxy_enabled
        } else {
            system_proxy
        };
        let started = state.started_at_ms != status.started_at_unix_ms;
        let changed = state.mode != saved || started;
        state.started_at_ms = status.started_at_unix_ms;
        let mut fetch = false;
        let visible = *self.visible.borrow();
        if !visible && !*self.rates.borrow() {
            state.history = BLANK;
            state.traffic = EMPTY;
        } else if state.phase == Phase::Connected {
            for sample in self.backend.poll_traffic().await? {
                state.sample(Some(sample));
            }
            fetch = visible && (groups_due || changed || !was_connected);
        } else {
            state.sample(None);
        }
        match self.panel.refresh(running, fetch).await {
            Err(error) if error.code() == "busy" => {}
            result => result?,
        }
        self.publish(state);
        Ok(())
    }

    async fn poll(&self, groups: bool) -> Result<(), AppError> {
        self.generation.fetch_add(1, Ordering::Release);
        let result = self.read(groups).await;
        if let Err(error) = &result {
            let mut state = self.state.borrow().clone();
            let other = error.code() == "owned_by_other_user";
            if other {
                self.login.store(false, Ordering::Release);
            }
            state.phase = if other {
                Phase::OtherUser
            } else {
                Phase::Unavailable
            };
            state.can_take_over = other && self.helper && self.backend.capabilities().can_take_over;
            state.core_available = false;
            state.started_at_ms = 0;
            state.last_error = Some(error.clone());
            state.traffic = EMPTY;
            state.history = BLANK;
            let _ = self.panel.refresh(false, false).await;
            self.publish(state);
        }
        result
    }

    pub async fn refresh(&self) -> Result<(), AppError> {
        let before = self.generation.load(Ordering::Acquire);
        let mut last = self.reads.lock().await;
        if before == self.generation.load(Ordering::Acquire) {
            *last = self.poll(true).await;
        }
        last.clone()
    }

    async fn monitor(
        self: Arc<Self>,
        mut previous: store::Settings,
        mut preferences: watch::Receiver<store::Settings>,
        mut library: watch::Receiver<profiles::LibraryState>,
    ) {
        let mut visible = self.visible.clone();
        let mut rates = self.rates.clone();
        let mut ticks = 0;
        let mut immediate = *visible.borrow_and_update() || self.login.load(Ordering::Acquire);
        let mut edits = self.panel.edits();
        let mut choices = self.panel.choice_events();
        library.mark_changed();
        loop {
            if !immediate {
                let interval = {
                    let state = self.state.borrow();
                    let quiet =
                        state.history.up[35..] == [0; 5] && state.history.down[35..] == [0; 5];
                    pace(
                        *visible.borrow(),
                        *rates.borrow(),
                        quiet,
                        state.phase,
                        self.login.load(Ordering::Acquire),
                    )
                };
                tokio::select! {
                    changed = choices.changed() => {
                        if changed.is_err() { return; }
                        self.panel.republish().await;
                        continue;
                    },
                    changed = edits.changed() => {
                        if changed.is_err() { return; }
                        library.mark_changed();
                        continue;
                    },
                    changed = library.changed() => {
                        if changed.is_err() { return; }
                        let _guard = self.reads.lock().await;
                        let state = self.state.borrow().clone();
                        let live = state.phase == Phase::Connected;
                        let fetch = !live || *self.visible.borrow();
                        let _ = self.panel.refresh(live, fetch).await;
                        continue;
                    },
                    _ = sleep(interval) => {},
                    _ = self.wake.notified() => ticks = 0,
                    changed = visible.changed() => {
                        if changed.is_err() { return; }
                        ticks = 0;
                    },
                    changed = rates.changed() => {
                        if changed.is_err() { return; }
                        ticks = 0;
                    },
                    changed = preferences.changed() => {
                        if changed.is_err() { return; }
                        let next = preferences.borrow_and_update().clone();
                        if previous.delay_test != next.delay_test {
                            let _ = self.panel.reconcile().await;
                        } else if previous.sort_by_latency != next.sort_by_latency {
                            self.panel.republish().await;
                        }
                        if previous.network_settings != next.network_settings {
                            library.mark_changed();
                        }
                        previous.mode.clone_from(&next.mode);
                        if previous == next { continue; }
                        previous = next;
                        ticks = 0;
                    }
                }
            }
            immediate = false;
            let mut last = self.reads.lock().await;
            *last = self.poll(ticks == 0).await;
            ticks = (ticks + 1) % 5;
        }
    }
}

#[derive(Clone, Copy)]
enum Action {
    Connect,
    Disconnect,
    Toggle,
    Tun(bool),
    Proxy(bool),
    TakeOver,
    Deactivate,
    Login,
}

#[derive(Clone)]
pub struct TunnelService {
    pub(super) _shared: Arc<Shared>,
    pub(super) session: Arc<Session>,
}

impl TunnelService {
    pub(super) fn new(shared: Arc<Shared>) -> Self {
        let capabilities = shared.backend.capabilities();
        let settings = shared._settings.current();
        let login = shared.config.launched_at_login
            && matches!(
                shared.config.platform,
                ClientPlatform::Windows | ClientPlatform::Linux
            )
            && shared.config.login_item.available();
        let session = Arc::new(Session {
            panel: PolicyPanel::new(shared._library.clone()),
            state: watch::Sender::new(TunnelState {
                phase: Phase::Idle,
                mode: saved_mode(&settings),
                started_at_ms: 0,
                tun_enabled: settings.tun,
                system_proxy_enabled: settings.system_proxy,
                takeover: capabilities.takeover,
                can_take_over: false,
                core_available: shared.backend.core_available(),
                traffic: EMPTY,
                history: BLANK,
                last_error: None,
            }),
            backend: shared.backend.clone(),
            helper: shared.config.elevated_helper.is_some(),
            settings: shared._settings.clone(),
            visible: shared.foreground.subscribe(),
            rates: shared.tray_rates.subscribe(),
            reads: Mutex::new(Ok(())),
            generation: AtomicU64::new(0),
            action: Mutex::new(()),
            pending_mode: Mutex::new(None),
            login: AtomicBool::new(login),
            wake: Notify::new(),
        });
        shared.handle.spawn(session.clone().monitor(
            settings,
            shared._settings.subscribe(),
            shared._library.state(),
        ));
        if login {
            shared.handle.spawn(Self::login_at_launch(
                Arc::downgrade(&shared),
                session.clone(),
                shared.config.login_item.clone(),
                Instant::now() + Duration::from_secs(60),
            ));
        }
        Self {
            _shared: shared,
            session,
        }
    }

    /// Catches up with a tunnel that ran before the app, or that iOS started, once it is connected
    /// and when the app is opened: a phone that was locked could not read the login.
    pub(super) async fn keep_current(self) {
        let mut state = self.session.subscribe_state();
        let mut visible = self._shared.foreground.subscribe();
        let (mut seen, mut due) = (0, true);
        loop {
            let started = {
                let state = state.borrow_and_update();
                if state.phase == Phase::Connected {
                    state.started_at_ms
                } else {
                    0
                }
            };
            due |= started != seen;
            seen = started;
            if due && started != 0 {
                due = false;
                let _ = self._shared._library.tunnel.catch_up().await;
            }
            tokio::select! {
                changed = state.changed() => if changed.is_err() { return },
                changed = visible.changed() => {
                    if changed.is_err() { return; }
                    due |= *visible.borrow_and_update();
                }
            }
        }
    }

    async fn login_at_launch(
        shared: Weak<Shared>,
        session: Arc<Session>,
        item: Arc<dyn LoginItem>,
        deadline: Instant,
    ) {
        let attempt = async {
            let result = tokio::task::spawn_blocking(move || item.status()).await;
            match result {
                Ok(Ok(status)) if status.enabled && !status.needs_approval => (),
                Ok(Ok(_)) => return false,
                _ => {
                    if session.login.swap(false, Ordering::AcqRel) {
                        session.state.send_modify(|state| {
                            state.last_error = Some(AppError::new(
                                "login_item_failed",
                                "Cannot read login item",
                                false,
                            ));
                        });
                    }
                    return false;
                }
            }
            if !session.login.load(Ordering::Acquire) {
                return false;
            }
            if session.refresh().await.is_err() {
                let mut state = session.state.subscribe();
                let _ = state
                    .wait_for(|snapshot| snapshot.phase != Phase::Unavailable)
                    .await;
            }
            true
        };
        if matches!(tokio::time::timeout_at(deadline, attempt).await, Ok(true))
            && session.login.load(Ordering::Acquire)
            && let Some(_shared) = shared.upgrade()
        {
            let service = Self {
                _shared,
                session: session.clone(),
            };
            let _ = service.perform(Action::Login).await;
        }
        session.login.store(false, Ordering::Release);
    }
    pub fn state(&self) -> watch::Receiver<TunnelState> {
        let receiver = self.session.state.subscribe();
        if !*self.session.visible.borrow() {
            self.session.wake.notify_one();
        }
        receiver
    }

    pub async fn refresh(&self) -> Result<(), AppError> {
        let session = self.session.clone();
        self._shared
            .run(async move { session.refresh().await })
            .await
    }

    pub(super) fn cancel_login(&self) {
        self.session.login.store(false, Ordering::Release);
    }

    pub(super) async fn quit(&self, reason: QuitReason) -> QuitOutcome {
        self.session.login.store(false, Ordering::Release);
        self._shared.quit(reason, self.session.clone()).await
    }

    async fn command(&self, action: Action) -> Result<(), AppError> {
        if matches!(
            action,
            Action::Connect | Action::Disconnect | Action::Toggle | Action::Deactivate
        ) {
            self.session.login.store(false, Ordering::Release);
        }
        let service = self.clone();
        self._shared
            .run(async move { service.perform(action).await })
            .await
    }

    async fn perform(&self, action: Action) -> Result<(), AppError> {
        let session = &self.session;
        if matches!(action, Action::Disconnect) {
            session.pending_mode.lock().await.take();
        }
        let busy = match session.action.try_lock() {
            Ok(guard) => guard,
            Err(_) if matches!(action, Action::Disconnect | Action::Toggle) => {
                if session.backend.get_status().await?.state == RunState::Starting {
                    // Start holds both the action and profile locks until the service replies.
                    session.pending_mode.lock().await.take();
                    session.backend.stop().await?;
                    let mut last = session.reads.lock().await;
                    session.state.send_modify(|state| state.last_error = None);
                    *last = session.poll(true).await;
                    return last.clone();
                }
                session.action.lock().await
            }
            Err(_) => {
                return Err(AppError::new(
                    "extension_busy",
                    "Tunnel operation in progress",
                    true,
                ));
            }
        };
        let mut last = session.reads.lock().await;
        let previous = session.state.borrow().clone();
        let action = match action {
            Action::Login if !session.login.swap(false, Ordering::AcqRel) => return Ok(()),
            Action::Connect | Action::Disconnect | Action::Toggle | Action::Login => {
                let status = session.backend.get_status().await?;
                if status.state == RunState::Unspecified {
                    return Err(AppError::new(
                        "service_unavailable",
                        "Unknown tunnel state",
                        true,
                    ));
                }
                let on = matches!(status.state, RunState::Starting | RunState::Running)
                    || phase(&status) == Phase::Recovering;
                match action {
                    Action::Login if phase(&status) != Phase::Idle => return Ok(()),
                    Action::Connect if on => return session.read_status(status, false).await,
                    Action::Disconnect if !on && status.recovery_state == RecoveryState::None => {
                        return session.read_status(status, false).await;
                    }
                    Action::Disconnect => Action::Disconnect,
                    Action::Toggle if on => Action::Disconnect,
                    _ => Action::Connect,
                }
            }
            other => other,
        };
        session.state.send_modify(|state| {
            state.last_error = None;
            state.phase = match action {
                Action::Connect => Phase::Connecting,
                Action::Disconnect => Phase::Disconnecting,
                _ => state.phase,
            };
        });
        let result = self.apply(action, previous.can_take_over).await;
        drop(busy);
        if let Err(error) = result {
            let mut state = previous;
            state.phase = match error.code() {
                "extension_needs_approval" => Phase::NeedsApproval,
                "extension_needs_reboot" => Phase::NeedsReboot,
                _ => state.phase,
            };
            state.last_error = Some(error.clone());
            session.publish(state);
            return Err(error);
        }
        *last = session.poll(true).await;
        last.clone()
    }

    async fn apply(&self, action: Action, can_take_over: bool) -> Result<(), AppError> {
        let shared = &self._shared;
        let tunnel = &shared._library.tunnel;
        let mut unavailable = tunnel.system_proxy_unavailable();
        let result: Result<(), AppError> = async {
            match action {
                Action::Connect => tunnel.start().await?,
                Action::Disconnect => {
                    self.session.pending_mode.lock().await.take();
                    tunnel.stop().await?;
                }
                Action::Tun(on) => {
                    tunnel.set_tun(on).await?;
                    shared._settings.update(store::SettingsPatch {
                        tun: Some(on),
                        ..Default::default()
                    })?;
                }
                Action::Proxy(on) => {
                    tunnel.set_system_proxy(on).await?;
                    shared._settings.update(store::SettingsPatch {
                        system_proxy: Some(on),
                        ..Default::default()
                    })?;
                }
                Action::TakeOver => {
                    let helper = shared
                        .config
                        .elevated_helper
                        .as_deref()
                        .filter(|_| can_take_over)
                        .ok_or_else(|| {
                            AppError::new("not_authorized", "Takeover unavailable", false)
                        })?;
                    if let Err(error) = shared.backend.take_over(helper).await
                        && error.code != ErrorCode::Cancelled
                    {
                        return Err(error.into());
                    }
                }
                Action::Deactivate => {
                    if !shared.backend.capabilities().can_manage_extension {
                        return Err(AppError::new(
                            "unsupported_method",
                            "No system extension",
                            false,
                        ));
                    }
                    self.session.pending_mode.lock().await.take();
                    tunnel.deactivate_extension().await?;
                }
                Action::Toggle | Action::Login => unreachable!(),
            }
            Ok(())
        }
        .await;
        if unavailable.has_changed().unwrap_or(false) && *unavailable.borrow_and_update() {
            let _ = shared.events.send(AppEvent::SystemProxyUnavailable);
        }
        result
    }

    pub async fn connect(&self) -> Result<(), AppError> {
        self.command(Action::Connect).await
    }
    pub async fn disconnect(&self) -> Result<(), AppError> {
        self.command(Action::Disconnect).await
    }
    pub async fn toggle(&self) -> Result<(), AppError> {
        self.command(Action::Toggle).await
    }
    pub async fn set_mode(&self, mode: Mode) -> Result<(), AppError> {
        let session = self.session.clone();
        let library = self._shared._library.clone();
        self._shared
            .run(async move {
                let mut pending = session.pending_mode.lock().await;
                save_mode(&session.settings, mode)?;
                let (cancel, cancelled) = tokio::sync::oneshot::channel();
                *pending = Some(cancel);
                session.state.send_modify(|state| state.mode = mode);
                session.panel.show_mode(mode).await;
                tokio::spawn(async move {
                    tokio::select! {
                        biased;
                        _ = cancelled => {}
                        _ = async {
                            library.tunnel.wait_for_load().await;
                            apply_mode(library.dependencies().backend.as_ref(), mode).await;
                        } => {}
                    }
                });
                Ok(())
            })
            .await
    }
    pub async fn set_tun(&self, on: bool) -> Result<(), AppError> {
        self.command(Action::Tun(on)).await
    }
    pub async fn set_system_proxy(&self, on: bool) -> Result<(), AppError> {
        self.command(Action::Proxy(on)).await
    }
    pub async fn take_over(&self) -> Result<(), AppError> {
        self.command(Action::TakeOver).await
    }
    pub async fn deactivate_extension(&self) -> Result<(), AppError> {
        self.command(Action::Deactivate).await
    }
    /// A stopped core has no answers to forget.
    pub async fn flush_dns_cache(&self) -> Result<(), AppError> {
        let backend = self.session.backend.clone();
        self._shared
            .run(async move {
                match backend.flush_dns_cache().await {
                    Err(error) if error.code == ErrorCode::NotRunning => Ok(()),
                    other => Ok(other?),
                }
            })
            .await
    }
    pub async fn flush_fake_ip(&self) -> Result<(), AppError> {
        let backend = self.session.backend.clone();
        self._shared
            .run(async move { Ok(backend.flush_fake_ip().await?) })
            .await
    }
}

pub(super) async fn disconnect_to_quit(
    session: &Session,
) -> Result<tokio::sync::MutexGuard<'_, ()>, AppError> {
    timeout(Duration::from_secs(10), async {
        let guard = session.action.lock().await;
        let backend = &session.backend;
        let stop = session.state.borrow().phase == Phase::Connecting
            || match backend.get_status().await {
                Ok(status) => {
                    status.state != RunState::Stopped
                        || status.recovery_state != RecoveryState::None
                }
                Err(error) => !matches!(
                    error.code,
                    ErrorCode::OwnedByOtherUser | ErrorCode::ServiceUnavailable
                ),
            };
        session.pending_mode.lock().await.take();
        if stop {
            backend.stop().await?;
        }
        Ok(guard)
    })
    .await
    .map_err(|_| AppError::new("timeout", "Disconnect timed out", true))?
}
