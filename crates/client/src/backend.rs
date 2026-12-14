use super::*;
/// Executor-neutral boundary for all kernel operations.
#[async_trait::async_trait]
pub trait KernelBackend: Send + Sync + 'static {
    /// Describe supported operations.
    fn capabilities(&self) -> Capabilities;
    /// Whether core-dependent operations are available now.
    fn core_available(&self) -> bool;
    /// Read versions and ownership without claiming.
    async fn get_info(&self) -> Result<HostInfo, KernelError>;
    /// Read current tunnel status.
    async fn get_status(&self) -> Result<HostStatus, KernelError>;
    /// Make the core available for validation.
    async fn prepare_start(&self, options: &RunOptions) -> Result<(), KernelError>;
    /// Validate without applying.
    async fn validate(
        &self,
        config: &TunnelConfig,
    ) -> Result<Option<CompositionReport>, KernelError>;
    /// Start and return composition details when applicable.
    async fn start(&self, config: &TunnelConfig) -> Result<Option<CompositionReport>, KernelError>;
    /// Replace a running configuration in place.
    async fn reload(&self, config: &TunnelConfig)
    -> Result<Option<CompositionReport>, KernelError>;
    /// Disconnect the tunnel.
    async fn stop(&self) -> Result<(), KernelError>;
    /// Change routing mode.
    async fn set_mode(&self, mode: Mode) -> Result<(), KernelError>;
    /// Change the system proxy.
    async fn set_system_proxy(&self, on: bool) -> Result<(), KernelError>;
    /// Inspect a source without applying it.
    async fn inspect_source(
        &self,
        yaml: &str,
        info_filter: &str,
    ) -> Result<SourceInspection, KernelError>;
    /// List groups in host order.
    async fn list_groups(&self) -> Result<Vec<ProxyGroup>, KernelError>;
    /// Choose a group member.
    async fn select_proxy(&self, group: &str, proxy: &str) -> Result<(), KernelError>;
    /// Schedule latency checks for a group.
    async fn health_check(&self, group: &str, test: DelayTest) -> Result<(), KernelError>;
    /// Drain traffic samples.
    async fn poll_traffic(&self) -> Result<Vec<TrafficSample>, KernelError>;
    /// Read the latest connection snapshot.
    async fn poll_connections(&self) -> Result<Vec<Connection>, KernelError>;
    /// Close one flow by id.
    async fn close_connection(&self, id: &str) -> Result<(), KernelError>;
    /// Close every live flow.
    async fn close_all_connections(&self) -> Result<(), KernelError>;
    /// Drain entries at or above the threshold.
    async fn poll_logs(&self, level: LogLevel) -> Result<Vec<LogEntry>, KernelError>;
    /// Claim the service when required.
    async fn claim(&self) -> Result<(), KernelError> {
        Err(KernelError {
            code: ErrorCode::UnsupportedMethod,
            message: "claim is not supported by this backend".into(),
            retryable: false,
        })
    }
    /// Ask an elevated helper to transfer ownership.
    async fn take_over(&self, _helper: &dyn ElevatedHelper) -> Result<(), KernelError> {
        Err(KernelError {
            code: ErrorCode::UnsupportedMethod,
            message: "take_over is not supported by this backend".into(),
            retryable: false,
        })
    }
    /// Query or activate the system extension without starting a tunnel.
    async fn extension_active(&self, _activate: bool) -> Result<bool, KernelError> {
        Err(KernelError {
            code: ErrorCode::UnsupportedMethod,
            message: "No system extension".into(),
            retryable: false,
        })
    }
    /// Deactivate the extension within the supplied timeout.
    async fn deactivate_extension(&self, _timeout: Duration) -> Result<(), KernelError> {
        Err(KernelError {
            code: ErrorCode::UnsupportedMethod,
            message: "deactivate_extension is not supported by this backend".into(),
            retryable: false,
        })
    }
    /// Optional routing operations.
    fn routing(&self) -> Option<&dyn RoutingBackend> {
        None
    }
    /// Optional exit operations.
    fn exits(&self) -> Option<&dyn ExitsBackend> {
        None
    }
    /// Optional mesh operations.
    fn mesh(&self) -> Option<&dyn MeshBackend> {
        None
    }
    /// Release subscriptions and transport resources.
    async fn close(&self);
}

/// Platform privilege prompt.
#[async_trait::async_trait]
pub trait ElevatedHelper: Send + Sync {
    /// Request a one-shot transfer with user authorization.
    async fn run(&self) -> Result<(), KernelError>;
}

/// Routing operations for capable backends.
#[async_trait::async_trait]
pub trait RoutingBackend: Send + Sync {
    /// List rules.
    async fn list_rules(&self) -> Result<Vec<Rule>, KernelError>;
    /// List geo categories.
    async fn list_geo_categories(&self) -> Result<GeoCategories, KernelError>;
    /// Preview group.
    async fn preview_group(
        &self,
        composition: &Composition,
        group_id: &str,
    ) -> Result<GroupPreview, KernelError>;
    /// Match rule.
    async fn match_rule(
        &self,
        config: &TunnelConfig,
        host: &str,
        port: u16,
        network: &str,
    ) -> Result<RuleMatch, KernelError>;
    /// Convert to plan.
    async fn convert_to_plan(
        &self,
        yaml: &str,
        source_id: &str,
        locale: &str,
        info_filter: &str,
    ) -> Result<PlanConversion, KernelError>;
    /// Export plan.
    async fn export_plan(
        &self,
        config: &TunnelConfig,
        format: ExportFormat,
    ) -> Result<String, KernelError>;
}

/// Exits operations for capable backends.
#[async_trait::async_trait]
pub trait ExitsBackend: Send + Sync {
    /// Register warp.
    async fn register_warp(
        &self,
        via: &str,
        protocol: WarpProtocol,
        account: Option<&WarpAccount>,
    ) -> Result<WarpAccount, KernelError>;
    /// List vpn gate.
    async fn list_vpn_gate(&self, via: &str) -> Result<Vec<VpnGateServer>, KernelError>;
}

/// Mesh operations for capable backends.
#[async_trait::async_trait]
pub trait MeshBackend: Send + Sync {
    /// Get mesh status.
    async fn get_mesh_status(&self) -> Result<Vec<MeshStatus>, KernelError>;
    /// Login mesh.
    async fn login_mesh(&self, name: &str) -> Result<String, KernelError>;
}
