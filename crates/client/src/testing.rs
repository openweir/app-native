use super::*;
/// Scriptable kernel for deterministic service tests.
pub struct FakeKernel {
    _private: (),
}

/// Recorded kernel requests.
pub struct Recorder {
    _private: (),
}
impl FakeKernel {
    /// Create a disconnected, scriptable backend.
    pub fn new() -> Self {
        todo!()
    }

    /// Inspect calls made by services.
    pub fn recorder(&self) -> &Recorder {
        todo!()
    }

    /// Fail the next kernel operation.
    pub fn fail_next(&self, error: KernelError) {
        todo!()
    }
}
impl Recorder {
    /// Return operation names in call order.
    pub fn calls(&self) -> Vec<String> {
        todo!()
    }
}
impl Default for FakeKernel {
    fn default() -> Self {
        todo!()
    }
}
impl FakeKernel {
    /// Use deterministic traffic and connection data.
    pub fn seeded(seed: u64) -> Self {
        todo!()
    }

    /// Simulate an offline tunnel provider.
    pub fn set_core_available(&self, available: bool) {
        todo!()
    }
}
#[async_trait::async_trait]
impl KernelBackend for FakeKernel {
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
