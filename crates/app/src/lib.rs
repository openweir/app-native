//! UI-independent services. Watch receivers publish snapshots; commands execute on the business runtime.
#![allow(
    unused_variables,
    reason = "Contract parameters are consumed by the implementing tasks"
)]
pub use backup::RestoreMode;
use backup::{ICloudLibrary, OAuthRedirect};
use client::{ElevatedHelper, KernelBackend};
pub use client::{LogLevel, Mode, Takeover};
pub use platform::QuitReason;
use platform::autostart::LoginItem;
pub use product::ClientPlatform;
use std::{path::PathBuf, sync::Arc};
use store::secrets::CredentialStore;
use tokio::sync::{broadcast, watch};
mod error;
mod host;
mod provider;
mod runtime;
use runtime::Shared;
#[cfg(test)]
mod tests;
/// Supported phase values.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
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

/// Supported page values.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum Page {
    Home,
    Profiles,
    Accounts,
    Settings,
    Activity,
    Backup,
    About,
}

/// Supported quit outcome values.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum QuitOutcome {
    Quit,
    Cancelled,
}

/// Supported language values.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum Language {
    Zh,
    En,
}

/// Supported language pref values.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum LanguagePref {
    System,
    Zh,
    En,
}

/// Supported appearance values.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum Appearance {
    System,
    Light,
    Dark,
}

/// Supported close action values.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum CloseAction {
    Hide,
    Quit,
}

/// Supported tun stack values.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum TunStack {
    Profile,
    System,
    Mips,
    Gvisor,
    Mixed,
}

/// Supported delay test values.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum DelayTest {
    Http,
    Tcp,
}

/// Supported per app mode values.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum PerAppMode {
    Off,
    Include,
    Exclude,
}

/// Supported link kind values.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum LinkKind {
    Install,
    Provider,
    Ignored,
}

/// Supported profile kind values.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum ProfileKind {
    Subscription,
    File,
    Provider,
}

/// Supported condition values.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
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
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum ProviderState {
    SignedIn,
    SignInRequired,
    AccountDisabled,
    CredentialsUnavailable,
}

/// Supported step kind values.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum StepKind {
    TwoFactor,
    Confirm,
    Replace,
}

/// Supported latency level values.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum LatencyLevel {
    Unknown,
    Good,
    Fair,
    Poor,
}

/// Sanitized error with a stable identifier and optional retry delay.
#[derive(Clone, Debug, PartialEq)]
pub struct AppError {
    pub code: String,
    pub message: String,
    pub retryable: bool,
    pub retry_after_s: Option<f64>,
}

/// Bytes per second and cumulative bytes.
#[derive(Clone, Debug, PartialEq)]
pub struct Traffic {
    pub up: u64,
    pub down: u64,
    pub up_total: u64,
    pub down_total: u64,
}

/// Forty samples per direction, oldest first.
#[derive(Clone, Debug, PartialEq)]
pub struct History {
    pub up: [u64; 40],
    pub down: [u64; 40],
}

/// Tunnel snapshot with effective capture settings.
#[derive(Clone, Debug, PartialEq)]
pub struct TunnelState {
    pub phase: Phase,
    pub mode: Mode,
    pub started_at_ms: u64,
    pub tun_enabled: bool,
    pub system_proxy_enabled: bool,
    pub takeover: Takeover,
    pub can_take_over: bool,
    pub core_available: bool,
    pub traffic: Traffic,
    pub history: History,
    pub last_error: Option<AppError>,
}

/// An install handle replaces sensitive URL contents.
#[derive(Clone, Debug, PartialEq)]
pub struct LinkAction {
    pub kind: LinkKind,
    pub origin: Option<String>,
    pub name: Option<String>,
    pub handle: Option<String>,
}

/// A selectable proxy with its last delay.
#[derive(Clone, Debug, PartialEq)]
pub struct Node {
    pub name: String,
    pub kind: String,
    pub delay_ms: Option<u32>,
    pub selected: bool,
}

/// Proxies grouped by region.
#[derive(Clone, Debug, PartialEq)]
pub struct Region {
    pub code: String,
    pub nodes: Vec<Node>,
}

/// Active choice and available members of a proxy group.
#[derive(Clone, Debug, PartialEq)]
pub struct Group {
    pub name: String,
    pub kind: String,
    pub now: String,
    pub selectable: bool,
    pub auto_member: Option<String>,
    pub regions: Vec<Region>,
    pub others: Vec<String>,
}

/// Mode-specific groups; empty while disconnected.
#[derive(Clone, Debug, PartialEq)]
pub struct HomePanel {
    pub mode: Mode,
    pub groups: Vec<Group>,
}

/// Localized region and map coordinates.
#[derive(Clone, Debug, PartialEq)]
pub struct RegionInfo {
    pub code: String,
    pub name: String,
    pub lon: f64,
    pub lat: f64,
}

/// Traffic in bytes and expiry in epoch seconds.
#[derive(Clone, Debug, PartialEq)]
pub struct Usage {
    pub upload: u64,
    pub download: u64,
    pub total: u64,
    pub expire: f64,
}

/// Profile metadata without configuration or subscription URLs.
#[derive(Clone, Debug, PartialEq)]
pub struct ProfileRow {
    pub id: String,
    pub name: String,
    pub kind: ProfileKind,
    pub active: bool,
    pub in_pool: bool,
    pub auto_update: bool,
    pub hours: f64,
    pub updated_at: f64,
    pub usage: Option<Usage>,
    pub proxy_count: Option<u32>,
    pub status: String,
    pub condition: Option<Condition>,
    pub notice: Option<String>,
    pub update_failed: bool,
}

/// Ordered profiles and active id.
#[derive(Clone, Debug, PartialEq)]
pub struct ProfilesView {
    pub rows: Vec<ProfileRow>,
    pub active: Option<String>,
}

/// Omitted fields retain their previous values.
#[derive(Clone, PartialEq)]
pub struct ProfileEdit {
    pub name: Option<String>,
    pub url: Option<String>,
    pub auto_update: Option<bool>,
    pub hours: Option<f64>,
}

/// Selection and pool impact before removal.
#[derive(Clone, Debug, PartialEq)]
pub struct Removal {
    pub profile: ProfileRow,
    pub active: bool,
    pub successor: Option<ProfileRow>,
    pub pool_nodes: Option<u32>,
}

/// Public directory entry.
#[derive(Clone, Debug, PartialEq)]
pub struct ListedProvider {
    pub name: String,
    pub origin: String,
    pub logo: Option<String>,
}

/// Sanitized subscription summary without download links.
#[derive(Clone, Debug, PartialEq)]
pub struct Subscription {
    pub id: i64,
    pub plan_id: String,
    pub name: String,
    pub status: String,
    pub usable: bool,
    pub condition: Condition,
    pub usage: Usage,
    pub notice: Option<String>,
}

/// Provider account with last known billing status.
#[derive(Clone, Debug, PartialEq)]
pub struct AccountRow {
    pub id: String,
    pub name: String,
    pub origin: String,
    pub account: String,
    pub state: ProviderState,
    pub subscriptions: Vec<Subscription>,
    pub active: Option<i64>,
    pub synced_at: Option<f64>,
    pub error: Option<AppError>,
}

/// Account list in display order.
#[derive(Clone, Debug, PartialEq)]
pub struct AccountsView {
    pub rows: Vec<AccountRow>,
}

/// Managed profiles removed by sign-out.
#[derive(Clone, Debug, PartialEq)]
pub struct ProviderRemoval {
    pub provider: AccountRow,
    pub profiles: Vec<ProfileRow>,
    pub active: bool,
    pub successor: Option<ProfileRow>,
}

/// Public authentication policy and existing account match.
#[derive(Clone, Debug, PartialEq)]
pub struct Probe {
    pub origin: String,
    pub name: String,
    pub methods: Vec<String>,
    pub captcha: Vec<String>,
    pub code_length: u32,
    pub provider_id: Option<String>,
}

/// Next sign-in prompt without session or challenge credentials.
#[derive(Clone, Debug, PartialEq)]
pub struct Step {
    pub kind: StepKind,
    pub methods: Vec<String>,
    pub account: Option<String>,
    pub expires_at: Option<f64>,
}

/// Result of committing a completed sign-in.
#[derive(Clone, Debug, PartialEq)]
pub struct SignedIn {
    pub provider: AccountRow,
    pub profiles: ProfilesView,
}

/// Effective user preferences including platform options.
#[derive(Clone, Debug, PartialEq)]
pub struct SettingsView {
    pub language: LanguagePref,
    pub appearance: Appearance,
    pub close_action: CloseAction,
    pub launch_at_login: bool,
    pub tun: bool,
    pub system_proxy: bool,
    pub mixed_port: u16,
    pub allow_lan: bool,
    pub tun_stack: TunStack,
    pub include_all_networks: bool,
    pub warp_protocol: String,
    pub delay_test: DelayTest,
    pub per_app_mode: PerAppMode,
    pub per_app_packages: Vec<String>,
    pub notifications: bool,
}

/// Unspecified preferences are unchanged.
#[derive(Clone, Debug, PartialEq)]
pub struct SettingsPatch {
    pub language: Option<LanguagePref>,
    pub appearance: Option<Appearance>,
    pub close_action: Option<CloseAction>,
    pub launch_at_login: Option<bool>,
    pub tun: Option<bool>,
    pub system_proxy: Option<bool>,
    pub mixed_port: Option<u16>,
    pub allow_lan: Option<bool>,
    pub tun_stack: Option<TunStack>,
    pub include_all_networks: Option<bool>,
    pub warp_protocol: Option<String>,
    pub delay_test: Option<DelayTest>,
    pub per_app_mode: Option<PerAppMode>,
    pub per_app_packages: Option<Vec<String>>,
    pub notifications: Option<bool>,
}

/// Effective login item registration.
#[derive(Clone, Debug, PartialEq)]
pub struct LoginItemStatus {
    pub enabled: bool,
    pub needs_approval: bool,
}

/// Live flow with byte totals and per-second rates.
#[derive(Clone, Debug, PartialEq)]
pub struct ConnectionRow {
    pub id: String,
    pub host: String,
    pub network: String,
    pub rule: String,
    pub chains: Vec<String>,
    pub process: String,
    pub upload: u64,
    pub download: u64,
    pub up: u64,
    pub down: u64,
    pub started_at_ms: u64,
    pub source: String,
    pub destination: String,
    pub rule_entry_id: String,
}

/// One sanitized log line with monotonic sequence number.
#[derive(Clone, Debug, PartialEq)]
pub struct LogRow {
    pub seq: u64,
    pub level: LogLevel,
    pub message: String,
    pub time_ms: u64,
}

/// Filtered log slice and continuation cursor.
#[derive(Clone, Debug, PartialEq)]
pub struct LogPage {
    pub rows: Vec<LogRow>,
    pub next_seq: u64,
    pub truncated: bool,
}

/// Notification of newly available log data.
#[derive(Clone, Debug, PartialEq)]
pub struct LogsCursor {
    pub seq: u64,
    pub paused: bool,
}

/// Backup destination and last upload outcome.
#[derive(Clone, Debug, PartialEq)]
pub struct BackupTarget {
    pub id: String,
    pub provider: String,
    pub account: String,
    pub last_backup_at: Option<f64>,
    pub last_error: Option<String>,
}

/// Enabled destinations and progress state.
#[derive(Clone, Debug, PartialEq)]
pub struct BackupView {
    pub targets: Vec<BackupTarget>,
    pub busy: bool,
    pub icloud_available: bool,
}

/// Backup preview before destructive operations.
#[derive(Clone, Debug, PartialEq)]
pub struct FileInfo {
    pub legacy: bool,
    pub created_at: f64,
    pub device: String,
    pub app_version: String,
    pub profiles: u32,
    pub plans: u32,
}

/// Remote backup preview and byte length.
#[derive(Clone, Debug, PartialEq)]
pub struct BackupEntry {
    pub id: String,
    pub info: FileInfo,
    pub size: u64,
}

/// Installed component versions.
#[derive(Clone, Debug, PartialEq)]
pub struct Versions {
    pub app: String,
    pub core: String,
    pub service: String,
}

/// Bundled dependency notice.
#[derive(Clone, Debug, PartialEq)]
pub struct License {
    pub name: String,
    pub version: String,
    pub license: String,
    pub text: String,
}

/// Local crash metadata without raw report contents.
#[derive(Clone, Debug, PartialEq)]
pub struct CrashReport {
    pub id: String,
    pub created_at: f64,
    pub summary: String,
}

/// Formatted delay and display category.
#[derive(Clone, Debug, PartialEq)]
pub struct Latency {
    pub text: String,
    pub level: LatencyLevel,
}

/// Stable tray action and localized label.
#[derive(Clone, Debug, PartialEq)]
pub struct TrayItem {
    pub id: String,
    pub label: String,
    pub enabled: bool,
    pub checked: bool,
}

/// Desktop menu state.
#[derive(Clone, Debug, PartialEq)]
pub struct TrayModel {
    pub connected: bool,
    pub items: Vec<TrayItem>,
}
impl AppError {
    /// Stable, untranslated error identifier for feedback and diagnostics.
    pub fn code(&self) -> &str {
        &self.code
    }
}

/// Platform dependencies. Inject an iOS backend through `AppConfig::backend`; otherwise use the platform default.
pub struct AppConfig {
    pub data_dir: PathBuf,
    pub platform: ClientPlatform,
    pub backend: Option<Arc<dyn KernelBackend>>,
    pub credentials: Arc<dyn CredentialStore>,
    pub login_item: Arc<dyn LoginItem>,
    pub icloud: Option<Arc<dyn ICloudLibrary>>,
    pub oauth: Option<Arc<dyn OAuthRedirect>>,
    pub ui_languages: Vec<String>,
    pub launched_at_login: bool,
    pub elevated_helper: Option<Arc<dyn ElevatedHelper>>,
}

/// Process-wide services sharing one business runtime.
pub struct App {
    shared: Arc<Shared>,
    pub tunnel: TunnelService,
    pub home: HomeService,
    pub profiles: ProfilesService,
    pub accounts: AccountsService,
    pub settings: SettingsService,
    pub activity: ActivityService,
    pub backup: BackupService,
    pub about: AboutService,
    pub desktop: DesktopService,
    pub i18n: I18nService,
}

/// One-shot events delivered independently of state snapshots.
#[derive(Clone)]
pub enum AppEvent {
    LinkReceived(LinkAction),
    ShowWindow,
    SystemProxyUnavailable,
    RestoreCompleted,
}
impl App {
    /// Open the application and its separate two-worker runtime.
    pub fn open(config: AppConfig) -> Result<Arc<App>, AppError> {
        let shared = Arc::new(Shared::open(config)?);
        Ok(Arc::new(Self {
            tunnel: TunnelService {
                _shared: shared.clone(),
            },
            home: HomeService {
                _shared: shared.clone(),
            },
            profiles: ProfilesService {
                _shared: shared.clone(),
            },
            accounts: AccountsService {
                _shared: shared.clone(),
            },
            settings: SettingsService {
                _shared: shared.clone(),
            },
            activity: ActivityService {
                _shared: shared.clone(),
            },
            backup: BackupService {
                _shared: shared.clone(),
            },
            about: AboutService {
                _shared: shared.clone(),
            },
            desktop: DesktopService {
                shared: shared.clone(),
            },
            i18n: I18nService {
                _shared: shared.clone(),
            },
            shared,
        }))
    }

    /// Install the process-wide application once.
    pub fn install_global(app: Arc<App>) {
        let _ = runtime::GLOBAL.set(app);
    }

    /// Get the installed application. Panics if called before installation.
    pub fn global() -> Arc<App> {
        runtime::GLOBAL
            .get()
            .cloned()
            .expect("install_global must precede global")
    }

    /// Adjust polling to match visibility.
    pub fn set_foreground(&self, visible: bool) {
        self.shared
            .foreground
            .send_if_modified(|current| std::mem::replace(current, visible) != visible);
    }

    /// Set the visible page for polling.
    pub fn set_page(&self, page: Page) {
        self.shared
            .page
            .send_if_modified(|current| std::mem::replace(current, page) != page);
    }

    /// Publish a sanitized action. Until link parsing is available, reject all input.
    pub fn handle_link(&self, raw: &str) -> LinkAction {
        let action = LinkAction {
            kind: LinkKind::Ignored,
            origin: None,
            name: None,
            handle: None,
        };
        let _ = self
            .shared
            .events
            .send(AppEvent::LinkReceived(action.clone()));
        action
    }

    /// Subscribe to one-shot events.
    pub fn events(&self) -> broadcast::Receiver<AppEvent> {
        self.shared.events.subscribe()
    }

    /// Shut down according to the platform termination policy.
    pub async fn quit(&self, reason: QuitReason) -> QuitOutcome {
        self.shared.quit(reason).await
    }
}

/// Shared tunnel operations.
pub struct TunnelService {
    _shared: Arc<Shared>,
}
impl TunnelService {
    /// Watch the latest tunnel and traffic snapshot.
    pub fn state(&self) -> watch::Receiver<TunnelState> {
        todo!()
    }

    /// Start the active configuration.
    pub async fn connect(&self) -> Result<(), AppError> {
        todo!()
    }

    /// Stop the tunnel.
    pub async fn disconnect(&self) -> Result<(), AppError> {
        todo!()
    }

    /// Connect or disconnect according to the current phase.
    pub async fn toggle(&self) -> Result<(), AppError> {
        todo!()
    }

    /// Change routing mode.
    pub async fn set_mode(&self, mode: Mode) -> Result<(), AppError> {
        todo!()
    }

    /// Change TUN capture.
    pub async fn set_tun(&self, on: bool) -> Result<(), AppError> {
        todo!()
    }

    /// Change system proxy capture.
    pub async fn set_system_proxy(&self, on: bool) -> Result<(), AppError> {
        todo!()
    }

    /// Request ownership with user authorization.
    pub async fn take_over(&self) -> Result<(), AppError> {
        todo!()
    }

    /// Request system extension deactivation.
    pub async fn deactivate_extension(&self) -> Result<(), AppError> {
        todo!()
    }

    /// Re-read host status.
    pub async fn refresh(&self) -> Result<(), AppError> {
        todo!()
    }
}

/// Shared home operations.
pub struct HomeService {
    _shared: Arc<Shared>,
}
impl HomeService {
    /// Watch current proxy groups.
    pub fn panel(&self) -> watch::Receiver<HomePanel> {
        todo!()
    }

    /// Select a member of a manual group.
    pub async fn select_proxy(&self, group: String, proxy: String) -> Result<(), AppError> {
        todo!()
    }

    /// Measure delays for one group or all groups.
    pub async fn test_delays(&self, group: Option<String>) -> Result<(), AppError> {
        todo!()
    }

    /// List localized map regions.
    pub fn regions(&self) -> Vec<RegionInfo> {
        todo!()
    }

    /// Resolve a cached flag path if available.
    pub async fn flag_path(&self, code: String) -> Result<Option<String>, AppError> {
        todo!()
    }
}

/// Shared profiles operations.
pub struct ProfilesService {
    _shared: Arc<Shared>,
}
impl ProfilesService {
    /// Watch the profile list.
    pub fn view(&self) -> watch::Receiver<ProfilesView> {
        todo!()
    }

    /// Import a subscription URL or a pending install handle.
    pub async fn import_url(
        &self,
        url: String,
        name: Option<String>,
        auto_update: Option<bool>,
        hours: Option<f64>,
    ) -> Result<(), AppError> {
        todo!()
    }

    /// Import a local configuration.
    pub async fn import_file(&self, path: String) -> Result<(), AppError> {
        todo!()
    }

    /// Import pasted node links.
    pub async fn import_links(&self, text: String, name: String) -> Result<(), AppError> {
        todo!()
    }

    /// Apply supplied profile fields.
    pub async fn edit(&self, id: String, edit: ProfileEdit) -> Result<(), AppError> {
        todo!()
    }

    /// Refresh one profile.
    pub async fn update(&self, id: String) -> Result<(), AppError> {
        todo!()
    }

    /// Select and apply a profile.
    pub async fn activate(&self, id: String) -> Result<(), AppError> {
        todo!()
    }

    /// Change scheduled updates.
    pub async fn set_auto_update(&self, id: String, on: bool) -> Result<(), AppError> {
        todo!()
    }

    /// Preview removal before confirmation.
    pub async fn removal(&self, id: String) -> Result<Removal, AppError> {
        todo!()
    }

    /// Delete a confirmed profile.
    pub async fn remove(&self, id: String) -> Result<(), AppError> {
        todo!()
    }
}

/// Shared accounts operations.
pub struct AccountsService {
    _shared: Arc<Shared>,
}
impl AccountsService {
    /// Start an isolated sign-in with no secret values in the UI.
    pub fn sign_in_flow(&self, address: Option<String>) -> SignInFlow {
        todo!()
    }

    /// Watch provider summaries.
    pub fn view(&self) -> watch::Receiver<AccountsView> {
        todo!()
    }

    /// Load public providers.
    pub async fn directory(&self) -> Result<Vec<ListedProvider>, AppError> {
        todo!()
    }

    /// Get a validated local logo path.
    pub async fn logo(&self, url: String) -> Result<Option<String>, AppError> {
        todo!()
    }

    /// Refresh one account.
    pub async fn sync(&self, id: String) -> Result<(), AppError> {
        todo!()
    }

    /// Refresh stale accounts.
    pub async fn sync_all(&self, max_age_s: Option<f64>) -> Result<(), AppError> {
        todo!()
    }

    /// Preview sign-out consequences.
    pub async fn sign_out_removal(&self, id: String) -> Result<ProviderRemoval, AppError> {
        todo!()
    }

    /// Forget an account and its managed profiles.
    pub async fn sign_out(&self, id: String) -> Result<(), AppError> {
        todo!()
    }

    /// Select the specified remote subscription.
    pub async fn r#use(&self, id: String, remote_id: i64) -> Result<(), AppError> {
        todo!()
    }

    /// Return the account security destination.
    pub fn security_url(&self, id: String) -> String {
        todo!()
    }

    /// Return the device management destination.
    pub fn devices_url(&self, id: String) -> String {
        todo!()
    }
}

/// Shared sign in flow operations.
pub struct SignInFlow {
    _private: (),
}
impl SignInFlow {
    /// Resolve site policy and reset earlier credentials.
    pub async fn probe(&self, address: String) -> Result<Probe, AppError> {
        todo!()
    }

    /// Submit credentials and return only the next prompt.
    pub async fn sign_in_password(&self, identifier: String, pw: String) -> Result<Step, AppError> {
        todo!()
    }

    /// Request an email verification code.
    pub async fn send_email_code(&self, email: String) -> Result<(), AppError> {
        todo!()
    }

    /// Submit the one-time code.
    pub async fn sign_in_email_code(&self, email: String, code: String) -> Result<Step, AppError> {
        todo!()
    }

    /// Verify TOTP against the in-memory challenge.
    pub async fn verify_two_factor(&self, code: String) -> Result<Step, AppError> {
        todo!()
    }

    /// Persist the session after replacement consent.
    pub async fn complete(&self, replace: bool) -> Result<SignedIn, AppError> {
        todo!()
    }

    /// Cancel outstanding work and discard all secrets.
    pub fn dispose(&self) {
        todo!()
    }
}

/// Shared settings operations.
pub struct SettingsService {
    _shared: Arc<Shared>,
}
impl SettingsService {
    /// Watch effective preferences.
    pub fn settings(&self) -> watch::Receiver<SettingsView> {
        todo!()
    }

    /// Persist changed fields only.
    pub async fn update(&self, patch: SettingsPatch) -> Result<(), AppError> {
        todo!()
    }

    /// Watch effective launch registration.
    pub fn login_item(&self) -> watch::Receiver<LoginItemStatus> {
        todo!()
    }

    /// Request launch registration or removal.
    pub async fn set_launch_at_login(&self, on: bool) -> Result<(), AppError> {
        todo!()
    }

    /// Watch capture availability.
    pub fn system_proxy_available(&self) -> watch::Receiver<bool> {
        todo!()
    }
}

/// Shared activity operations.
pub struct ActivityService {
    _shared: Arc<Shared>,
}
impl ActivityService {
    /// Poll only while at least one listener is active.
    pub fn connections(&self) -> watch::Receiver<Vec<ConnectionRow>> {
        todo!()
    }

    /// Close the named connection.
    pub async fn close_connection(&self, id: String) -> Result<(), AppError> {
        todo!()
    }

    /// Close every connection.
    pub async fn close_all(&self) -> Result<(), AppError> {
        todo!()
    }

    /// Read matching lines after the cursor.
    pub fn logs(&self, since_seq: u64, level: LogLevel, query: String) -> LogPage {
        todo!()
    }

    /// Subscribe to cursor changes without stopping collection.
    pub fn logs_cursor(&self) -> watch::Receiver<LogsCursor> {
        todo!()
    }

    /// Change the minimum collected level.
    pub async fn set_log_level(&self, level: LogLevel) -> Result<(), AppError> {
        todo!()
    }

    /// Pause presentation, not collection.
    pub fn pause_logs(&self, paused: bool) {
        todo!()
    }

    /// Clear buffered entries.
    pub fn clear_logs(&self) {
        todo!()
    }

    /// Format matching lines for export.
    pub fn export_logs(&self, level: LogLevel, query: String) -> String {
        todo!()
    }
}

/// Shared backup operations.
pub struct BackupService {
    _shared: Arc<Shared>,
}
impl BackupService {
    /// Watch backup progress and targets.
    pub fn view(&self) -> watch::Receiver<BackupView> {
        todo!()
    }

    /// Write a portable snapshot.
    pub async fn export_file(&self, path: String) -> Result<(), AppError> {
        todo!()
    }

    /// Preview a current or legacy backup.
    pub async fn inspect_file(&self, path: String) -> Result<FileInfo, AppError> {
        todo!()
    }

    /// Restore a confirmed file using the selected policy.
    pub async fn restore_file(&self, path: String, mode: RestoreMode) -> Result<(), AppError> {
        todo!()
    }

    /// Enable Apple cloud backup.
    pub async fn enable_i_cloud(&self) -> Result<(), AppError> {
        todo!()
    }

    /// Authorize Drive backup without exposing credentials to the UI.
    pub async fn sign_in_google(&self) -> Result<(), AppError> {
        todo!()
    }

    /// Disconnect Drive without deleting remote files.
    pub async fn sign_out_google(&self) -> Result<(), AppError> {
        todo!()
    }

    /// Disable future uploads without deleting files.
    pub async fn disable_target(&self, id: String) -> Result<(), AppError> {
        todo!()
    }

    /// Start a manual backup.
    pub async fn backup_now(&self) -> Result<(), AppError> {
        todo!()
    }

    /// List available snapshots for the destination.
    pub async fn list(&self, target_id: String) -> Result<Vec<BackupEntry>, AppError> {
        todo!()
    }

    /// Restore one remote snapshot.
    pub async fn restore(
        &self,
        target_id: String,
        entry_id: String,
        mode: RestoreMode,
    ) -> Result<(), AppError> {
        todo!()
    }

    /// Delete all backups at the confirmed destination.
    pub async fn delete_all(&self, target_id: String) -> Result<(), AppError> {
        todo!()
    }
}

/// Shared about operations.
pub struct AboutService {
    _shared: Arc<Shared>,
}
impl AboutService {
    /// Read component versions.
    pub fn versions(&self) -> Versions {
        todo!()
    }

    /// List bundled license notices.
    pub fn licenses(&self) -> Vec<License> {
        todo!()
    }

    /// Write sanitized diagnostics locally.
    pub async fn export_diagnostics(&self, path: String) -> Result<(), AppError> {
        todo!()
    }

    /// List local crash reports without uploading them.
    pub async fn crash_reports(&self) -> Result<Vec<CrashReport>, AppError> {
        todo!()
    }
}

/// Shared i18n operations.
pub struct I18nService {
    _shared: Arc<Shared>,
}
impl I18nService {
    /// Watch the resolved language.
    pub fn language(&self) -> watch::Receiver<Language> {
        todo!()
    }

    /// Format a native message synchronously.
    pub fn t(
        &self,
        key: String,
        args: Option<std::collections::BTreeMap<String, String>>,
    ) -> String {
        todo!()
    }

    /// Translate an error by stable code.
    pub fn error_text(&self, err: AppError) -> String {
        todo!()
    }
}
impl I18nService {
    /// Format a byte count.
    pub fn size(&self, bytes: u64) -> String {
        todo!()
    }

    /// Format bytes per second.
    pub fn rate(&self, bps: u64) -> String {
        todo!()
    }

    /// Format elapsed seconds.
    pub fn uptime(&self, seconds: u64) -> String {
        todo!()
    }

    /// Format delay and classify quality.
    pub fn latency(&self, ms: Option<u32>) -> Latency {
        todo!()
    }

    /// Format Unix seconds in local time.
    pub fn date(&self, ts: f64) -> String {
        todo!()
    }

    /// Format relative time.
    pub fn ago(&self, ts: f64) -> String {
        todo!()
    }
}

/// Shared desktop operations.
pub struct DesktopService {
    shared: Arc<Shared>,
}
impl DesktopService {
    /// Watch tray state.
    pub fn tray(&self) -> watch::Receiver<TrayModel> {
        todo!()
    }

    /// Resolve window close policy.
    pub fn close_requested(&self) -> CloseAction {
        todo!()
    }

    /// Whether this process was started at login.
    pub fn launched_at_login(&self) -> bool {
        self.shared.config.launched_at_login
    }
}
