//! Profile library, account orchestration and tunnel changes.
#![allow(
    unused_variables,
    reason = "Contract parameters are consumed by the implementing tasks"
)]
use accounts::{
    AccountSummary, Origin, Probe, ProviderApi, ProviderError, ProviderRemoval, Session,
    SignInOutcome, SignedIn, TwoFactorChallenge,
};
use client::{CompositionReport, KernelBackend, RunOptions, SourceInspection};
use std::{collections::BTreeMap, path::Path, sync::Arc, time::Duration};
use store::{
    Clock, Database, Profile, ProfileId, ProfileList, RoutingState, Settings, SettingsStore,
    StoreError, Usage, secrets::CredentialStore,
};
use subscription::Fetcher;
use tokio::sync::watch;
use url::Url;
mod library;

macro_rules! profile_codes {
    ($($variant:ident => $code:literal),+ $(,)?) => {
        /// Feedback identifiers, preserving unfamiliar kernel codes.
        #[derive(Debug, Clone, PartialEq, Eq)]
        pub enum ProfileCode {
            $($variant,)+
            Other(String),
        }

        impl ProfileCode {
            fn from_code(code: &str) -> Self {
                match code {
                    $($code => Self::$variant,)+
                    other => Self::Other(other.into()),
                }
            }
        }

        impl ProfileError {
            /// Stable, untranslated error identifier for feedback and diagnostics.
            pub fn code(&self) -> &str {
                match &self.code {
                    $(ProfileCode::$variant => $code,)+
                    ProfileCode::Other(code) => code,
                }
            }
        }
    };
}

profile_codes! {
    NotImplemented => "not_implemented",
    UnsupportedMethod => "unsupported_method",
    ServiceUnavailable => "service_unavailable",
    ConnectionClosed => "connection_closed",
    Timeout => "timeout",
    CoreUnresponsive => "core_unresponsive",
    ResponseTooLarge => "response_too_large",
    Cancelled => "cancelled",
    ExtensionBusy => "extension_busy",
    ExtensionDeactivationPending => "extension_deactivation_pending",
    OwnedByOtherUser => "owned_by_other_user",
    TakeOverFailed => "take_over_failed",
    NotAuthorized => "not_authorized",
    InvalidConfig => "invalid_config",
    NotRunning => "not_running",
    AlreadyRunning => "already_running",
    ExtensionNeedsApproval => "extension_needs_approval",
    ExtensionNeedsReboot => "extension_needs_reboot",
    ApplyFailed => "apply_failed",
    InboundFailed => "inbound_failed",
    SystemProxyFailed => "system_proxy_failed",
    StartedWithoutSystemProxy => "started_without_system_proxy",
    SystemProxyUnavailable => "system_proxy_unavailable",
    ProviderUpdateFailed => "provider_update_failed",
    MeshLoginFailed => "mesh_login_failed",
    ClaimFailed => "claim_failed",
    InvalidUrl => "invalid_url",
    InvalidName => "invalid_name",
    InvalidUpdateInterval => "invalid_update_interval",
    InvalidNodeLinks => "invalid_node_links",
    NoProfileSource => "no_profile_source",
    DownloadFailed => "download_failed",
    HttpError => "http_error",
    TooLarge => "too_large",
    NotText => "not_text",
    EmptyConfig => "empty_config",
    FileUnreadable => "file_unreadable",
    ConfigMissing => "config_missing",
    UnknownProfile => "unknown_profile",
    NoProfile => "no_profile",
    ProfileInUse => "profile_in_use",
    OverrideUnreadable => "override_unreadable",
    TunUnsupported => "tun_unsupported",
    SystemProxyUnsupported => "system_proxy_unsupported",
    TunAndSystemProxyUnsupported => "tun_and_system_proxy_unsupported",
    SettingsUnwritable => "settings_unwritable",
    LoginItemFailed => "login_item_failed",
    StorageFailed => "storage_failed",
    CredentialsUnavailable => "credentials_unavailable",
    AccountProfile => "account_profile",
    ProviderInvalidAddress => "provider_invalid_address",
    ProviderNotOpenweir => "provider_not_openweir",
    ProviderUnreachable => "provider_unreachable",
    ProviderRateLimited => "provider_rate_limited",
    ProviderBadResponse => "provider_bad_response",
    ProviderSignInFailed => "provider_sign_in_failed",
    ProviderEmailUnverified => "provider_email_unverified",
    ProviderCodeInvalid => "provider_code_invalid",
    ProviderTwoFactorInvalid => "provider_two_factor_invalid",
    ProviderTwoFactorExpired => "provider_two_factor_expired",
    ProviderCaptchaRequired => "provider_captcha_required",
    ProviderSignInUnsupported => "provider_sign_in_unsupported",
    ProviderAccountDisabled => "provider_account_disabled",
    ProviderAccountConflict => "provider_account_conflict",
    ProviderSignInRequired => "provider_sign_in_required",
    ProviderSubscriptionExpired => "provider_subscription_expired",
    ProviderSubscriptionUnusable => "provider_subscription_unusable",
    ProviderSubscriptionDisabled => "provider_subscription_disabled",
    ProviderSubscriptionMissing => "provider_subscription_missing",
    ProviderLinkUnavailable => "provider_link_unavailable",
    ProviderAppDisabled => "provider_app_disabled",
    ProviderUnknown => "provider_unknown",
}

/// Sanitized failure of a library operation.
#[derive(Debug, Clone)]
pub struct ProfileError {
    pub code: ProfileCode,
    pub message: String,
}
/// Subscription request with optional update preferences.
#[derive(Clone)]
pub struct UrlImport {
    pub url: String,
    pub name: Option<String>,
    pub auto_update: Option<bool>,
    pub hours: Option<i32>,
}

/// Patch of editable profile fields.
#[derive(Default, Clone)]
pub struct ProfileEdit {
    pub name: Option<String>,
    pub url: Option<String>,
    pub auto_update: Option<bool>,
    pub hours: Option<i32>,
}

/// Whether a refresh changed or applied content.
#[derive(Clone)]
pub struct Updated {
    pub profiles: ProfileList,
    pub changed: bool,
    pub applied: bool,
}

/// Impact of removing a profile.
#[derive(Clone)]
pub struct Removal {
    pub profile: Profile,
    pub active: bool,
    pub successor: Option<Profile>,
    pub pool_nodes: Option<u64>,
}

/// Injected persistence, transport, kernel, clock and locale.
pub struct LibraryDeps {
    pub db: Arc<Database>,
    pub backend: Arc<dyn KernelBackend>,
    pub fetcher: Arc<dyn Fetcher>,
    pub provider_api: Arc<dyn ProviderApi>,
    pub credentials: Arc<dyn CredentialStore>,
    pub settings: SettingsStore,
    pub clock: Arc<dyn Clock>,
    pub plan_locale: Arc<dyn Fn() -> &'static str + Send + Sync>,
}
/// Coordinated services sharing a mutation lock; network waits happen outside it.
pub struct Library {
    pub profiles: Profiles,
    pub accounts: Accounts,
    pub tunnel: Tunnel,
}
/// Consistent library snapshot published after each change.
#[derive(Clone)]
pub struct LibraryState {
    pub list: ProfileList,
    pub routing: RoutingState,
    pub inspections: BTreeMap<ProfileId, SourceInspection>,
    pub report: Option<CompositionReport>,
    pub accounts: Vec<AccountSummary>,
}
/// Library operations for profiles.
pub struct Profiles {
    core: Arc<library::Core>,
}

/// Library operations for accounts.
pub struct Accounts {
    core: Arc<library::Core>,
}

/// Library operations for tunnel.
pub struct Tunnel {
    core: Arc<library::Core>,
    proxy_unavailable: watch::Sender<bool>,
}

pub use library::{desktop_ipv6, run_options};

/// Subscription downloads and decoding.
pub mod subscription;

/// Default plan and restored plan projection.
pub mod plans;

/// Built-in service matching.
pub mod services;

/// Region matching and map coordinates.
pub mod regions;

/// Deep-link validation.
pub mod links;
