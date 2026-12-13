use super::*;
/// Native tunnel lifecycle.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum TunnelStatus {
    NotConfigured,
    Invalid,
    Disconnected,
    Connecting,
    Connected,
    Reasserting,
    Disconnecting,
}

/// Controller or message failure.
#[derive(Debug, Clone)]
pub enum TransportError {
    NotConfigured,
    NotConnected,
    Timeout,
    Cancelled,
    Failed(KernelError),
}
impl TransportError {
    /// Stable, untranslated error identifier for feedback and diagnostics.
    pub fn code(&self) -> &str {
        todo!()
    }
}

/// Message-oriented control channel.
#[async_trait::async_trait]
pub trait MessageTransport: Send + Sync {
    /// Exchange a bare control message within the timeout.
    async fn send(&self, request: Vec<u8>, timeout: Duration) -> Result<Vec<u8>, TransportError>;
}

/// Native tunnel lifecycle control.
#[async_trait::async_trait]
pub trait TunnelController: Send + Sync {
    /// Activate the native service.
    async fn activate(&self, t: Duration) -> Result<(), TransportError>;
    /// Start with platform capture options.
    async fn start(&self, t: Duration, o: &PlatformTunnelOptions) -> Result<(), TransportError>;
    /// Stop the native service.
    async fn stop(&self, t: Duration) -> Result<(), TransportError>;
    /// Read native lifecycle state.
    async fn status(&self) -> Result<TunnelStatus, TransportError>;
    /// Remove the native configuration.
    async fn deactivate(&self, t: Duration) -> Result<(), TransportError>;
}

/// Serialized lifecycle and message requests.
pub struct ExtensionBackend {
    _private: (),
}
impl ExtensionBackend {
    /// Pair a native controller with its message channel.
    pub fn new(
        transport: Arc<dyn MessageTransport>,
        controller: Arc<dyn TunnelController>,
    ) -> Self {
        todo!()
    }
}
#[async_trait::async_trait]
impl KernelBackend for ExtensionBackend {
    fn capabilities(&self) -> Capabilities {
        todo!()
    }
    fn core_available(&self) -> bool {
        todo!()
    }
    async fn get_info(&self) -> Result<HostInfo, KernelError> {
        todo!()
    }
    async fn get_status(&self) -> Result<HostStatus, KernelError> {
        todo!()
    }
    async fn prepare_start(&self, options: &RunOptions) -> Result<(), KernelError> {
        todo!()
    }
    async fn validate(
        &self,
        config: &TunnelConfig,
    ) -> Result<Option<CompositionReport>, KernelError> {
        todo!()
    }
    async fn start(&self, config: &TunnelConfig) -> Result<Option<CompositionReport>, KernelError> {
        todo!()
    }
    async fn reload(
        &self,
        config: &TunnelConfig,
    ) -> Result<Option<CompositionReport>, KernelError> {
        todo!()
    }
    async fn stop(&self) -> Result<(), KernelError> {
        todo!()
    }
    async fn set_mode(&self, mode: Mode) -> Result<(), KernelError> {
        todo!()
    }
    async fn set_system_proxy(&self, on: bool) -> Result<(), KernelError> {
        todo!()
    }
    async fn inspect_source(
        &self,
        yaml: &str,
        info_filter: &str,
    ) -> Result<SourceInspection, KernelError> {
        todo!()
    }
    async fn list_groups(&self) -> Result<Vec<ProxyGroup>, KernelError> {
        todo!()
    }
    async fn select_proxy(&self, group: &str, proxy: &str) -> Result<(), KernelError> {
        todo!()
    }
    async fn health_check(&self, group: &str, test: DelayTest) -> Result<(), KernelError> {
        todo!()
    }
    async fn poll_traffic(&self) -> Result<Vec<TrafficSample>, KernelError> {
        todo!()
    }
    async fn poll_connections(&self) -> Result<Vec<Connection>, KernelError> {
        todo!()
    }
    async fn close_connection(&self, id: &str) -> Result<(), KernelError> {
        todo!()
    }
    async fn close_all_connections(&self) -> Result<(), KernelError> {
        todo!()
    }
    async fn poll_logs(&self, level: LogLevel) -> Result<Vec<LogEntry>, KernelError> {
        todo!()
    }
    async fn claim(&self) -> Result<(), KernelError> {
        todo!()
    }
    async fn take_over(&self, helper: &dyn ElevatedHelper) -> Result<(), KernelError> {
        todo!()
    }
    async fn deactivate_extension(&self, timeout: Duration) -> Result<(), KernelError> {
        todo!()
    }
    fn routing(&self) -> Option<&dyn RoutingBackend> {
        todo!()
    }
    fn exits(&self) -> Option<&dyn ExitsBackend> {
        todo!()
    }
    fn mesh(&self) -> Option<&dyn MeshBackend> {
        todo!()
    }
    async fn close(&self) {
        todo!()
    }
}
