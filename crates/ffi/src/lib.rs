//! Native platform injection and widget operations for Swift and Kotlin.
#![allow(
    unused_variables,
    reason = "Contract parameters are consumed by the implementing tasks"
)]
use std::sync::Arc;
uniffi::setup_scaffolding!();
/// Sanitized failure with a stable, untranslated code and optional retry delay.
#[derive(Debug, thiserror::Error, uniffi::Error)]
pub enum FfiError {
    #[error("{message}")]
    Failed {
        code: String,
        message: String,
        retryable: bool,
        retry_after_s: Option<f64>,
    },
    #[error("Operation cancelled")]
    Cancelled,
    #[error("Operation timed out")]
    Timeout,
    #[error("Tunnel not configured")]
    NotConfigured,
    #[error("Tunnel disconnected")]
    NotConnected,
}
impl FfiError {
    /// Stable, untranslated error identifier for feedback and diagnostics.
    pub fn code(&self) -> &str {
        todo!()
    }
}

/// Native platform values.
#[derive(Clone, uniffi::Enum)]
pub enum Platform {
    MacOs,
    Windows,
    Linux,
    Android,
    Ios,
}
/// Native mode values.
#[derive(Clone, uniffi::Enum)]
pub enum Mode {
    Rule,
    Global,
    Direct,
}
/// Native takeover values.
#[derive(Clone, uniffi::Enum)]
pub enum Takeover {
    Settings,
    Tun,
    None,
}
/// Native phase values.
#[derive(Clone, uniffi::Enum)]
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
/// Native tunnel status values.
#[derive(Clone, uniffi::Enum)]
pub enum TunnelStatus {
    NotConfigured,
    Invalid,
    Disconnected,
    Connecting,
    Connected,
    Reasserting,
    Disconnecting,
}
/// Native per app proxy values.
#[derive(Clone, uniffi::Enum)]
pub enum PerAppProxy {
    Include { packages: Vec<String> },
    Exclude { packages: Vec<String> },
}
/// Native link action ffi values.
#[derive(Clone, uniffi::Enum)]
pub enum LinkActionFfi {
    Ignored,
    Install { handle: String, name: String },
    Provider { origin: String },
}
/// Native app event ffi values.
#[derive(Clone, uniffi::Enum)]
pub enum AppEventFfi {
    LinkReceived { action: LinkActionFfi },
    ShowWindow,
    SystemProxyUnavailable,
    RestoreCompleted,
}
/// OS capture options passed to the tunnel controller.
#[derive(Clone, uniffi::Record)]
pub struct PlatformTunnelOptions {
    pub include_all_networks: bool,
    pub per_app: Option<PerAppProxy>,
}

/// Byte rates and cumulative byte counts.
#[derive(Clone, uniffi::Record)]
pub struct Traffic {
    pub up: u64,
    pub down: u64,
    pub up_total: u64,
    pub down_total: u64,
}

/// Forty samples per direction, oldest first.
#[derive(Clone, uniffi::Record)]
pub struct History {
    pub up: Vec<u64>,
    pub down: Vec<u64>,
}

/// Widget and notification snapshot with a sanitized error code.
#[derive(Clone, uniffi::Record)]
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
    pub last_error: Option<String>,
}

/// Portable cloud file metadata.
#[derive(Clone, uniffi::Record)]
pub struct CloudEntry {
    pub id: String,
    pub created_at: f64,
    pub device: String,
    pub app_version: String,
    pub profiles: u64,
    pub plans: u64,
    pub size: u64,
}

/// Host-provided adapters and ordered language preferences.
#[derive(Clone, uniffi::Record)]
pub struct PlatformBridge {
    pub tunnel: Option<Arc<dyn ForeignTunnelController>>,
    pub transport: Option<Arc<dyn ForeignMessageTransport>>,
    pub credentials: Option<Arc<dyn ForeignCredentialStore>>,
    pub icloud: Option<Arc<dyn ForeignICloud>>,
    pub oauth: Option<Arc<dyn ForeignOAuthRedirect>>,
    pub ui_languages: Vec<String>,
}

#[uniffi::export(with_foreign)]
/// Host implementation of foreign tunnel controller.
#[async_trait::async_trait]
pub trait ForeignTunnelController: Send + Sync {
    /// Activate the platform service within the time budget.
    async fn activate(&self, timeout_ms: u32) -> Result<(), FfiError>;
    /// Start capture with native platform options.
    async fn start(&self, timeout_ms: u32, options: PlatformTunnelOptions) -> Result<(), FfiError>;
    /// Stop the tunnel.
    async fn stop(&self, timeout_ms: u32) -> Result<(), FfiError>;
    /// Read the system tunnel state.
    async fn status(&self) -> Result<TunnelStatus, FfiError>;
    /// Remove the native configuration.
    async fn deactivate(&self, timeout_ms: u32) -> Result<(), FfiError>;
}

#[uniffi::export(with_foreign)]
/// Host implementation of foreign message transport.
#[async_trait::async_trait]
pub trait ForeignMessageTransport: Send + Sync {
    /// Exchange one bare protobuf message within the given budget.
    async fn send(&self, req: Vec<u8>, timeout_ms: u32) -> Result<Vec<u8>, FfiError>;
}

#[uniffi::export(with_foreign)]
/// Host implementation of foreign credential store.
pub trait ForeignCredentialStore: Send + Sync {
    /// Return None only when the key is absent.
    fn read(&self, key: String) -> Result<Option<String>, FfiError>;
    /// Store or replace a platform credential.
    fn write(&self, key: String, value: String) -> Result<(), FfiError>;
    /// Forget a platform credential.
    fn delete(&self, key: String) -> Result<(), FfiError>;
}

#[uniffi::export(with_foreign)]
/// Host redirect for Android Drive authorization.
#[async_trait::async_trait]
pub trait ForeignOAuthRedirect: Send + Sync {
    /// Validate state and return the authorization code to Rust, never to TSX.
    async fn authorize(&self, url: String, state: String) -> Result<String, FfiError>;
}

#[uniffi::export(with_foreign)]
/// Host implementation of iCloud storage.
#[async_trait::async_trait]
pub trait ForeignICloud: Send + Sync {
    /// Return the connected cloud identity when available.
    async fn status(&self) -> Result<Option<String>, FfiError>;
    /// Store a snapshot and return its identifier.
    async fn save(&self, data: Vec<u8>) -> Result<String, FfiError>;
    /// List cloud snapshot previews.
    async fn list(&self) -> Result<Vec<CloudEntry>, FfiError>;
    /// Read the encoded snapshot.
    async fn download(&self, id: String) -> Result<Vec<u8>, FfiError>;
    /// Forget the named snapshot.
    async fn delete(&self, id: String) -> Result<(), FfiError>;
}

#[uniffi::export(with_foreign)]
/// Host implementation of state observer.
pub trait StateObserver: Send + Sync {
    /// Deliver the latest state to native consumers.
    fn tunnel(&self, state: TunnelState);
    /// Deliver a one-shot application event.
    fn event(&self, event: AppEventFfi);
}

/// Shared application handle used by Swift and Kotlin.
#[derive(uniffi::Object)]
pub struct OpenWeirApp {
    _app: Arc<app::App>,
}
/// Retain to keep the observer subscribed; dropping cancels it.
#[derive(uniffi::Object)]
pub struct Observation {
    _private: (),
}
#[uniffi::export]
/// Open and install the same global application used by NSH.
pub fn open_app(
    data_dir: String,
    platform: Platform,
    bridge: PlatformBridge,
) -> Result<Arc<OpenWeirApp>, FfiError> {
    todo!()
}
#[uniffi::export]
impl OpenWeirApp {
    /// Read the latest tunnel state.
    pub fn tunnel_state(&self) -> TunnelState {
        todo!()
    }

    /// Start the active configuration.
    pub async fn connect(&self) -> Result<(), FfiError> {
        todo!()
    }

    /// Stop the tunnel.
    pub async fn disconnect(&self) -> Result<(), FfiError> {
        todo!()
    }

    /// Toggle the tunnel.
    pub async fn toggle(&self) -> Result<(), FfiError> {
        todo!()
    }

    /// Change the routing mode.
    pub async fn set_mode(&self, m: Mode) -> Result<(), FfiError> {
        todo!()
    }

    /// Subscribe until the returned handle is dropped.
    pub fn observe(&self, o: Arc<dyn StateObserver>) -> Arc<Observation> {
        todo!()
    }

    /// Resolve a link without exposing credentials.
    pub fn handle_link(&self, url: String) -> LinkActionFfi {
        todo!()
    }

    /// Set application visibility for background polling.
    pub fn set_foreground(&self, v: bool) {
        todo!()
    }
}
