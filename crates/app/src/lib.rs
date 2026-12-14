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
mod account_service;
mod error;
mod host;
mod profile_service;
mod sign_in;
pub use sign_in::SignInFlow;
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
    Link,
    Manual,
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

/// Origin of the displayed policy groups.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PanelSource {
    Kernel,
    Configuration,
}

/// Mode-specific groups and their origin.
#[derive(Clone, Debug, PartialEq)]
pub struct HomePanel {
    pub source: PanelSource,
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
    pub provider_id: Option<String>,
    pub remote_id: Option<f64>,
    pub active: bool,
    pub in_pool: bool,
    pub has_rules: Option<bool>,
    pub auto_update: bool,
    pub hours: f64,
    pub updated_at: f64,
    pub usage: Option<Usage>,
    pub proxy_count: Option<u32>,
    pub nodes_left_out: u32,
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
    /// Alternative local profile id, never selected without consent.
    pub suggested: Option<String>,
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
    /// The tunnel's options as the app keeps them: a JSON object (D152).
    pub tunnel_settings: String,
    /// The networks and chained exits as the app keeps them: a JSON object (D152).
    pub network_settings: String,
    /// The desktops' own preferences as the app keeps them: a JSON object (D162).
    pub desktop_settings: String,
}

/// Unspecified preferences are unchanged.
#[derive(Clone, Debug, Default, PartialEq)]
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
    pub tunnel_settings: Option<String>,
    pub network_settings: Option<String>,
    pub desktop_settings: Option<String>,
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
    pub google_available: bool,
    pub google_account: Option<String>,
    pub due_at: Option<f64>,
    pub last_error: Option<String>,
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

pub use platform::tray::{TrayItem, TrayModel};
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
    pub fn binding_handles(&self) -> (tokio::runtime::Handle, Arc<profiles::Library>) {
        (self.shared.handle.clone(), self.shared._library.clone())
    }

    /// Open the application and its separate two-worker runtime.
    pub fn open(config: AppConfig) -> Result<Arc<App>, AppError> {
        Self::open_with_provider(config, None)
    }

    /// Allow embedded test hosts to supply their provider transport.
    pub fn open_with_provider(
        config: AppConfig,
        api: Option<Arc<dyn accounts::ProviderApi>>,
    ) -> Result<Arc<App>, AppError> {
        Ok(Self::from_shared(Arc::new(Shared::open(config, api)?)))
    }

    fn from_shared(shared: Arc<Shared>) -> Arc<Self> {
        shared.start_profile_tasks();
        let tunnel = TunnelService::new(shared.clone());
        let tray = watch::Sender::new(false);
        Arc::new(Self {
            home: HomeService::new(tunnel.clone()),
            settings: SettingsService::new(tunnel.clone(), tray.subscribe()),
            desktop: DesktopService::new(tunnel.clone(), tray),
            tunnel,
            profiles: ProfilesService {
                _shared: shared.clone(),
            },
            accounts: AccountsService {
                _shared: shared.clone(),
            },
            activity: ActivityService::new(shared.clone()),
            backup: BackupService::new(shared.clone()),
            about: AboutService::new(shared.clone()),
            i18n: I18nService {
                shared: shared.clone(),
            },
            shared,
        })
    }

    /// Install the process-wide application once.
    pub fn install_global(app: Arc<App>) {
        if runtime::GLOBAL.set(app.clone()).is_ok() && !cfg!(test) {
            #[cfg(any(windows, target_os = "linux"))]
            app.shared
                .handle
                .spawn_blocking(platform::associations::clean_up);
        }
    }

    pub fn try_global() -> Option<Arc<App>> {
        runtime::GLOBAL.get().cloned()
    }

    /// Get the installed application. Panics if called before installation.
    pub fn global() -> Arc<App> {
        Self::try_global().expect("install_global must precede global")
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

    /// Subscribe to one-shot events.
    pub fn events(&self) -> broadcast::Receiver<AppEvent> {
        self.shared.events.subscribe()
    }

    /// Shut down according to the platform termination policy.
    pub async fn quit(&self, reason: QuitReason) -> QuitOutcome {
        self.tunnel.quit(reason).await
    }
}

mod tunnel;
pub use tunnel::{TunnelService, change_mode, saved_mode};

mod home;
pub use home::{DelayOptions, DelayResult, HomeService, PlaceNamesZh, PolicyPanel};
pub use net::place::Place;

/// Shared profiles operations.
pub struct ProfilesService {
    _shared: Arc<Shared>,
}
/// Shared accounts operations.
pub struct AccountsService {
    _shared: Arc<Shared>,
}
mod settings;
pub use settings::SettingsService;

mod activity;
pub use activity::ActivityService;

mod backup_service;
pub use backup_service::BackupService;
mod about;
pub use about::AboutService;

/// Shared i18n operations: the native catalogue (`crates/i18n`) in the language the settings choose,
/// "system" resolved from the host's UI languages (or `OPENWEIR_LANG`).
pub struct I18nService {
    shared: Arc<Shared>,
}

/// The catalogue's language for a stored preference.
fn resolve_language(preference: &str, ui_languages: &[String]) -> i18n::Lang {
    let preference = match preference {
        "zh" => i18n::LanguagePref::Zh,
        "en" => i18n::LanguagePref::En,
        _ => i18n::LanguagePref::System,
    };
    i18n::resolve(
        preference,
        std::env::var("OPENWEIR_LANG").ok().as_deref(),
        ui_languages,
    )
}

fn language_of(lang: i18n::Lang) -> Language {
    match lang {
        i18n::Lang::Zh => Language::Zh,
        i18n::Lang::En => Language::En,
    }
}

impl I18nService {
    fn lang(&self) -> i18n::Lang {
        resolve_language(
            &self.shared._settings.current().language,
            &self.shared.config.ui_languages,
        )
    }

    /// Watch the resolved language.
    pub fn language(&self) -> watch::Receiver<Language> {
        let mut settings = self.shared._settings.subscribe();
        let ui_languages = self.shared.config.ui_languages.clone();
        let resolve =
            move |preference: &str| language_of(resolve_language(preference, &ui_languages));
        let (sender, receiver) = watch::channel(resolve(&settings.borrow_and_update().language));
        self.shared.handle.spawn(async move {
            loop {
                tokio::select! {
                    _ = sender.closed() => return,
                    change = settings.changed() => {
                        if change.is_err() {
                            return;
                        }
                        let next = resolve(&settings.borrow_and_update().language);
                        sender.send_if_modified(|current| std::mem::replace(current, next) != next);
                    }
                }
            }
        });
        receiver
    }

    /// Format a native message synchronously.
    pub fn t(
        &self,
        key: String,
        args: Option<std::collections::BTreeMap<String, String>>,
    ) -> String {
        i18n::t(self.lang(), &key, &args.unwrap_or_default())
    }

    /// Translate an error by stable code; a refused configuration keeps the kernel's detail (which
    /// node, which option), as the catalogue allows for that code.
    pub fn error_text(&self, err: AppError) -> String {
        let detail = if err.message == err.code {
            ""
        } else {
            err.message.as_str()
        };
        i18n::failure_text(self.lang(), &err.code, detail)
    }
}
impl I18nService {
    /// Format a byte count.
    pub fn size(&self, bytes: u64) -> String {
        i18n::format::size(bytes)
    }

    /// Format bytes per second.
    pub fn rate(&self, bps: u64) -> String {
        i18n::format::rate(bps)
    }

    /// Format elapsed seconds.
    pub fn uptime(&self, seconds: u64) -> String {
        i18n::format::uptime(seconds)
    }

    /// Format delay and classify quality.
    pub fn latency(&self, ms: Option<u32>) -> Latency {
        let (text, level) = i18n::format::latency_in(self.lang(), ms);
        Latency {
            text,
            level: match level {
                i18n::LatencyLevel::Unknown => LatencyLevel::Unknown,
                i18n::LatencyLevel::Good => LatencyLevel::Good,
                i18n::LatencyLevel::Fair => LatencyLevel::Fair,
                i18n::LatencyLevel::Poor => LatencyLevel::Poor,
            },
        }
    }

    /// Format Unix seconds as a calendar date (UTC: the business layer knows no local time zone).
    pub fn date(&self, ts: f64) -> String {
        i18n::format::date(self.lang(), ts, i18n::Tz::UTC)
    }

    /// Format relative time against the business layer's clock.
    pub fn ago(&self, ts: f64) -> String {
        i18n::format::ago(self.lang(), ts, self.shared.clock.now())
    }
}

mod desktop;
pub use desktop::DesktopService;
