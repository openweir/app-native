//! Native openweir module. The TS adapter groups Format and SignInFlow and exposes the launch property.
#![allow(
    unused_variables,
    reason = "Unavailable service methods retain their declared JS parameter names"
)]
mod bridge;
mod signin;
mod views;
use bridge::{Command, TUNNEL, bridge, run, services, tunnel};
pub use bridge::{Services, install_services};
pub use ffi;
use nsh_core::prelude::{
    Callback, Instance, JsObject, PropEnum, Registry, Signal, Stop, class, module, native_module,
};
use nsh_core::prelude::{signal, spawn};
use std::sync::Arc;

macro_rules! mirror {
    ($(#[$meta:meta])* $name:ident { $($field:ident: $ty:ty),* $(,)? }) => {
        $(#[$meta])*
        #[derive(Clone, PartialEq, JsObject)]
        pub struct $name {
            $(pub $field: $ty,)*
        }
    };
}

/// Supported mode values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum Mode {
    Rule,
    Global,
    Direct,
}

/// Supported phase values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum Phase {
    Idle,
    Connecting,
    Connected,
    Disconnecting,
    Recovering,
    RecoveryFailed,
    OtherUser,
    Unavailable,
    NeedsApproval,
    NeedsReboot,
}

/// Supported takeover values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum Takeover {
    Settings,
    Tun,
    None,
}

/// Supported page values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum Page {
    Home,
    Profiles,
    Accounts,
    Settings,
    Activity,
    Backup,
    About,
}

/// Supported quit reason values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum QuitReason {
    User,
    Logout,
    Shutdown,
    Restart,
    Update,
}

/// Supported quit outcome values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum QuitOutcome {
    Quit,
    Cancelled,
}

/// Supported log level values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum LogLevel {
    Debug,
    Info,
    Warning,
    Error,
}

/// Supported restore mode values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum RestoreMode {
    Replace,
    Merge,
}

/// Supported language values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum Language {
    Zh,
    En,
}

/// Supported language pref values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum LanguagePref {
    System,
    Zh,
    En,
}

/// Supported appearance values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum Appearance {
    System,
    Light,
    Dark,
}

/// Supported close action values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum CloseAction {
    Hide,
    Quit,
}

/// Supported tun stack values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum TunStack {
    Profile,
    System,
    Mips,
    Gvisor,
    Mixed,
}

/// Supported delay test values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum DelayTest {
    Http,
    Tcp,
}

/// Supported per app mode values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum PerAppMode {
    Off,
    Include,
    Exclude,
}

/// Supported link kind values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum LinkKind {
    Install,
    Provider,
    Ignored,
}

/// Supported event kind values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum EventKind {
    Link,
    ShowWindow,
    SystemProxyUnavailable,
    RestoreCompleted,
}

/// Supported profile kind values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum ProfileKind {
    Subscription,
    File,
    Provider,
}

/// Supported condition values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum Condition {
    Active,
    Expiring,
    TrafficLow,
    Expired,
    TrafficUsedUp,
    NotStarted,
    Disabled,
    Unusable,
}

/// Supported provider state values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum ProviderState {
    SignedIn,
    SignInRequired,
    AccountDisabled,
    CredentialsUnavailable,
}

/// Supported step kind values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum StepKind {
    TwoFactor,
    Confirm,
    Replace,
}

/// Supported latency level values.
#[derive(Debug, Clone, PartialEq, Eq, Copy, PropEnum)]
pub enum LatencyLevel {
    Unknown,
    Good,
    Fair,
    Poor,
}

mirror! {
    /// Sanitized error with a stable identifier and optional retry delay.
    AppError {
        code: String,
        message: String,
        retryable: bool,
        retry_after_s: Option<f64>,
    }
}

mirror! {
    /// Bytes per second and cumulative bytes.
    Traffic {
        up: f64,
        down: f64,
        up_total: f64,
        down_total: f64,
    }
}

mirror! {
    /// Forty samples per direction, oldest first.
    History {
        up: Vec<f64>,
        down: Vec<f64>,
    }
}

mirror! {
    /// Tunnel snapshot with effective capture settings.
    TunnelState {
        phase: Phase,
        mode: Mode,
        started_at_ms: f64,
        tun_enabled: bool,
        system_proxy_enabled: bool,
        takeover: Takeover,
        can_take_over: bool,
        core_available: bool,
        traffic: Traffic,
        history: History,
        last_error: Option<AppError>,
    }
}

mirror! {
    /// An install handle replaces sensitive URL contents.
    LinkAction {
        kind: LinkKind,
        origin: Option<String>,
        name: Option<String>,
        handle: Option<String>,
    }
}

mirror! {
    /// One application notification; only link events carry a payload.
    Event {
        kind: EventKind,
        link: Option<LinkAction>,
    }
}

mirror! {
    /// A selectable proxy with its last delay.
    Node {
        name: String,
        kind: String,
        delay_ms: Option<f64>,
        selected: bool,
    }
}

mirror! {
    /// Proxies grouped by region.
    Region {
        code: String,
        nodes: Vec<Node>,
    }
}

mirror! {
    /// Active choice and available members of a proxy group.
    Group {
        name: String,
        kind: String,
        now: String,
        selectable: bool,
        auto_member: Option<String>,
        regions: Vec<Region>,
        others: Vec<String>,
    }
}

mirror! {
    /// Mode-specific groups; empty while disconnected.
    HomePanel {
        mode: Mode,
        groups: Vec<Group>,
    }
}

mirror! {
    /// Localized region and map coordinates.
    RegionInfo {
        code: String,
        name: String,
        lon: f64,
        lat: f64,
    }
}

mirror! {
    /// Traffic in bytes and expiry in epoch seconds.
    Usage {
        upload: f64,
        download: f64,
        total: f64,
        expire: f64,
    }
}

mirror! {
    /// Profile metadata without configuration or subscription URLs.
    ProfileRow {
        id: String,
        name: String,
        kind: ProfileKind,
        active: bool,
        in_pool: bool,
        auto_update: bool,
        hours: f64,
        updated_at: f64,
        usage: Option<Usage>,
        proxy_count: Option<f64>,
        status: String,
        condition: Option<Condition>,
        notice: Option<String>,
        update_failed: bool,
    }
}

mirror! {
    /// Ordered profiles and active id.
    ProfilesView {
        rows: Vec<ProfileRow>,
        active: Option<String>,
    }
}

mirror! {
    /// Omitted fields retain their previous values.
    ProfileEdit {
        name: Option<String>,
        url: Option<String>,
        auto_update: Option<bool>,
        hours: Option<f64>,
    }
}

mirror! {
    /// Selection and pool impact before removal.
    Removal {
        profile: ProfileRow,
        active: bool,
        successor: Option<ProfileRow>,
        pool_nodes: Option<f64>,
    }
}

mirror! {
    /// Public directory entry.
    ListedProvider {
        name: String,
        origin: String,
        logo: Option<String>,
    }
}

mirror! {
    /// Sanitized subscription summary without download links.
    Subscription {
        id: f64,
        plan_id: String,
        name: String,
        status: String,
        usable: bool,
        condition: Condition,
        usage: Usage,
        notice: Option<String>,
    }
}

mirror! {
    /// Provider account with last known billing status.
    AccountRow {
        id: String,
        name: String,
        origin: String,
        account: String,
        state: ProviderState,
        subscriptions: Vec<Subscription>,
        active: Option<f64>,
        synced_at: Option<f64>,
        error: Option<AppError>,
    }
}

mirror! {
    /// Account list in display order.
    AccountsView {
        rows: Vec<AccountRow>,
    }
}

mirror! {
    /// Managed profiles removed by sign-out.
    ProviderRemoval {
        provider: AccountRow,
        profiles: Vec<ProfileRow>,
        active: bool,
        successor: Option<ProfileRow>,
    }
}

mirror! {
    /// Public authentication policy and existing account match.
    Probe {
        origin: String,
        name: String,
        methods: Vec<String>,
        captcha: Vec<String>,
        code_length: f64,
        provider_id: Option<String>,
    }
}

mirror! {
    /// Next sign-in prompt without session or challenge credentials.
    Step {
        kind: StepKind,
        methods: Vec<String>,
        account: Option<String>,
        expires_at: Option<f64>,
    }
}

mirror! {
    /// Result of committing a completed sign-in.
    SignedIn {
        provider: AccountRow,
        profiles: ProfilesView,
    }
}

mirror! {
    /// Effective user preferences including platform options.
    SettingsView {
        language: LanguagePref,
        appearance: Appearance,
        close_action: CloseAction,
        launch_at_login: bool,
        tun: bool,
        system_proxy: bool,
        mixed_port: f64,
        allow_lan: bool,
        tun_stack: TunStack,
        include_all_networks: bool,
        warp_protocol: String,
        delay_test: DelayTest,
        per_app_mode: PerAppMode,
        per_app_packages: Vec<String>,
        notifications: bool,
        tunnel_settings: String,
        network_settings: String,
    }
}

mirror! {
    /// Unspecified preferences are unchanged.
    SettingsPatch {
        language: Option<LanguagePref>,
        appearance: Option<Appearance>,
        close_action: Option<CloseAction>,
        launch_at_login: Option<bool>,
        tun: Option<bool>,
        system_proxy: Option<bool>,
        mixed_port: Option<f64>,
        allow_lan: Option<bool>,
        tun_stack: Option<TunStack>,
        include_all_networks: Option<bool>,
        warp_protocol: Option<String>,
        delay_test: Option<DelayTest>,
        per_app_mode: Option<PerAppMode>,
        per_app_packages: Option<Vec<String>>,
        notifications: Option<bool>,
        tunnel_settings: Option<String>,
        network_settings: Option<String>,
    }
}

mirror! {
    /// Effective login item registration.
    LoginItemStatus {
        enabled: bool,
        needs_approval: bool,
    }
}

mirror! {
    /// Live flow with byte totals and per-second rates.
    ConnectionRow {
        id: String,
        host: String,
        network: String,
        rule: String,
        chains: Vec<String>,
        process: String,
        upload: f64,
        download: f64,
        up: f64,
        down: f64,
        started_at_ms: f64,
        source: String,
        destination: String,
        rule_entry_id: String,
    }
}

mirror! {
    /// One sanitized log line with monotonic sequence number.
    LogRow {
        seq: f64,
        level: LogLevel,
        message: String,
        time_ms: f64,
    }
}

mirror! {
    /// Filtered log slice and continuation cursor.
    LogPage {
        rows: Vec<LogRow>,
        next_seq: f64,
        truncated: bool,
    }
}

mirror! {
    /// Notification of newly available log data.
    LogsCursor {
        seq: f64,
        paused: bool,
    }
}

mirror! {
    /// Backup destination and last upload outcome.
    BackupTarget {
        id: String,
        provider: String,
        account: String,
        last_backup_at: Option<f64>,
        last_error: Option<String>,
    }
}

mirror! {
    /// Enabled destinations and progress state.
    BackupView {
        targets: Vec<BackupTarget>,
        busy: bool,
        icloud_available: bool,
    }
}

mirror! {
    /// Backup preview before destructive operations.
    FileInfo {
        legacy: bool,
        created_at: f64,
        device: String,
        app_version: String,
        profiles: f64,
        plans: f64,
    }
}

mirror! {
    /// Remote backup preview and byte length.
    BackupEntry {
        id: String,
        info: FileInfo,
        size: f64,
    }
}

mirror! {
    /// Installed component versions.
    Versions {
        app: String,
        core: String,
        service: String,
    }
}

mirror! {
    /// Bundled dependency notice.
    License {
        name: String,
        version: String,
        license: String,
        text: String,
    }
}

mirror! {
    /// Local crash metadata without raw report contents.
    CrashReport {
        id: String,
        created_at: f64,
        summary: String,
    }
}

mirror! {
    /// Formatted delay and display category.
    Latency {
        text: String,
        level: LatencyLevel,
    }
}

mirror! {
    /// Stable tray action and localized label.
    TrayItem {
        id: String,
        label: String,
        enabled: bool,
        checked: bool,
    }
}

mirror! {
    /// Desktop menu state.
    TrayModel {
        connected: bool,
        items: Vec<TrayItem>,
    }
}

/// Tunnel native API.
#[module]
pub struct Tunnel;
#[module]
impl Tunnel {
    /// Watch the latest tunnel and traffic snapshot.
    pub async fn state() -> Signal<TunnelState> {
        if let Some(app) = app::App::try_global() {
            return bridge(app.tunnel.state(), |state| state.into());
        }
        let _ = tunnel(Command::Refresh).await;
        bridge(TUNNEL.subscribe(), Clone::clone)
    }

    /// Start the active configuration.
    pub async fn connect() -> Result<(), String> {
        tunnel(Command::Start).await
    }

    /// Stop the tunnel.
    pub async fn disconnect() -> Result<(), String> {
        tunnel(Command::Stop).await
    }

    /// Connect or disconnect according to the current phase.
    pub async fn toggle() -> Result<(), String> {
        tunnel(Command::Toggle).await
    }

    /// Change routing mode.
    pub async fn set_mode(mode: Mode) -> Result<(), String> {
        tunnel(Command::Mode(mode)).await
    }

    /// Change TUN capture.
    pub async fn set_tun(on: bool) -> Result<(), String> {
        tunnel(Command::Tun(on)).await
    }

    /// Change system proxy capture.
    pub async fn set_system_proxy(on: bool) -> Result<(), String> {
        tunnel(Command::Proxy(on)).await
    }

    /// Request ownership with user authorization.
    pub async fn take_over() -> Result<(), String> {
        app::App::try_global()
            .ok_or("unavailable")?
            .tunnel
            .take_over()
            .await
            .map_err(|error| error.code)
    }

    /// Request system extension deactivation.
    pub async fn deactivate_extension() -> Result<(), String> {
        tunnel(Command::Deactivate).await
    }

    /// Re-read host status.
    pub async fn refresh() -> Result<(), String> {
        tunnel(Command::Refresh).await
    }
}

/// App native API.
#[module]
pub struct App;
#[module]
impl App {
    /// Adjust polling for visibility.
    pub fn set_foreground(visible: bool) {
        app::App::global().set_foreground(visible)
    }

    /// Update current page for polling.
    pub fn set_page(page: Page) {
        app::App::global().set_page(match page {
            Page::Home => app::Page::Home,
            Page::Profiles => app::Page::Profiles,
            Page::Accounts => app::Page::Accounts,
            Page::Settings => app::Page::Settings,
            Page::Activity => app::Page::Activity,
            Page::Backup => app::Page::Backup,
            Page::About => app::Page::About,
        })
    }

    /// Subscribe to application notifications until stopped.
    pub fn on_event(cb: Callback<Event>) -> Stop {
        let mut events = app::App::global().events();
        let task = spawn(async move {
            loop {
                match events.recv().await {
                    Ok(event) => cb.post(event.into()),
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(_) => break,
                }
            }
        });
        Stop::new(move || task.cancel())
    }

    /// Validate an incoming link and return a safe action.
    pub fn handle_link(raw: String) -> LinkAction {
        app::App::global().handle_link(&raw).into()
    }

    /// Apply the platform shutdown policy.
    pub async fn quit(reason: QuitReason) -> Result<QuitOutcome, String> {
        Ok(
            match app::App::global()
                .quit(match reason {
                    QuitReason::User => app::QuitReason::User,
                    QuitReason::Logout => app::QuitReason::Logout,
                    QuitReason::Shutdown => app::QuitReason::Shutdown,
                    QuitReason::Restart => app::QuitReason::Restart,
                    QuitReason::Update => app::QuitReason::Update,
                })
                .await
            {
                app::QuitOutcome::Quit => QuitOutcome::Quit,
                app::QuitOutcome::Cancelled => QuitOutcome::Cancelled,
            },
        )
    }
}

/// Home native API.
#[module]
pub struct Home;
#[module]
impl Home {
    /// Watch current proxy groups.
    pub async fn panel() -> Signal<HomePanel> {
        signal(HomePanel {
            mode: Mode::Rule,
            groups: vec![],
        })
    }

    /// Select a member of a manual group.
    pub async fn select_proxy(group: String, proxy: String) -> Result<(), String> {
        run(|host| async move {
            host.backend.select_proxy(&group, &proxy).await?;
            Ok(())
        })
        .await
    }

    /// Measure delays for one group or all groups.
    pub async fn test_delays(group: Option<String>) -> Result<(), String> {
        Err("unavailable".into())
    }

    /// List localized map regions.
    pub fn regions() -> Vec<RegionInfo> {
        vec![]
    }

    /// Resolve a cached flag path if available.
    pub async fn flag_path(code: String) -> Result<Option<String>, String> {
        Err("unavailable".into())
    }
}

/// Profiles native API.
#[module]
pub struct Profiles;
#[module]
impl Profiles {
    /// Watch the profile list.
    pub async fn view() -> Signal<ProfilesView> {
        match services() {
            Ok(host) => bridge(host.library.state(), |state| {
                ProfilesView::read(&state.list)
            }),
            Err(_) => signal(ProfilesView {
                active: None,
                rows: vec![],
            }),
        }
    }

    /// Import a subscription URL or a pending install handle.
    pub async fn import_url(
        url: String,
        name: Option<String>,
        auto_update: Option<bool>,
        hours: Option<f64>,
    ) -> Result<(), String> {
        let hours = views::hours(hours)?;
        run(|host| async move {
            host.library
                .profiles
                .import_url(profiles::UrlImport {
                    url,
                    name,
                    auto_update,
                    hours,
                })
                .await?;
            Ok(())
        })
        .await
    }

    /// Import a local configuration.
    pub async fn import_file(path: String) -> Result<(), String> {
        run(|host| async move {
            host.library
                .profiles
                .import_file(std::path::Path::new(&path))
                .await?;
            Ok(())
        })
        .await
    }

    /// Import pasted node links.
    pub async fn import_links(text: String, name: String) -> Result<(), String> {
        run(|host| async move {
            host.library.profiles.import_links(&text, &name).await?;
            Ok(())
        })
        .await
    }

    /// Apply supplied profile fields.
    pub async fn edit(id: String, edit: ProfileEdit) -> Result<(), String> {
        let hours = views::hours(edit.hours)?;
        run(|host| async move {
            host.library
                .profiles
                .edit(
                    &store::ProfileId::new(id)?,
                    profiles::ProfileEdit {
                        name: edit.name,
                        url: edit.url,
                        auto_update: edit.auto_update,
                        hours,
                    },
                )
                .await?;
            Ok(())
        })
        .await
    }

    /// Refresh one profile.
    pub async fn update(id: String) -> Result<(), String> {
        run(|host| async move {
            host.library
                .profiles
                .update(&store::ProfileId::new(id)?)
                .await?;
            Ok(())
        })
        .await
    }

    /// Select and apply a profile.
    pub async fn activate(id: String) -> Result<(), String> {
        run(|host| async move {
            host.library
                .profiles
                .activate(&store::ProfileId::new(id)?)
                .await?;
            Ok(())
        })
        .await
    }

    /// Change scheduled updates.
    pub async fn set_auto_update(id: String, on: bool) -> Result<(), String> {
        run(|host| async move {
            host.library
                .profiles
                .set_auto_update(&store::ProfileId::new(id)?, on)
                .await?;
            Ok(())
        })
        .await
    }

    /// Preview removal before confirmation.
    pub async fn removal(id: String) -> Result<Removal, String> {
        run(|host| async move {
            let removal = host
                .library
                .profiles
                .removal(&store::ProfileId::new(id)?)
                .await?;
            let state = host.library.state();
            let list = &state.borrow().list;
            Ok(Removal {
                profile: ProfileRow::read(&removal.profile, list),
                active: removal.active,
                successor: removal
                    .successor
                    .as_ref()
                    .map(|profile| ProfileRow::read(profile, list)),
                pool_nodes: removal.pool_nodes.map(|count| count as f64),
            })
        })
        .await
    }

    /// Delete a confirmed profile.
    pub async fn remove(id: String) -> Result<(), String> {
        run(|host| async move {
            host.library
                .profiles
                .remove(&store::ProfileId::new(id)?)
                .await?;
            Ok(())
        })
        .await
    }
}

/// Accounts native API.
#[module]
pub struct Accounts;
#[module]
impl Accounts {
    /// Watch provider summaries.
    pub async fn view() -> Signal<AccountsView> {
        match services() {
            Ok(host) => bridge(host.library.state(), |state| {
                AccountsView::read(&state.accounts)
            }),
            Err(_) => signal(AccountsView { rows: vec![] }),
        }
    }

    /// Load public providers.
    pub async fn directory() -> Result<Vec<ListedProvider>, String> {
        Err("unavailable".into())
    }

    /// Get a validated local logo path.
    pub async fn logo(url: String) -> Result<Option<String>, String> {
        Err("unavailable".into())
    }

    /// Refresh one account.
    pub async fn sync(id: String) -> Result<(), String> {
        Err("unavailable".into())
    }

    /// Refresh stale accounts.
    pub async fn sync_all(max_age_s: Option<f64>) -> Result<(), String> {
        Err("unavailable".into())
    }

    /// Preview sign-out consequences.
    pub async fn sign_out_removal(id: String) -> Result<ProviderRemoval, String> {
        Err("unavailable".into())
    }

    /// Forget an account and its managed profiles.
    pub async fn sign_out(id: String) -> Result<(), String> {
        Err("unavailable".into())
    }

    /// Select the specified remote subscription.
    pub async fn r#use(id: String, remote_id: f64) -> Result<(), String> {
        Err("unavailable".into())
    }

    /// Return the account security destination.
    pub fn security_url(id: String) -> String {
        views::provider_url(&id, true)
    }

    /// Return the device management destination.
    pub fn devices_url(id: String) -> String {
        views::provider_url(&id, false)
    }
}

/// SignInFlow native API.
#[class]
pub struct SignInFlow {
    state: signin::State,
    pending: Option<tokio::task::AbortHandle>,
}
#[class]
impl SignInFlow {
    /// Start an isolated flow, optionally prefilling an address.
    pub fn new(address: Option<String>) -> Self {
        Self {
            state: signin::State::Initial(address),
            pending: None,
        }
    }

    /// Resolve site policy and reset earlier credentials.
    pub async fn probe(this: Instance<Self>, address: String) -> Result<Probe, String> {
        signin::probe(this, address).await
    }

    /// Submit credentials and return only the next prompt.
    pub async fn sign_in_password(
        this: Instance<Self>,
        identifier: String,
        pw: String,
    ) -> Result<Step, String> {
        signin::authenticate(this, signin::Credential::Password(identifier, pw)).await
    }

    /// Request an email verification code.
    pub async fn send_email_code(this: Instance<Self>, email: String) -> Result<(), String> {
        signin::send(this, email).await
    }

    /// Submit the one-time code.
    pub async fn sign_in_email_code(
        this: Instance<Self>,
        email: String,
        code: String,
    ) -> Result<Step, String> {
        signin::authenticate(this, signin::Credential::Email(email, code)).await
    }

    /// Verify TOTP against the in-memory challenge.
    pub async fn verify_two_factor(this: Instance<Self>, code: String) -> Result<Step, String> {
        signin::authenticate(this, signin::Credential::Totp(code)).await
    }

    /// Persist the session after replacement consent.
    pub async fn complete(this: Instance<Self>, replace: bool) -> Result<SignedIn, String> {
        if this.is_disposed() {
            return Err("cancelled".into());
        }
        this.with(|flow| match &flow.state {
            signin::State::Confirm(probe, session)
                if !replace
                    && probe
                        .provider
                        .as_ref()
                        .is_some_and(|record| record.user_id != session.user_id()) =>
            {
                Err("replacement_required".into())
            }
            signin::State::Confirm(..) => Err("unavailable".into()),
            _ => Err("invalid_step".into()),
        })
    }
}

/// Settings native API.
#[module]
pub struct Settings;
#[module]
impl Settings {
    /// Watch effective preferences.
    pub async fn settings() -> Signal<SettingsView> {
        match services() {
            Ok(host) => bridge(host.settings.subscribe(), SettingsView::read),
            Err(_) => signal(SettingsView::read(&store::Settings::default())),
        }
    }

    /// Persist changed fields only.
    pub async fn update(patch: SettingsPatch) -> Result<(), String> {
        let patch = store::SettingsPatch::try_from(patch)?;
        run(|host| async move {
            host.settings.update(patch)?;
            Ok(())
        })
        .await
    }

    /// Watch effective launch registration.
    pub async fn login_item() -> Signal<LoginItemStatus> {
        signal(LoginItemStatus {
            enabled: false,
            needs_approval: false,
        })
    }

    /// Request launch registration or removal.
    pub async fn set_launch_at_login(on: bool) -> Result<(), String> {
        Err("unavailable".into())
    }

    /// Watch capture availability.
    pub async fn system_proxy_available() -> Signal<bool> {
        match services() {
            Ok(host) => bridge(
                host.library.tunnel.system_proxy_unavailable(),
                |unavailable| !unavailable,
            ),
            Err(_) => signal(false),
        }
    }
}

/// Activity native API.
#[module]
pub struct Activity;
#[module]
impl Activity {
    /// Poll only while at least one listener is active.
    pub fn on_connections(cb: Callback<Vec<ConnectionRow>>) -> Stop {
        Stop::new(|| {})
    }

    /// Close the named connection.
    pub async fn close_connection(id: String) -> Result<(), String> {
        run(|host| async move {
            host.backend.close_connection(&id).await?;
            Ok(())
        })
        .await
    }

    /// Close every connection.
    pub async fn close_all() -> Result<(), String> {
        run(|host| async move {
            host.backend.close_all_connections().await?;
            Ok(())
        })
        .await
    }

    /// Read matching lines after the cursor.
    pub fn logs(since_seq: f64, level: LogLevel, query: String) -> LogPage {
        LogPage {
            rows: vec![],
            next_seq: since_seq,
            truncated: false,
        }
    }

    /// Subscribe to cursor changes without stopping collection.
    pub fn on_logs(cb: Callback<LogsCursor>) -> Stop {
        Stop::new(|| {})
    }

    /// Change the minimum collected level.
    pub async fn set_log_level(level: LogLevel) -> Result<(), String> {
        Err("unavailable".into())
    }

    /// Pause presentation, not collection.
    pub fn pause_logs(paused: bool) {}

    /// Clear buffered entries.
    pub fn clear_logs() {}

    /// Format matching lines for export.
    pub fn export_logs(level: LogLevel, query: String) -> String {
        "unavailable".into()
    }
}

/// Backup native API.
#[module]
pub struct Backup;
#[module]
impl Backup {
    /// Watch backup progress and targets.
    pub async fn view() -> Signal<BackupView> {
        signal(BackupView {
            targets: vec![],
            busy: false,
            icloud_available: false,
        })
    }

    /// Write a portable snapshot.
    pub async fn export_file(path: String) -> Result<(), String> {
        run(|host| async move {
            use tokio::io::AsyncWriteExt;
            let snapshot =
                backup::export(&host.db, std::env::consts::OS, env!("CARGO_PKG_VERSION"))?;
            let mut options = tokio::fs::OpenOptions::new();
            options.create_new(true).write(true);
            #[cfg(unix)]
            options.mode(0o600);
            let storage = |_: std::io::Error| backup::BackupError::Storage(String::new());
            let mut file = options.open(path).await.map_err(storage)?;
            file.write_all(&snapshot.encode()).await.map_err(storage)?;
            file.sync_all().await.map_err(storage)?;
            Ok(())
        })
        .await
    }

    /// Preview a current or legacy backup.
    pub async fn inspect_file(path: String) -> Result<FileInfo, String> {
        run(|host| async move {
            let info = views::snapshot(path).await?.info();
            Ok(FileInfo {
                legacy: false,
                created_at: info.created_at,
                device: info.device,
                app_version: info.app_version,
                profiles: info.counts.profiles as f64,
                plans: info.counts.plans as f64,
            })
        })
        .await
    }

    /// Restore a confirmed file using the selected policy.
    pub async fn restore_file(path: String, mode: RestoreMode) -> Result<(), String> {
        run(|host| async move {
            let snapshot = views::snapshot(path).await?;
            let mode = match mode {
                RestoreMode::Replace => backup::RestoreMode::Replace,
                RestoreMode::Merge => backup::RestoreMode::Merge,
            };
            host.library
                .profiles
                .restore(Box::new(move || {
                    backup::restore(&host.db, &snapshot, mode)
                        .map_err(|err| store::StoreError::Unusable(err.code().into()))?;
                    host.settings.reload()?;
                    Ok(())
                }))
                .await?;
            Ok(())
        })
        .await
    }

    /// Enable Apple cloud backup.
    pub async fn enable_i_cloud() -> Result<(), String> {
        Err("unavailable".into())
    }

    /// Authorize Drive backup through the platform redirect.
    pub async fn sign_in_google() -> Result<(), String> {
        Err("unavailable".into())
    }

    /// Disconnect Drive without deleting remote files.
    pub async fn sign_out_google() -> Result<(), String> {
        Err("unavailable".into())
    }

    /// Disable future uploads without deleting files.
    pub async fn disable_target(id: String) -> Result<(), String> {
        Err("unavailable".into())
    }

    /// Start a manual backup.
    pub async fn backup_now() -> Result<(), String> {
        Err("unavailable".into())
    }

    /// List available snapshots for the destination.
    pub async fn list(target_id: String) -> Result<Vec<BackupEntry>, String> {
        Err("unavailable".into())
    }

    /// Restore one remote snapshot.
    pub async fn restore(
        target_id: String,
        entry_id: String,
        mode: RestoreMode,
    ) -> Result<(), String> {
        Err("unavailable".into())
    }

    /// Delete all backups at the confirmed destination.
    pub async fn delete_all(target_id: String) -> Result<(), String> {
        Err("unavailable".into())
    }
}

/// About native API.
#[module]
pub struct About;
static BUNDLED: std::sync::OnceLock<Versions> = std::sync::OnceLock::new();

pub fn install_versions(versions: Versions) -> Result<(), String> {
    BUNDLED
        .set(versions)
        .map_err(|_| "already_installed".into())
}

#[module]
impl About {
    /// Read component versions.
    pub fn versions() -> Versions {
        if let Some(versions) = BUNDLED.get() {
            return versions.clone();
        }
        Versions {
            app: env!("CARGO_PKG_VERSION").into(),
            core: "unavailable".into(),
            service: "unavailable".into(),
        }
    }

    /// List bundled license notices.
    pub fn licenses() -> Vec<License> {
        vec![]
    }

    /// Write sanitized diagnostics locally.
    pub async fn export_diagnostics(path: String) -> Result<(), String> {
        Err("unavailable".into())
    }

    /// List local crash reports without uploading them.
    pub async fn crash_reports() -> Result<Vec<CrashReport>, String> {
        Err("unavailable".into())
    }
}

/// I18n native API.
#[module]
pub struct I18n;
#[module]
impl I18n {
    /// Watch the resolved language.
    pub async fn language() -> Signal<Language> {
        let language = |value: &app::Language| match value {
            app::Language::Zh => Language::Zh,
            app::Language::En => Language::En,
        };
        match app::App::try_global() {
            Some(app) => bridge(app.i18n.language(), language),
            None => signal(Language::En),
        }
    }

    /// Format a native message synchronously.
    pub fn t(key: String, args: Option<std::collections::BTreeMap<String, String>>) -> String {
        match app::App::try_global() {
            Some(app) => app.i18n.t(key, args),
            None => key,
        }
    }

    /// Translate an error by stable code.
    pub fn error_text(err: AppError) -> String {
        match app::App::try_global() {
            Some(app) => app.i18n.error_text(app::AppError {
                code: err.code,
                message: err.message,
                retryable: err.retryable,
                retry_after_s: err.retry_after_s,
            }),
            None if err.message.is_empty() => err.code,
            None => err.message,
        }
    }
}

/// A count from TSX as the catalogue's whole number (negative and non-finite read as zero).
fn whole(value: f64) -> u64 {
    if value.is_finite() && value > 0.0 { value as u64 } else { 0 }
}

/// Format native API.
#[module]
pub struct Format;
#[module]
impl Format {
    /// Format a byte count.
    pub fn size(bytes: f64) -> String {
        app::App::try_global().map_or_else(|| "—".into(), |app| app.i18n.size(whole(bytes)))
    }

    /// Format bytes per second.
    pub fn rate(bps: f64) -> String {
        app::App::try_global().map_or_else(|| "—".into(), |app| app.i18n.rate(whole(bps)))
    }

    /// Format elapsed seconds.
    pub fn uptime(seconds: f64) -> String {
        app::App::try_global().map_or_else(|| "—".into(), |app| app.i18n.uptime(whole(seconds)))
    }

    /// Format delay and classify quality.
    pub fn latency(ms: Option<f64>) -> Latency {
        let Some(app) = app::App::try_global() else {
            return Latency { text: "—".into(), level: LatencyLevel::Unknown };
        };
        let latency = app.i18n.latency(ms.map(|value| whole(value).min(u32::MAX as u64) as u32));
        Latency {
            text: latency.text,
            level: match latency.level {
                app::LatencyLevel::Unknown => LatencyLevel::Unknown,
                app::LatencyLevel::Good => LatencyLevel::Good,
                app::LatencyLevel::Fair => LatencyLevel::Fair,
                app::LatencyLevel::Poor => LatencyLevel::Poor,
            },
        }
    }

    /// Format Unix seconds as a calendar date.
    pub fn date(ts: f64) -> String {
        app::App::try_global().map_or_else(|| "—".into(), |app| app.i18n.date(ts))
    }

    /// Format relative time.
    pub fn ago(ts: f64) -> String {
        app::App::try_global().map_or_else(|| "—".into(), |app| app.i18n.ago(ts))
    }
}
#[cfg(not(any(target_os = "android", target_os = "ios")))]
/// Desktop native API.
#[module]
pub struct Desktop;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[module]
impl Desktop {
    /// Watch tray state.
    pub async fn tray() -> Signal<TrayModel> {
        bridge(app::App::global().desktop.tray(), |model| TrayModel {
            connected: model.connected,
            items: model
                .items
                .iter()
                .map(|item| TrayItem {
                    id: item.id.clone(),
                    label: item.label.clone(),
                    enabled: item.enabled,
                    checked: item.checked,
                })
                .collect(),
        })
    }

    /// Resolve window close policy.
    pub fn close_requested() -> CloseAction {
        match app::App::global().desktop.close_requested() {
            app::CloseAction::Hide => CloseAction::Hide,
            app::CloseAction::Quit => CloseAction::Quit,
        }
    }

    /// Whether this process was started at login.
    #[getter]
    pub fn launched_at_login() -> bool {
        app::App::global().desktop.launched_at_login()
    }
}
#[native_module("openweir")]
fn native(registry: &mut Registry) {
    registry.module::<Tunnel>();
    registry.module::<App>();
    registry.module::<Home>();
    registry.module::<Profiles>();
    registry.module::<Accounts>();
    registry.class::<SignInFlow>();
    registry.module::<Settings>();
    registry.module::<Activity>();
    registry.module::<Backup>();
    registry.module::<About>();
    registry.module::<I18n>();
    registry.module::<Format>();
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    registry.module::<Desktop>();
}
