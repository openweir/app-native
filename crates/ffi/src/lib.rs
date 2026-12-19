use std::{collections::HashMap, sync::Arc};
mod adapters;
#[cfg(all(test, feature = "foreign"))]
mod tests;
uniffi::setup_scaffolding!();
#[derive(Debug, thiserror::Error, uniffi::Error)]
pub enum FfiError {
    #[error("{detail}")]
    Failed {
        code: String,
        detail: String,
        retryable: bool,
        retry_after_s: Option<f64>,
        /// The values the code's text names (`count`, `limit`).
        args: HashMap<String, String>,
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
#[derive(Clone, uniffi::Enum)]
pub enum PerAppProxy {
    Include { packages: Vec<String> },
    Exclude { packages: Vec<String> },
}
#[derive(Clone, uniffi::Record)]
pub struct PlatformTunnelOptions {
    pub include_all_networks: bool,
    pub per_app: Option<PerAppProxy>,
}

#[derive(Clone, uniffi::Record)]
pub struct PlatformBridge {
    pub tunnel: Option<Arc<dyn ForeignTunnelController>>,
    pub transport: Option<Arc<dyn ForeignMessageTransport>>,
}

#[uniffi::export(with_foreign)]
#[async_trait::async_trait]
pub trait ForeignTunnelController: Send + Sync {
    async fn activate(&self, timeout_ms: u32) -> Result<(), FfiError>;
    async fn start(&self, timeout_ms: u32, options: PlatformTunnelOptions) -> Result<(), FfiError>;
    async fn stop(&self, timeout_ms: u32) -> Result<(), FfiError>;
    async fn status(&self) -> Result<TunnelStatus, FfiError>;
    async fn deactivate(&self, timeout_ms: u32) -> Result<(), FfiError>;
}

#[uniffi::export(with_foreign)]
#[async_trait::async_trait]
pub trait ForeignMessageTransport: Send + Sync {
    async fn send(&self, req: Vec<u8>, timeout_ms: u32) -> Result<Vec<u8>, FfiError>;
}
