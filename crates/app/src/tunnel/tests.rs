use super::*;
use crate::tests::TempDir;
use client::{
    Capabilities, CompositionReport, Connection, DelayTest, HostInfo, KernelError, LogEntry,
    ProxyGroup, RunOptions, SourceInspection, TunnelConfig,
};
use platform::{PlatformError, autostart::LoginItemStatus};
use std::sync::Mutex as SyncMutex;
use testkit::{FakeKernel, Op};

#[derive(Default)]
pub(crate) struct Host {
    pub inner: FakeKernel,
    failure: SyncMutex<Option<ErrorCode>>,
    recovery: SyncMutex<Option<RecoveryState>>,
    starting: AtomicBool,
    pause_start: AtomicBool,
    extension: AtomicBool,
    pending: AtomicBool,
    blocked: AtomicBool,
    entered: Notify,
    release: Notify,
    refuse: AtomicBool,
    sharing_current: SyncMutex<Option<bool>>,
}
fn error(code: ErrorCode) -> KernelError {
    KernelError {
        code,
        message: "refused".into(),
        retryable: true,
        args: Default::default(),
    }
}
impl Host {
    fn fail(&self, code: Option<ErrorCode>) {
        *self.failure.lock().unwrap() = code;
    }
    fn recover(&self, state: RecoveryState) {
        *self.recovery.lock().unwrap() = Some(state);
    }
    pub fn count(&self, name: &str) -> usize {
        self.inner
            .recorder()
            .calls()
            .iter()
            .filter(|call| call.as_str() == name)
            .count()
    }
    async fn gate(&self) {
        if self.blocked.load(Ordering::Acquire) {
            self.entered.notify_one();
            self.release.notified().await;
        }
    }
}
#[async_trait::async_trait]
impl KernelBackend for Host {
    fn capabilities(&self) -> Capabilities {
        Capabilities {
            can_manage_extension: self.extension.load(Ordering::Acquire),
            ..self.inner.capabilities()
        }
    }
    fn core_available(&self) -> bool {
        self.inner.core_available()
    }
    fn exits(&self) -> Option<&dyn client::ExitsBackend> {
        self.inner.exits()
    }
    async fn get_status(&self) -> Result<HostStatus, KernelError> {
        let mut status = self.inner.get_status().await?;
        if let Some(code) = self.failure.lock().unwrap().clone() {
            return Err(error(code));
        }
        if let Some(state) = *self.recovery.lock().unwrap() {
            status.recovery_state = state;
            status.recovery_error = "offline".into();
        }
        if self.starting.load(Ordering::Acquire) {
            status.state = RunState::Starting;
        }
        Ok(status)
    }
    async fn stop(&self) -> Result<(), KernelError> {
        self.gate().await;
        if self.refuse.load(Ordering::Acquire) {
            return Err(error(ErrorCode::Timeout));
        }
        if self.starting.swap(false, Ordering::AcqRel) {
            self.release.notify_one();
        }
        self.recover(RecoveryState::None);
        self.inner.stop().await
    }
    async fn set_system_proxy(&self, on: bool) -> Result<(), KernelError> {
        if self.refuse.load(Ordering::Acquire) {
            return Err(error(ErrorCode::SystemProxyFailed));
        }
        self.inner.set_system_proxy(on).await
    }
    async fn deactivate_extension(&self, _timeout: Duration) -> Result<(), KernelError> {
        self.gate().await;
        if self.pending.load(Ordering::Acquire) {
            return Err(error(ErrorCode::ExtensionDeactivationPending));
        }
        self.stop().await
    }
    async fn take_over(&self, helper: &dyn ElevatedHelper) -> Result<(), KernelError> {
        self.fail(None);
        self.inner.take_over(helper).await
    }
    async fn close(&self) {
        self.inner.close().await
    }
    async fn set_sharing_current(&self, current: bool) -> Result<(), KernelError> {
        if let Some(note) = &mut *self.sharing_current.lock().unwrap() {
            *note = current;
        }
        Ok(())
    }
    async fn sharing_current(&self) -> Result<Option<bool>, KernelError> {
        Ok(*self.sharing_current.lock().unwrap())
    }
    async fn get_info(&self) -> Result<HostInfo, KernelError> {
        self.inner.get_info().await
    }
    async fn prepare_start(&self, options: &RunOptions) -> Result<(), KernelError> {
        self.inner.prepare_start(options).await
    }
    async fn validate(
        &self,
        config: &TunnelConfig,
    ) -> Result<Option<CompositionReport>, KernelError> {
        self.inner.validate(config).await
    }
    async fn start(&self, config: &TunnelConfig) -> Result<Option<CompositionReport>, KernelError> {
        if self.pause_start.load(Ordering::Acquire) {
            self.starting.store(true, Ordering::Release);
            self.entered.notify_one();
            self.release.notified().await;
            return Err(error(ErrorCode::Cancelled));
        }
        self.inner.start(config).await
    }
    async fn reload(
        &self,
        config: &TunnelConfig,
    ) -> Result<Option<CompositionReport>, KernelError> {
        self.gate().await;
        self.inner.reload(config).await
    }
    async fn set_mode(&self, mode: Mode) -> Result<(), KernelError> {
        if self.refuse.load(Ordering::Acquire) {
            return Err(error(ErrorCode::Timeout));
        }
        self.inner.set_mode(mode).await
    }
    async fn inspect_source(
        &self,
        yaml: &str,
        info_filter: &str,
    ) -> Result<SourceInspection, KernelError> {
        self.inner.inspect_source(yaml, info_filter).await
    }
    async fn list_groups(&self) -> Result<Vec<ProxyGroup>, KernelError> {
        self.inner.list_groups().await
    }
    async fn select_proxy(&self, group: &str, proxy: &str) -> Result<(), KernelError> {
        self.inner.select_proxy(group, proxy).await
    }
    async fn test_delay(
        &self,
        name: &str,
        test: client::DelayTest,
        url: &str,
        timeout_ms: u32,
    ) -> Result<u32, KernelError> {
        self.inner.test_delay(name, test, url, timeout_ms).await
    }
    async fn health_check(&self, group: &str, test: DelayTest) -> Result<(), KernelError> {
        self.inner.health_check(group, test).await
    }
    async fn fetch_via(
        &self,
        proxy: &str,
        request: &client::Fetch,
    ) -> Result<client::Fetched, KernelError> {
        self.inner.fetch_via(proxy, request).await
    }
    async fn poll_traffic(&self) -> Result<Vec<TrafficSample>, KernelError> {
        self.inner.poll_traffic().await
    }
    async fn poll_connections(&self) -> Result<Vec<Connection>, KernelError> {
        self.inner.poll_connections().await
    }
    async fn close_connection(&self, id: &str) -> Result<(), KernelError> {
        self.inner.close_connection(id).await
    }
    async fn close_all_connections(&self) -> Result<(), KernelError> {
        self.inner.close_all_connections().await
    }
    async fn flush_dns_cache(&self) -> Result<(), KernelError> {
        self.inner.flush_dns_cache().await
    }
    async fn flush_fake_ip(&self) -> Result<(), KernelError> {
        self.inner.flush_fake_ip().await
    }
    async fn poll_logs(&self, level: LogLevel) -> Result<Vec<LogEntry>, KernelError> {
        self.inner.poll_logs(level).await
    }
    async fn rule_set_sizes(&self) -> Result<Vec<client::RuleSetSize>, KernelError> {
        self.inner.rule_set_sizes().await
    }
    async fn crash_reports(&self) -> Result<Vec<client::CrashReport>, KernelError> {
        self.inner.crash_reports().await
    }
    async fn clear_crash_reports(&self) -> Result<(), KernelError> {
        self.inner.clear_crash_reports().await
    }
}
struct Item(Option<AtomicBool>);
impl LoginItem for Item {
    fn available(&self) -> bool {
        self.0.is_some()
    }
    fn status(&self) -> Result<LoginItemStatus, PlatformError> {
        let enabled = self.0.as_ref().ok_or(PlatformError::Unavailable)?;
        Ok(LoginItemStatus {
            enabled: enabled.load(Ordering::Acquire),
            needs_approval: false,
        })
    }
    fn set_enabled(&self, on: bool) -> Result<LoginItemStatus, PlatformError> {
        let enabled = self.0.as_ref().ok_or(PlatformError::Unavailable)?;
        enabled.store(on, Ordering::Release);
        self.status()
    }
    fn open_settings(&self) {}
}
struct Helper;
#[async_trait::async_trait]
impl ElevatedHelper for Helper {
    async fn run(&self) -> Result<(), KernelError> {
        Ok(())
    }
}
#[cfg(any(target_os = "macos", target_os = "linux"))]
mod dev_service;

pub(crate) fn config(dir: &TempDir, host: Arc<dyn KernelBackend>) -> AppConfig {
    AppConfig {
        data_dir: dir.0.clone(),
        platform: ClientPlatform::Windows,
        backend: Some(host),
        credentials: Arc::new(store::secrets::MemoryCredentials::default()),
        login_item: Arc::new(Item(None)),
        icloud: None,
        oauth: None,
        ui_languages: vec![],
        launched_at_login: true,
        elevated_helper: None,
    }
}
async fn settled(app: &App) {
    timeout(Duration::from_secs(5), async {
        while app.tunnel.session.login.load(Ordering::Acquire) {
            sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
}
pub(crate) async fn fixture() -> (TempDir, Arc<Host>, Arc<App>) {
    let dir = TempDir::new();
    let host = Arc::new(Host::default());
    let app = App::open(config(&dir, host.clone())).unwrap();
    let path = dir.file(
        "work.yaml",
        "proxies: [{name: Tokyo, type: ss}, {name: Hong Kong, type: ss}]
proxy-groups:
  - {name: Pick, type: select, proxies: [Tokyo, Hong Kong, Auto]}
  - {name: Auto, type: url-test, proxies: [Hong Kong, Tokyo]}
rules: ['MATCH,Pick']\n",
    );
    app.shared
        ._library
        .profiles
        .import_file(&path)
        .await
        .unwrap();
    app.shared
        ._library
        .profiles
        .use_plan("subscription", &[])
        .await
        .unwrap();
    (dir, host, app)
}
fn snapshot(app: &App) -> TunnelState {
    app.tunnel.session.state.borrow().clone()
}

fn login(dir: &TempDir, host: Arc<Host>, enabled: bool, launched: bool) -> Arc<App> {
    let mut options = config(dir, host);
    options.login_item = Arc::new(Item(Some(enabled.into())));
    options.launched_at_login = launched;
    App::open(options).unwrap()
}
async fn wait(app: &App, predicate: impl Fn(&TunnelState) -> bool) {
    let mut receiver = app.tunnel.session.state.subscribe();
    timeout(Duration::from_secs(4), receiver.wait_for(predicate))
        .await
        .unwrap()
        .unwrap();
}
#[tokio::test]
async fn only_enabled_login_launch_connects() {
    for (enabled, launched) in [(true, true), (false, true), (true, false)] {
        let (dir, host, app) = fixture().await;
        app.shared
            ._settings
            .update(store::SettingsPatch {
                launch_at_login: Some(!enabled || !launched),
                ..Default::default()
            })
            .unwrap();
        drop(app);
        let app = login(&dir, host.clone(), enabled, launched);
        settled(&app).await;
        if enabled && launched {
            wait(&app, |state| state.phase == Phase::Connected).await;
            app.tunnel.disconnect().await.unwrap();
        }
        app.tunnel.refresh().await.unwrap();
        assert_eq!(host.count("start"), usize::from(enabled && launched));
    }
}
#[tokio::test]
async fn login_waits_for_service() {
    let (dir, host, app) = fixture().await;
    drop(app);
    host.fail(Some(ErrorCode::ServiceUnavailable));
    let app = login(&dir, host.clone(), true, true);
    wait(&app, |state| state.phase == Phase::Unavailable).await;
    assert_eq!(host.count("start"), 0);
    host.fail(None);
    app.tunnel.refresh().await.unwrap();
    wait(&app, |state| state.phase == Phase::Connected).await;
    assert_eq!(host.count("start"), 1);
}
#[tokio::test]
async fn login_does_not_override_existing_tunnel() {
    for phase in [
        Phase::Connected,
        Phase::OtherUser,
        Phase::Recovering,
        Phase::RecoveryFailed,
    ] {
        let (dir, host, app) = fixture().await;
        match phase {
            Phase::Connected => app.tunnel.connect().await.unwrap(),
            Phase::OtherUser => host.fail(Some(ErrorCode::OwnedByOtherUser)),
            Phase::Recovering => host.recover(RecoveryState::WaitingNetwork),
            _ => host.recover(RecoveryState::Failed),
        }
        drop(app);
        let starts = host.count("start");
        let app = login(&dir, host.clone(), true, true);
        wait(&app, |state| state.phase == phase).await;
        host.fail(None);
        host.recover(RecoveryState::None);
        app.tunnel.refresh().await.unwrap();
        assert_eq!(host.count("start"), starts);
    }
}
#[tokio::test]
async fn pending_login_connection_can_be_cancelled() {
    for (cancel, saved) in [
        ("disconnect", true),
        ("disable", true),
        ("disable", false),
        ("quit", true),
    ] {
        let (dir, host, app) = fixture().await;
        app.shared
            ._settings
            .update(store::SettingsPatch {
                launch_at_login: Some(saved),
                ..Default::default()
            })
            .unwrap();
        drop(app);
        host.fail(Some(ErrorCode::ServiceUnavailable));
        let app = login(&dir, host.clone(), true, true);
        wait(&app, |state| state.phase == Phase::Unavailable).await;
        match cancel {
            "disconnect" => {
                app.tunnel.disconnect().await.unwrap_err();
            }
            "disable" => app.settings.set_launch_at_login(false).await.unwrap(),
            _ => assert_eq!(app.quit(QuitReason::User).await, QuitOutcome::Quit),
        }
        assert!(!app.tunnel.session.login.load(Ordering::Acquire));
        host.fail(None);
        if cancel != "quit" {
            app.tunnel.refresh().await.unwrap();
        }
        assert_eq!(host.count("start"), 0);
    }
}
#[tokio::test(start_paused = true)]
async fn login_deadline_expires_while_service_is_unavailable() {
    let (_dir, host, app) = fixture().await;
    host.fail(Some(ErrorCode::ServiceUnavailable));
    app.tunnel.session.login.store(true, Ordering::Release);
    let deadline = Instant::now() + Duration::from_secs(60);
    TunnelService::login_at_launch(
        Arc::downgrade(&app.shared),
        app.tunnel.session.clone(),
        Arc::new(Item(Some(true.into()))),
        deadline,
    )
    .await;
    assert!(Instant::now() >= deadline);
    assert!(!app.tunnel.session.login.load(Ordering::Acquire));
    host.fail(None);
    app.tunnel.refresh().await.unwrap();
    assert_eq!(host.count("start"), 0);
}
#[tokio::test]
async fn login_failure_is_reported_without_retry() {
    let dir = TempDir::new();
    let host = Arc::new(Host::default());
    let app = login(&dir, host.clone(), true, true);
    wait(&app, |state| state.last_error.is_some()).await;
    let attempts = host.count("prepare_start");
    app.tunnel.refresh().await.unwrap();
    assert_eq!(host.count("prepare_start"), attempts);
    assert_eq!(host.count("start"), 0);
    assert!(snapshot(&app).last_error.is_some());
}
#[tokio::test]
async fn owner_can_cancel_wake_recovery_from_the_home_or_tray() {
    let (_dir, host, app) = fixture().await;
    for recovery in [
        RecoveryState::Sleeping,
        RecoveryState::WaitingNetwork,
        RecoveryState::Connecting,
    ] {
        host.recover(recovery);
        app.tunnel.refresh().await.unwrap();
        assert_eq!(snapshot(&app).phase, Phase::Recovering);
        app.tunnel.toggle().await.unwrap();
        assert_eq!(snapshot(&app).phase, Phase::Idle);
    }
    assert_eq!(host.count("stop"), 3);
}
#[tokio::test]
async fn failed_wake_recovery_explains_the_failure_and_allows_a_new_connection() {
    let (_dir, host, app) = fixture().await;
    host.recover(RecoveryState::Failed);
    app.tunnel.refresh().await.unwrap();
    assert_eq!(snapshot(&app).phase, Phase::RecoveryFailed);
    assert_eq!(snapshot(&app).last_error.unwrap().message, "offline");
    host.recover(RecoveryState::None);
    app.tunnel.connect().await.unwrap();
    assert_eq!(snapshot(&app).phase, Phase::Connected);
}
#[tokio::test]
async fn quitting_disconnects_then_leaves() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    assert_eq!(app.quit(QuitReason::User).await, QuitOutcome::Quit);
    assert!(
        host.inner
            .recorder()
            .calls()
            .ends_with(&["stop".into(), "close".into()])
    );
}
#[tokio::test]
async fn the_installers_quit_leaves_the_tunnel_running() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    assert_eq!(app.quit(QuitReason::Update).await, QuitOutcome::Quit);
    assert_eq!(host.get_status().await.unwrap().state, RunState::Running);
}
#[tokio::test]
async fn quitting_without_a_tunnel_of_ones_own_leaves_at_once() {
    for failure in [
        None,
        Some(ErrorCode::OwnedByOtherUser),
        Some(ErrorCode::ServiceUnavailable),
    ] {
        let (_dir, host, app) = fixture().await;
        host.fail(failure);
        assert_eq!(app.quit(QuitReason::User).await, QuitOutcome::Quit);
        assert_eq!(host.count("stop"), 0);
    }
}
#[tokio::test]
async fn a_failed_disconnect_asks_before_quitting() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    host.refuse.store(true, Ordering::Release);
    assert_eq!(app.quit(QuitReason::User).await, QuitOutcome::Cancelled);
    assert_eq!(host.count("close"), 0);
    host.refuse.store(false, Ordering::Release);
    assert_eq!(app.quit(QuitReason::User).await, QuitOutcome::Quit);
}
#[tokio::test(start_paused = true)]
async fn a_disconnect_that_does_not_end_is_given_up() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    host.blocked.store(true, Ordering::Release);
    let start = Instant::now();
    assert_eq!(
        disconnect_to_quit(&app.tunnel.session)
            .await
            .unwrap_err()
            .code(),
        "timeout"
    );
    assert_eq!(start.elapsed(), Duration::from_secs(10));
}
#[tokio::test]
async fn quitting_cancels_wake_recovery() {
    let (_dir, host, app) = fixture().await;
    host.recover(RecoveryState::WaitingNetwork);
    assert_eq!(app.quit(QuitReason::User).await, QuitOutcome::Quit);
    assert_eq!(host.count("stop"), 1);
}
#[tokio::test]
async fn quitting_sends_the_service_the_stop_that_disconnect_sends() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    app.tunnel.disconnect().await.unwrap();
    assert_eq!(host.count("stop"), 1);
    app.tunnel.connect().await.unwrap();
    app.quit(QuitReason::User).await;
    assert_eq!(host.count("stop"), 2);
}
#[tokio::test]
async fn only_the_users_quit_disconnects() {
    for reason in [
        QuitReason::Logout,
        QuitReason::Shutdown,
        QuitReason::Restart,
        QuitReason::Update,
        QuitReason::User,
    ] {
        let (_dir, host, app) = fixture().await;
        app.tunnel.connect().await.unwrap();
        app.quit(reason).await;
        assert_eq!(host.count("stop"), usize::from(reason == QuitReason::User));
    }
}
#[tokio::test]
async fn deactivation_confirms_and_keeps_profiles_settings_and_credentials() {
    let (_dir, host, app) = fixture().await;
    host.extension.store(true, Ordering::Release);
    app.tunnel.connect().await.unwrap();
    let settings = app.shared._settings.current();
    let credentials = app.shared.config.credentials.clone();
    credentials.write("test", "kept").unwrap();
    app.tunnel.deactivate_extension().await.unwrap();
    assert_eq!(snapshot(&app).phase, Phase::Idle);
    assert_eq!(app.shared._library.state().borrow().list.profiles.len(), 1);
    assert_eq!(app.shared._settings.current(), settings);
    assert_eq!(credentials.read("test").unwrap().unwrap().expose(), "kept");
}
#[tokio::test]
async fn pending_or_failed_deactivation_is_retryable_and_never_claims_completion() {
    let (_dir, host, app) = fixture().await;
    host.extension.store(true, Ordering::Release);
    app.tunnel.connect().await.unwrap();
    host.pending.store(true, Ordering::Release);
    assert_eq!(
        app.tunnel.deactivate_extension().await.unwrap_err().code(),
        "extension_deactivation_pending"
    );
    assert_eq!(snapshot(&app).phase, Phase::Connected);
    host.pending.store(false, Ordering::Release);
    app.tunnel.deactivate_extension().await.unwrap();
    assert_eq!(snapshot(&app).phase, Phase::Idle);
}
#[tokio::test]
async fn maintenance_prevents_duplicate_requests_and_connect_races() {
    let (_dir, host, app) = fixture().await;
    host.extension.store(true, Ordering::Release);
    host.blocked.store(true, Ordering::Release);
    let tunnel = app.tunnel.clone();
    let task = tokio::spawn(async move { tunnel.deactivate_extension().await });
    timeout(Duration::from_secs(3), host.entered.notified())
        .await
        .unwrap();
    assert_eq!(
        app.tunnel.connect().await.unwrap_err().code(),
        "extension_busy"
    );
    app.tunnel.deactivate_extension().await.unwrap_err();
    host.blocked.store(false, Ordering::Release);
    host.release.notify_one();
    task.await.unwrap().unwrap();
    assert_eq!(host.count("start"), 0);
}
#[tokio::test]
async fn other_hosts_do_not_offer_extension_maintenance() {
    let (_dir, host, app) = fixture().await;
    assert_eq!(
        app.tunnel.deactivate_extension().await.unwrap_err().code(),
        "unsupported_method"
    );
    assert_eq!(host.count("stop"), 0);

    let (dir, host, app) = fixture().await;
    app.tunnel.session.login.store(true, Ordering::Release);
    TunnelService::login_at_launch(
        Arc::downgrade(&app.shared),
        app.tunnel.session.clone(),
        Arc::new(Item(None)),
        Instant::now() + Duration::from_secs(60),
    )
    .await;
    assert_eq!(
        snapshot(&app).last_error.unwrap().code(),
        "login_item_failed"
    );
    assert_eq!(host.count("start"), 0);
    drop(app);
    host.inner.fail_next(Op::Start, error(ErrorCode::Timeout));
    let app = login(&dir, host.clone(), true, true);
    wait(&app, |state| state.last_error.is_some()).await;
    app.tunnel.refresh().await.unwrap();
    assert_eq!(host.count("start"), 1);
}

#[tokio::test]
async fn service_reads_do_not_pile_up() {
    let (_dir, host, app) = fixture().await;
    let session = &app.tunnel.session;
    let guard = session.reads.lock().await;
    let before = host.count("get_status");
    let (first, second, third, ()) = tokio::join!(
        biased;
        session.refresh(), session.refresh(), session.refresh(), async { drop(guard) }
    );
    first.unwrap();
    second.unwrap();
    third.unwrap();
    assert_eq!(host.count("get_status"), before + 1);
}
#[tokio::test]
async fn connection_actions_use_live_status_even_after_a_poll() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    host.inner.stop().await.unwrap();
    app.tunnel.connect().await.unwrap();
    assert_eq!(host.count("start"), 2);
    host.inner.stop().await.unwrap();
    app.tunnel.toggle().await.unwrap();
    assert_eq!(host.count("start"), 3);
    app.tunnel.disconnect().await.unwrap();
    app.shared._library.tunnel.start().await.unwrap();
    app.tunnel.disconnect().await.unwrap();
    assert_eq!(
        host.inner.get_status().await.unwrap().state,
        RunState::Stopped
    );
}

#[cfg(not(any(target_os = "ios", target_os = "android")))]
#[tokio::test]
async fn sharing_and_dns_can_be_set_while_another_user_runs_the_tunnel() {
    let (_dir, host, app) = fixture().await;
    let save = |tunnel: &str| {
        app.settings.update(SettingsPatch {
            allow_lan: Some(true),
            tunnel_settings: Some(tunnel.into()),
            dns_settings: Some(r#"{"mode":"redir-host"}"#.into()),
            ..Default::default()
        })
    };
    host.fail(Some(ErrorCode::OwnedByOtherUser));
    save(r#"{"proxy":{"user":"ann"}}"#).await.unwrap();
    app.settings
        .set_proxy_password(profiles::SHARING_PASSWORD.into(), "first".into())
        .await
        .unwrap();
    let kept = app.settings.settings().borrow().clone();
    assert!(kept.allow_lan && kept.dns_settings.contains("redir-host"));
    host.fail(Some(ErrorCode::ServiceUnavailable));
    assert!(save(r#"{"proxy":{"user":"bob"}}"#).await.is_err());
    assert_eq!(host.count("reload"), 0);
}

#[tokio::test]
async fn a_tunnel_started_without_the_app_is_caught_up_with() {
    let (_dir, host, app) = fixture().await;
    let note = |current| *host.sharing_current.lock().unwrap() = Some(current);
    let caught_up = async |reloads| {
        let done = async {
            while *host.sharing_current.lock().unwrap() != Some(true) {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        };
        timeout(Duration::from_secs(3), done).await.unwrap();
        assert_eq!(host.count("reload"), reloads);
    };
    app.tunnel.connect().await.unwrap();
    note(false);
    let keeper = tokio::spawn(app.tunnel.clone().keep_current());
    caught_up(1).await;
    app.set_foreground(false);
    note(false);
    app.set_foreground(true);
    caught_up(2).await;
    keeper.abort();
}

#[tokio::test]
async fn disconnect_can_interrupt_an_outstanding_connect() {
    let (_dir, host, app) = fixture().await;
    host.pause_start.store(true, Ordering::Release);
    let tunnel = app.tunnel.clone();
    let start = tokio::spawn(async move { tunnel.connect().await });
    timeout(Duration::from_secs(3), host.entered.notified())
        .await
        .unwrap();
    timeout(Duration::from_secs(3), app.tunnel.disconnect())
        .await
        .unwrap()
        .unwrap();
    start.await.unwrap().unwrap_err();
    assert!(snapshot(&app).last_error.is_none());
    assert_eq!(host.count("stop"), 1);
    assert_eq!(snapshot(&app).phase, Phase::Idle);
}

#[tokio::test]
async fn disconnect_stops_a_start_including_automatic_recovery() {
    let (_dir, host, app) = fixture().await;
    for recovery in [RecoveryState::None, RecoveryState::Connecting] {
        host.starting.store(true, Ordering::Release);
        host.recover(recovery);
        app.tunnel.refresh().await.unwrap();
        app.tunnel.disconnect().await.unwrap();
        assert_eq!(snapshot(&app).phase, Phase::Idle);
    }
    assert_eq!(host.count("stop"), 2);
}

#[tokio::test]
async fn unavailable_service_rejects_all_connection_actions() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.refresh().await.unwrap();
    host.fail(Some(ErrorCode::ServiceUnavailable));
    app.tunnel.connect().await.unwrap_err();
    app.tunnel.disconnect().await.unwrap_err();
    app.tunnel.toggle().await.unwrap_err();
    assert_eq!(host.count("start") + host.count("stop"), 0);
}

#[tokio::test]
async fn disconnect_before_first_poll_stops_an_existing_tunnel() {
    let (dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    drop(app);
    let reopened = App::open(config(&dir, host.clone())).unwrap();
    reopened.tunnel.disconnect().await.unwrap();
    assert_eq!(host.count("stop"), 1);
    assert_eq!(snapshot(&reopened).phase, Phase::Idle);
}
#[tokio::test]
async fn overview_shows_the_running_tunnel() {
    let (_dir, _, app) = fixture().await;
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    let state = snapshot(&app);
    assert_eq!(state.phase, Phase::Connected);
    assert!(state.traffic.down > 0);
    assert!(!app.home.panel().borrow().groups.is_empty());
}
#[tokio::test]
async fn while_the_window_hides_only_the_status_is_polled() {
    let (_dir, host, app) = fixture().await;
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    app.set_foreground(false);
    app.tunnel.refresh().await.unwrap();
    let before = host.inner.recorder().calls().len();
    app.tunnel.refresh().await.unwrap();
    assert!(
        host.inner.recorder().calls()[before..]
            .iter()
            .all(|call| call == "get_status")
    );
    assert_eq!(snapshot(&app).history, BLANK);
}
#[tokio::test]
async fn overview_recovers_when_the_service_answers_again() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    host.fail(Some(ErrorCode::ServiceUnavailable));
    app.tunnel.refresh().await.unwrap_err();
    assert_eq!(snapshot(&app).phase, Phase::Unavailable);
    host.fail(None);
    app.tunnel.refresh().await.unwrap();
    assert_eq!(snapshot(&app).phase, Phase::Connected);
    assert!(snapshot(&app).last_error.is_none());
}
#[tokio::test]
async fn overview_while_another_user_runs_the_tunnel() {
    let (_dir, host, app) = fixture().await;
    host.fail(Some(ErrorCode::OwnedByOtherUser));
    app.tunnel.refresh().await.unwrap_err();
    assert_eq!(snapshot(&app).phase, Phase::OtherUser);
    assert_eq!(
        app.tunnel.toggle().await.unwrap_err().code(),
        "owned_by_other_user"
    );
    app.tunnel.connect().await.unwrap_err();
    app.tunnel.disconnect().await.unwrap_err();
    assert_eq!(host.count("start"), 0);
}
#[tokio::test]
async fn administrator_takes_over_another_users_tunnel() {
    let dir = TempDir::new();
    let host = Arc::new(Host::default());
    let mut options = config(&dir, host.clone());
    options.elevated_helper = Some(Arc::new(Helper));
    let app = App::open(options).unwrap();
    host.fail(Some(ErrorCode::OwnedByOtherUser));
    app.tunnel.refresh().await.unwrap_err();
    assert!(snapshot(&app).can_take_over);
    app.tunnel.take_over().await.unwrap();
    assert_eq!(host.count("take_over"), 1);
    assert_eq!(snapshot(&app).phase, Phase::Idle);
}
#[tokio::test]
async fn only_an_administrator_may_take_over() {
    let (_dir, host, app) = fixture().await;
    host.fail(Some(ErrorCode::OwnedByOtherUser));
    app.tunnel.refresh().await.unwrap_err();
    assert!(!snapshot(&app).can_take_over);
    app.tunnel.take_over().await.unwrap_err();
    assert_eq!(host.count("take_over"), 0);
}
async fn mode_settled(app: &App) {
    let mut pending = app.tunnel.session.pending_mode.lock().await;
    timeout(Duration::from_secs(4), pending.as_mut().unwrap().closed())
        .await
        .unwrap();
}

async fn wait_for_call(host: &Host, name: &str, previous: usize) {
    timeout(Duration::from_secs(4), async {
        while host.count(name) <= previous {
            sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
}

#[tokio::test]
async fn stopped_core_takes_the_saved_mode_on_start() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.set_mode(Mode::Global).await.unwrap();
    mode_settled(&app).await;
    assert_eq!(host.count("set_mode"), 0);
    app.tunnel.connect().await.unwrap();
    assert_eq!(host.count("set_mode"), 0);
    assert_eq!(host.inner.get_status().await.unwrap().mode, Mode::Global);
    assert_eq!(snapshot(&app).mode, Mode::Global);
}

#[tokio::test]
async fn a_mode_change_survives_an_in_flight_reload() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    host.blocked.store(true, Ordering::Release);
    let reload = {
        let app = app.clone();
        tokio::spawn(async move { app.tunnel.set_tun(true).await })
    };
    timeout(Duration::from_secs(4), host.entered.notified())
        .await
        .unwrap();
    app.tunnel.set_mode(Mode::Direct).await.unwrap();
    assert_eq!(snapshot(&app).mode, Mode::Direct);
    let early = timeout(Duration::from_millis(100), mode_settled(&app)).await;
    host.blocked.store(false, Ordering::Release);
    host.release.notify_one();
    reload.await.unwrap().unwrap();
    mode_settled(&app).await;
    assert_eq!(host.inner.get_status().await.unwrap().mode, Mode::Direct);
    assert!(early.is_err(), "mode acknowledged before reload finished");
}

#[tokio::test]
async fn a_mode_write_timeout_is_retried() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    host.inner.fail_next(Op::SetMode, error(ErrorCode::Timeout));
    app.tunnel.set_mode(Mode::Direct).await.unwrap();
    mode_settled(&app).await;
    assert_eq!(host.count("set_mode"), 2);
    assert_eq!(host.inner.get_status().await.unwrap().mode, Mode::Direct);
}

#[tokio::test]
async fn a_core_applying_a_configuration_stays_connected_and_takes_the_mode() {
    let (_dir, host, app) = fixture().await;
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    for _ in 0..5 {
        host.inner
            .fail_next(Op::ListGroups, error(ErrorCode::Other("busy".into())));
    }
    app.tunnel.refresh().await.unwrap();
    assert_eq!(snapshot(&app).phase, Phase::Connected);
    app.tunnel.set_mode(Mode::Direct).await.unwrap();
    mode_settled(&app).await;
    assert_eq!(host.inner.get_status().await.unwrap().mode, Mode::Direct);
    assert_eq!(snapshot(&app).mode, Mode::Direct);
}

#[tokio::test]
async fn a_mode_reaches_a_running_core_the_last_poll_missed() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    host.fail(Some(ErrorCode::ServiceUnavailable));
    app.tunnel.refresh().await.unwrap_err();
    assert_eq!(snapshot(&app).phase, Phase::Unavailable);
    host.fail(None);
    app.tunnel.set_mode(Mode::Direct).await.unwrap();
    mode_settled(&app).await;
    assert_eq!(host.inner.get_status().await.unwrap().mode, Mode::Direct);
}

#[tokio::test]
async fn mode_is_shown_immediately_and_applied_when_the_service_returns() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    host.fail(Some(ErrorCode::ServiceUnavailable));
    let reads = host.count("get_status");
    app.tunnel.set_mode(Mode::Direct).await.unwrap();
    assert_eq!(snapshot(&app).mode, Mode::Direct);
    assert_eq!(app.home.panel().borrow().mode, Mode::Direct);
    assert_eq!(app.shared._settings.current().mode, "direct");
    wait_for_call(&host, "get_status", reads).await;
    assert_eq!(host.count("set_mode"), 0);
    host.fail(None);
    mode_settled(&app).await;
    assert_eq!(host.inner.get_status().await.unwrap().mode, Mode::Direct);
}

#[tokio::test]
async fn unavailable_tunnel_keeps_the_preference_across_reopen() {
    let (dir, host, app) = fixture().await;
    host.fail(Some(ErrorCode::ServiceUnavailable));
    app.tunnel.set_mode(Mode::Global).await.unwrap();
    drop(app);
    let reopened = App::open(config(&dir, host)).unwrap();
    assert_eq!(snapshot(&reopened).mode, Mode::Global);
    assert_eq!(reopened.home.panel().borrow().mode, Mode::Global);
}

#[tokio::test]
async fn newer_mode_supersedes_a_pending_mode() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    host.fail(Some(ErrorCode::Timeout));
    let reads = host.count("get_status");
    app.tunnel.set_mode(Mode::Direct).await.unwrap();
    wait_for_call(&host, "get_status", reads).await;
    app.tunnel.set_mode(Mode::Global).await.unwrap();
    host.fail(None);
    mode_settled(&app).await;
    sleep(Duration::from_millis(400)).await;
    assert_eq!(host.inner.get_status().await.unwrap().mode, Mode::Global);
    assert_eq!(host.count("set_mode"), 1);
}

#[tokio::test]
async fn stopping_abandons_the_mode_retry_but_keeps_the_preference() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    host.inner.fail_next(Op::SetMode, error(ErrorCode::Timeout));
    app.tunnel.set_mode(Mode::Direct).await.unwrap();
    wait_for_call(&host, "set_mode", 0).await;
    app.tunnel.disconnect().await.unwrap();
    assert!(app.tunnel.session.pending_mode.lock().await.is_none());
    app.tunnel.connect().await.unwrap();
    assert_eq!(host.count("set_mode"), 1);
    assert_eq!(host.inner.get_status().await.unwrap().mode, Mode::Direct);
}

#[tokio::test]
async fn changes_reach_the_service_while_waiting_for_network() {
    let (_dir, host, app) = fixture().await;
    host.recover(RecoveryState::WaitingNetwork);
    app.tunnel.set_mode(Mode::Direct).await.unwrap();
    app.tunnel.set_system_proxy(true).await.unwrap();
    mode_settled(&app).await;
    assert_eq!(host.count("set_mode"), 1);
    assert_eq!(host.count("set_system_proxy"), 1);
}

#[tokio::test]
async fn overview_actions() {
    let (_dir, _, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    app.tunnel.set_mode(Mode::Global).await.unwrap();
    assert_eq!(snapshot(&app).mode, Mode::Global);
    app.tunnel.set_system_proxy(false).await.unwrap();
    assert!(!app.shared._settings.current().system_proxy);
    app.tunnel.disconnect().await.unwrap();
    app.tunnel.set_tun(false).await.unwrap();
    app.tunnel.toggle().await.unwrap();
    assert_eq!(snapshot(&app).phase, Phase::Connected);
    assert!(!snapshot(&app).tun_enabled);
    app.tunnel.toggle().await.unwrap();
    assert_eq!(snapshot(&app).phase, Phase::Idle);
}
#[tokio::test]
async fn a_failed_connection_returns_the_switch() {
    let (_dir, host, app) = fixture().await;
    host.inner.fail_next(Op::Start, error(ErrorCode::Timeout));
    app.tunnel.connect().await.unwrap_err();
    assert_eq!(snapshot(&app).phase, Phase::Idle);
    assert!(snapshot(&app).last_error.is_some());
    app.tunnel.connect().await.unwrap();
    assert!(snapshot(&app).last_error.is_none());
}
#[tokio::test]
async fn extension_setup_waits_for_an_explicit_retry() {
    for (code, phase) in [
        (ErrorCode::ExtensionNeedsApproval, Phase::NeedsApproval),
        (ErrorCode::ExtensionNeedsReboot, Phase::NeedsReboot),
    ] {
        let (_dir, host, app) = fixture().await;
        host.inner.fail_next(Op::Start, error(code));
        app.tunnel.connect().await.unwrap_err();
        app.tunnel.refresh().await.unwrap();
        assert_eq!(snapshot(&app).phase, phase);
        assert_eq!(host.count("start"), 1);
        app.tunnel.connect().await.unwrap();
        assert_eq!(snapshot(&app).phase, Phase::Connected);
    }
}
#[tokio::test]
async fn development_service_opens_the_mixed_port_only() {
    let (dir, host, app) = fixture().await;
    drop(app);
    host.inner.set_takeover(Takeover::None);
    let app = App::open(config(&dir, host)).unwrap();
    app.tunnel.connect().await.unwrap();
    let state = snapshot(&app);
    assert_eq!(state.takeover, Takeover::None);
    assert!(!state.tun_enabled && !state.system_proxy_enabled);
}
#[tokio::test]
async fn a_refused_switch_is_explained_and_not_kept() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    let before = app.shared._settings.current().system_proxy;
    host.refuse.store(true, Ordering::Release);
    let error = app.tunnel.set_system_proxy(!before).await.unwrap_err();
    assert_eq!(snapshot(&app).last_error, Some(error));
    assert_eq!(app.shared._settings.current().system_proxy, before);
}
#[tokio::test]
async fn unreachable_service_is_reported() {
    let (_dir, host, app) = fixture().await;
    host.fail(Some(ErrorCode::ServiceUnavailable));
    assert_eq!(
        app.tunnel.refresh().await.unwrap_err().code(),
        "service_unavailable"
    );
    assert!(!snapshot(&app).core_available);
}
#[tokio::test]
async fn hidden_the_status_is_read_less_often_but_the_uptime_still_counts() {
    let (_dir, _, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    let start = snapshot(&app).started_at_ms;
    app.tunnel.refresh().await.unwrap();
    assert_eq!(start, snapshot(&app).started_at_ms);
    assert_eq!(
        pace(false, false, false, Phase::Connected, false),
        Duration::from_secs(30)
    );
    assert_eq!(
        pace(true, false, false, Phase::Connected, false),
        Duration::from_secs(1)
    );
    assert_eq!(
        pace(false, true, false, Phase::Connected, false),
        Duration::from_secs(1)
    );
    assert_eq!(
        pace(false, true, true, Phase::Connected, false),
        Duration::from_secs(5)
    );
    assert_eq!(
        pace(false, true, false, Phase::Idle, false),
        Duration::from_secs(30)
    );
}
#[tokio::test]
async fn session_tracks_the_traffic_history() {
    let (_dir, _, app) = fixture().await;
    let mut state = snapshot(&app);
    for rate in 1..=42 {
        state.sample(Some(TrafficSample {
            up_bps: rate,
            down_bps: rate * 2,
            up_total: 100,
            down_total: 200,
        }));
    }
    assert_eq!(state.history.up[0], 3);
    assert_eq!(state.history.down[39], 84);
    state.sample(None);
    assert_eq!(state.history.down[38], 84);
    assert_eq!(state.traffic, EMPTY);
}
#[tokio::test]
async fn session_reads_only_the_status_while_the_window_hides() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    app.tunnel.refresh().await.unwrap();
    assert_eq!(host.count("poll_traffic"), 0);
    assert_eq!(host.count("list_groups"), 0);
    assert_eq!(snapshot(&app).traffic, EMPTY);
}

#[tokio::test(start_paused = true)]
async fn status_polling_tracks_window_visibility() {
    let dir = TempDir::new();
    let host = Arc::new(Host::default());
    let mut shared = Shared::open(config(&dir, host.clone()), None).unwrap();
    shared.handle = tokio::runtime::Handle::current();
    let shared = Arc::new(shared);
    let _service = TunnelService::new(shared.clone());
    for (visible, seconds) in [(true, 1), (false, 30), (true, 1)] {
        shared.foreground.send_replace(visible);
        tokio::task::yield_now().await;
        let before = host.count("get_status");
        tokio::time::advance(Duration::from_millis(seconds * 1000 - 1)).await;
        tokio::task::yield_now().await;
        assert_eq!(host.count("get_status"), before);
        tokio::time::advance(Duration::from_millis(1)).await;
        tokio::task::yield_now().await;
        assert_eq!(host.count("get_status"), before + 1);
    }
}

#[tokio::test]
async fn rule_set_sizes_follow_each_load_and_outlast_the_tunnel() {
    let (dir, host, app) = fixture().await;
    let size = |name: &str, count| client::RuleSetSize {
        name: name.into(),
        count,
    };
    host.inner
        .set_rule_set_sizes(vec![size("AdBlock", 128405), size("LAN", 14)]);
    let mut sizes = app.tunnel.rule_sets();
    assert!(sizes.borrow_and_update().is_empty());
    app.tunnel.connect().await.unwrap();
    timeout(
        Duration::from_secs(5),
        sizes.wait_for(|kept| *kept == [size("AdBlock", 128405), size("LAN", 14)]),
    )
    .await
    .unwrap()
    .unwrap();
    app.tunnel.disconnect().await.unwrap();
    host.inner.set_rule_set_sizes(vec![size("LAN", 15)]);
    assert_eq!(app.tunnel.rule_sets().borrow().len(), 2);
    app.tunnel.connect().await.unwrap();
    timeout(
        Duration::from_secs(5),
        sizes.wait_for(|kept| *kept == [size("LAN", 15)]),
    )
    .await
    .unwrap()
    .unwrap();
    app.tunnel.disconnect().await.unwrap();
    drop(app);
    let app = App::open(config(&dir, host)).unwrap();
    assert_eq!(*app.tunnel.rule_sets().borrow(), [size("LAN", 15)]);
}

#[tokio::test]
async fn a_combined_settings_update_keeps_a_newer_mode() {
    let (_dir, host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    host.blocked.store(true, Ordering::Release);
    let update = {
        let app = app.clone();
        tokio::spawn(async move {
            app.settings
                .update(SettingsPatch {
                    tun: Some(true),
                    mixed_port: Some(7899),
                    ..Default::default()
                })
                .await
        })
    };
    timeout(Duration::from_secs(4), host.entered.notified())
        .await
        .unwrap();
    app.tunnel.set_mode(Mode::Direct).await.unwrap();
    tokio::task::yield_now().await;
    host.blocked.store(false, Ordering::Release);
    host.release.notify_one();
    update.await.unwrap().unwrap();
    mode_settled(&app).await;
    assert_eq!(host.inner.get_status().await.unwrap().mode, Mode::Direct);
    assert_eq!(app.settings.settings().borrow().mixed_port, 7899);
}
