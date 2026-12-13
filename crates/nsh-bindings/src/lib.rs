//! Native openweir module. The TS adapter groups Format and SignInFlow and exposes the launch property.
#![allow(
    unused_variables,
    reason = "Contract parameters are consumed by the implementing tasks"
)]
pub use ffi;
use nsh_core::prelude::{
    Callback, Instance, JsObject, PropEnum, Registry, Signal, Stop, class, module, native_module,
};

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
        todo!()
    }

    /// Start the active configuration.
    pub async fn connect() -> Result<(), String> {
        todo!()
    }

    /// Stop the tunnel.
    pub async fn disconnect() -> Result<(), String> {
        todo!()
    }

    /// Connect or disconnect according to the current phase.
    pub async fn toggle() -> Result<(), String> {
        todo!()
    }

    /// Change routing mode.
    pub async fn set_mode(mode: Mode) -> Result<(), String> {
        todo!()
    }

    /// Change TUN capture.
    pub async fn set_tun(on: bool) -> Result<(), String> {
        todo!()
    }

    /// Change system proxy capture.
    pub async fn set_system_proxy(on: bool) -> Result<(), String> {
        todo!()
    }

    /// Request ownership with user authorization.
    pub async fn take_over() -> Result<(), String> {
        todo!()
    }

    /// Request system extension deactivation.
    pub async fn deactivate_extension() -> Result<(), String> {
        todo!()
    }

    /// Re-read host status.
    pub async fn refresh() -> Result<(), String> {
        todo!()
    }
}

/// App native API.
#[module]
pub struct App;
#[module]
impl App {
    /// Adjust polling for visibility.
    pub fn set_foreground(visible: bool) {
        todo!()
    }

    /// Update current page for polling.
    pub fn set_page(page: Page) {
        todo!()
    }

    /// Subscribe to application notifications until stopped.
    pub fn on_event(cb: Callback<Event>) -> Stop {
        todo!()
    }

    /// Validate an incoming link and return a safe action.
    pub fn handle_link(raw: String) -> LinkAction {
        todo!()
    }

    /// Apply the platform shutdown policy.
    pub async fn quit(reason: QuitReason) -> Result<QuitOutcome, String> {
        todo!()
    }
}

/// Home native API.
#[module]
pub struct Home;
#[module]
impl Home {
    /// Watch current proxy groups.
    pub async fn panel() -> Signal<HomePanel> {
        todo!()
    }

    /// Select a member of a manual group.
    pub async fn select_proxy(group: String, proxy: String) -> Result<(), String> {
        todo!()
    }

    /// Measure delays for one group or all groups.
    pub async fn test_delays(group: Option<String>) -> Result<(), String> {
        todo!()
    }

    /// List localized map regions.
    pub fn regions() -> Vec<RegionInfo> {
        todo!()
    }

    /// Resolve a cached flag path if available.
    pub async fn flag_path(code: String) -> Result<Option<String>, String> {
        todo!()
    }
}

/// Profiles native API.
#[module]
pub struct Profiles;
#[module]
impl Profiles {
    /// Watch the profile list.
    pub async fn view() -> Signal<ProfilesView> {
        todo!()
    }

    /// Import a subscription URL or a pending install handle.
    pub async fn import_url(
        url: String,
        name: Option<String>,
        auto_update: Option<bool>,
        hours: Option<f64>,
    ) -> Result<(), String> {
        todo!()
    }

    /// Import a local configuration.
    pub async fn import_file(path: String) -> Result<(), String> {
        todo!()
    }

    /// Import pasted node links.
    pub async fn import_links(text: String, name: String) -> Result<(), String> {
        todo!()
    }

    /// Apply supplied profile fields.
    pub async fn edit(id: String, edit: ProfileEdit) -> Result<(), String> {
        todo!()
    }

    /// Refresh one profile.
    pub async fn update(id: String) -> Result<(), String> {
        todo!()
    }

    /// Select and apply a profile.
    pub async fn activate(id: String) -> Result<(), String> {
        todo!()
    }

    /// Change scheduled updates.
    pub async fn set_auto_update(id: String, on: bool) -> Result<(), String> {
        todo!()
    }

    /// Preview removal before confirmation.
    pub async fn removal(id: String) -> Result<Removal, String> {
        todo!()
    }

    /// Delete a confirmed profile.
    pub async fn remove(id: String) -> Result<(), String> {
        todo!()
    }
}

/// Accounts native API.
#[module]
pub struct Accounts;
#[module]
impl Accounts {
    /// Watch provider summaries.
    pub async fn view() -> Signal<AccountsView> {
        todo!()
    }

    /// Load public providers.
    pub async fn directory() -> Result<Vec<ListedProvider>, String> {
        todo!()
    }

    /// Get a validated local logo path.
    pub async fn logo(url: String) -> Result<Option<String>, String> {
        todo!()
    }

    /// Refresh one account.
    pub async fn sync(id: String) -> Result<(), String> {
        todo!()
    }

    /// Refresh stale accounts.
    pub async fn sync_all(max_age_s: Option<f64>) -> Result<(), String> {
        todo!()
    }

    /// Preview sign-out consequences.
    pub async fn sign_out_removal(id: String) -> Result<ProviderRemoval, String> {
        todo!()
    }

    /// Forget an account and its managed profiles.
    pub async fn sign_out(id: String) -> Result<(), String> {
        todo!()
    }

    /// Select the specified remote subscription.
    pub async fn r#use(id: String, remote_id: f64) -> Result<(), String> {
        todo!()
    }

    /// Return the account security destination.
    pub fn security_url(id: String) -> String {
        todo!()
    }

    /// Return the device management destination.
    pub fn devices_url(id: String) -> String {
        todo!()
    }
}

/// SignInFlow native API.
#[class]
pub struct SignInFlow;
#[class]
impl SignInFlow {
    /// Start an isolated flow, optionally prefilling an address.
    pub fn new(address: Option<String>) -> Self {
        todo!()
    }

    /// Resolve site policy and reset earlier credentials.
    pub async fn probe(this: Instance<Self>, address: String) -> Result<Probe, String> {
        todo!()
    }

    /// Submit credentials and return only the next prompt.
    pub async fn sign_in_password(
        this: Instance<Self>,
        identifier: String,
        pw: String,
    ) -> Result<Step, String> {
        todo!()
    }

    /// Request an email verification code.
    pub async fn send_email_code(this: Instance<Self>, email: String) -> Result<(), String> {
        todo!()
    }

    /// Submit the one-time code.
    pub async fn sign_in_email_code(
        this: Instance<Self>,
        email: String,
        code: String,
    ) -> Result<Step, String> {
        todo!()
    }

    /// Verify TOTP against the in-memory challenge.
    pub async fn verify_two_factor(this: Instance<Self>, code: String) -> Result<Step, String> {
        todo!()
    }

    /// Persist the session after replacement consent.
    pub async fn complete(this: Instance<Self>, replace: bool) -> Result<SignedIn, String> {
        todo!()
    }
}

/// Settings native API.
#[module]
pub struct Settings;
#[module]
impl Settings {
    /// Watch effective preferences.
    pub async fn settings() -> Signal<SettingsView> {
        todo!()
    }

    /// Persist changed fields only.
    pub async fn update(patch: SettingsPatch) -> Result<(), String> {
        todo!()
    }

    /// Watch effective launch registration.
    pub async fn login_item() -> Signal<LoginItemStatus> {
        todo!()
    }

    /// Request launch registration or removal.
    pub async fn set_launch_at_login(on: bool) -> Result<(), String> {
        todo!()
    }

    /// Watch capture availability.
    pub async fn system_proxy_available() -> Signal<bool> {
        todo!()
    }
}

/// Activity native API.
#[module]
pub struct Activity;
#[module]
impl Activity {
    /// Poll only while at least one listener is active.
    pub fn on_connections(cb: Callback<Vec<ConnectionRow>>) -> Stop {
        todo!()
    }

    /// Close the named connection.
    pub async fn close_connection(id: String) -> Result<(), String> {
        todo!()
    }

    /// Close every connection.
    pub async fn close_all() -> Result<(), String> {
        todo!()
    }

    /// Read matching lines after the cursor.
    pub fn logs(since_seq: f64, level: LogLevel, query: String) -> LogPage {
        todo!()
    }

    /// Subscribe to cursor changes without stopping collection.
    pub fn on_logs(cb: Callback<LogsCursor>) -> Stop {
        todo!()
    }

    /// Change the minimum collected level.
    pub async fn set_log_level(level: LogLevel) -> Result<(), String> {
        todo!()
    }

    /// Pause presentation, not collection.
    pub fn pause_logs(paused: bool) {
        todo!()
    }

    /// Clear buffered entries.
    pub fn clear_logs() {
        todo!()
    }

    /// Format matching lines for export.
    pub fn export_logs(level: LogLevel, query: String) -> String {
        todo!()
    }
}

/// Backup native API.
#[module]
pub struct Backup;
#[module]
impl Backup {
    /// Watch backup progress and targets.
    pub async fn view() -> Signal<BackupView> {
        todo!()
    }

    /// Write a portable snapshot.
    pub async fn export_file(path: String) -> Result<(), String> {
        todo!()
    }

    /// Preview a current or legacy backup.
    pub async fn inspect_file(path: String) -> Result<FileInfo, String> {
        todo!()
    }

    /// Restore a confirmed file using the selected policy.
    pub async fn restore_file(path: String, mode: RestoreMode) -> Result<(), String> {
        todo!()
    }

    /// Enable Apple cloud backup.
    pub async fn enable_i_cloud() -> Result<(), String> {
        todo!()
    }

    /// Authorize Drive backup through the platform redirect.
    pub async fn sign_in_google() -> Result<(), String> {
        todo!()
    }

    /// Disconnect Drive without deleting remote files.
    pub async fn sign_out_google() -> Result<(), String> {
        todo!()
    }

    /// Disable future uploads without deleting files.
    pub async fn disable_target(id: String) -> Result<(), String> {
        todo!()
    }

    /// Start a manual backup.
    pub async fn backup_now() -> Result<(), String> {
        todo!()
    }

    /// List available snapshots for the destination.
    pub async fn list(target_id: String) -> Result<Vec<BackupEntry>, String> {
        todo!()
    }

    /// Restore one remote snapshot.
    pub async fn restore(
        target_id: String,
        entry_id: String,
        mode: RestoreMode,
    ) -> Result<(), String> {
        todo!()
    }

    /// Delete all backups at the confirmed destination.
    pub async fn delete_all(target_id: String) -> Result<(), String> {
        todo!()
    }
}

/// About native API.
#[module]
pub struct About;
#[module]
impl About {
    /// Read component versions.
    pub fn versions() -> Versions {
        todo!()
    }

    /// List bundled license notices.
    pub fn licenses() -> Vec<License> {
        todo!()
    }

    /// Write sanitized diagnostics locally.
    pub async fn export_diagnostics(path: String) -> Result<(), String> {
        todo!()
    }

    /// List local crash reports without uploading them.
    pub async fn crash_reports() -> Result<Vec<CrashReport>, String> {
        todo!()
    }
}

/// I18n native API.
#[module]
pub struct I18n;
#[module]
impl I18n {
    /// Watch the resolved language.
    pub async fn language() -> Signal<Language> {
        todo!()
    }

    /// Format a native message synchronously.
    pub fn t(key: String, args: Option<std::collections::BTreeMap<String, String>>) -> String {
        todo!()
    }

    /// Translate an error by stable code.
    pub fn error_text(err: AppError) -> String {
        todo!()
    }
}

/// Format native API.
#[module]
pub struct Format;
#[module]
impl Format {
    /// Format a byte count.
    pub fn size(bytes: f64) -> String {
        todo!()
    }

    /// Format bytes per second.
    pub fn rate(bps: f64) -> String {
        todo!()
    }

    /// Format elapsed seconds.
    pub fn uptime(seconds: f64) -> String {
        todo!()
    }

    /// Format delay and classify quality.
    pub fn latency(ms: Option<f64>) -> Latency {
        todo!()
    }

    /// Format Unix seconds in local time.
    pub fn date(ts: f64) -> String {
        todo!()
    }

    /// Format relative time.
    pub fn ago(ts: f64) -> String {
        todo!()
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
        todo!()
    }

    /// Resolve window close policy.
    pub fn close_requested() -> CloseAction {
        todo!()
    }

    /// Whether this process was started at login.
    #[getter]
    pub fn launched_at_login() -> bool {
        todo!()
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
