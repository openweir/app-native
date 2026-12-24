use super::*;
#[async_trait::async_trait]
pub trait KernelBackend: Send + Sync + 'static {
    fn capabilities(&self) -> Capabilities;
    fn core_available(&self) -> bool;
    async fn get_info(&self) -> Result<HostInfo, KernelError>;
    async fn get_status(&self) -> Result<HostStatus, KernelError>;
    async fn prepare_start(&self, options: &RunOptions) -> Result<(), KernelError>;
    async fn validate(
        &self,
        config: &TunnelConfig,
    ) -> Result<Option<CompositionReport>, KernelError>;
    async fn start(&self, config: &TunnelConfig) -> Result<Option<CompositionReport>, KernelError>;
    async fn reload(&self, config: &TunnelConfig)
    -> Result<Option<CompositionReport>, KernelError>;
    async fn stop(&self) -> Result<(), KernelError>;
    async fn set_mode(&self, mode: Mode) -> Result<(), KernelError>;
    async fn set_system_proxy(&self, on: bool) -> Result<(), KernelError>;
    async fn inspect_source(
        &self,
        yaml: &str,
        info_filter: &str,
    ) -> Result<SourceInspection, KernelError>;
    async fn list_groups(&self) -> Result<Vec<ProxyGroup>, KernelError>;
    async fn select_proxy(&self, group: &str, proxy: &str) -> Result<(), KernelError>;
    /// One HTTP request through a node, for what only the node's way out can tell; dropping the
    /// call stops the request.
    async fn fetch_via(&self, _proxy: &str, _request: &Fetch) -> Result<Fetched, KernelError> {
        Err(KernelError {
            code: ErrorCode::UnsupportedMethod,
            message: "fetch_via is not supported by this backend".into(),
            retryable: false,
            args: Default::default(),
        })
    }
    async fn test_delay(
        &self,
        name: &str,
        test: DelayTest,
        url: &str,
        timeout_ms: u32,
    ) -> Result<u32, KernelError>;
    async fn health_check(&self, group: &str, test: DelayTest) -> Result<(), KernelError>;
    /// How many entries each rule set the running kernel has loaded holds.
    async fn rule_set_sizes(&self) -> Result<Vec<RuleSetSize>, KernelError> {
        Ok(Vec::new())
    }
    async fn poll_traffic(&self) -> Result<Vec<TrafficSample>, KernelError>;
    async fn poll_connections(&self) -> Result<Vec<Connection>, KernelError>;
    async fn close_connection(&self, id: &str) -> Result<(), KernelError>;
    async fn close_all_connections(&self) -> Result<(), KernelError>;
    async fn flush_dns_cache(&self) -> Result<(), KernelError> {
        Err(KernelError {
            code: ErrorCode::UnsupportedMethod,
            message: "flush_dns_cache is not supported by this backend".into(),
            retryable: false,
            args: Default::default(),
        })
    }
    async fn flush_fake_ip(&self) -> Result<(), KernelError> {
        Err(KernelError {
            code: ErrorCode::UnsupportedMethod,
            message: "flush_fake_ip is not supported by this backend".into(),
            retryable: false,
            args: Default::default(),
        })
    }
    /// Notes whether the configuration the kernel kept shares the proxy as the settings say. Only
    /// iOS starts a tunnel from it without the app.
    async fn set_sharing_current(&self, _current: bool) -> Result<(), KernelError> {
        Ok(())
    }
    /// `None` when the backend keeps no such note.
    async fn sharing_current(&self) -> Result<Option<bool>, KernelError> {
        Ok(None)
    }
    async fn poll_logs(&self, level: LogLevel) -> Result<Vec<LogEntry>, KernelError>;
    /// The core's crash reports, the newest first; none while the core cannot answer.
    async fn crash_reports(&self) -> Result<Vec<CrashReport>, KernelError> {
        Ok(Vec::new())
    }
    async fn clear_crash_reports(&self) -> Result<(), KernelError> {
        Ok(())
    }
    async fn claim(&self) -> Result<(), KernelError> {
        Err(KernelError {
            code: ErrorCode::UnsupportedMethod,
            message: "claim is not supported by this backend".into(),
            retryable: false,
            args: Default::default(),
        })
    }
    async fn take_over(&self, _helper: &dyn ElevatedHelper) -> Result<(), KernelError> {
        Err(KernelError {
            code: ErrorCode::UnsupportedMethod,
            message: "take_over is not supported by this backend".into(),
            retryable: false,
            args: Default::default(),
        })
    }
    async fn extension_active(&self, _activate: bool) -> Result<bool, KernelError> {
        Err(KernelError {
            code: ErrorCode::UnsupportedMethod,
            message: "No system extension".into(),
            retryable: false,
            args: Default::default(),
        })
    }
    async fn deactivate_extension(&self, _timeout: Duration) -> Result<(), KernelError> {
        Err(KernelError {
            code: ErrorCode::UnsupportedMethod,
            message: "deactivate_extension is not supported by this backend".into(),
            retryable: false,
            args: Default::default(),
        })
    }
    fn routing(&self) -> Option<&dyn RoutingBackend> {
        None
    }
    fn exits(&self) -> Option<&dyn ExitsBackend> {
        None
    }
    fn mesh(&self) -> Option<&dyn MeshBackend> {
        None
    }
    async fn close(&self);
}

#[async_trait::async_trait]
pub trait ElevatedHelper: Send + Sync {
    async fn run(&self) -> Result<(), KernelError>;
}

#[async_trait::async_trait]
pub trait RoutingBackend: Send + Sync {
    async fn list_rules(&self) -> Result<Vec<Rule>, KernelError>;
    async fn match_rule(
        &self,
        config: &TunnelConfig,
        host: &str,
        port: u16,
        network: &str,
    ) -> Result<RuleMatch, KernelError>;
}

#[async_trait::async_trait]
pub trait ExitsBackend: Send + Sync {
    async fn register_warp(
        &self,
        via: &str,
        protocol: WarpProtocol,
        account: Option<&WarpAccount>,
    ) -> Result<WarpAccount, KernelError>;
    async fn list_vpn_gate(&self, via: &str) -> Result<Vec<VpnGateServer>, KernelError>;
}

#[async_trait::async_trait]
pub trait MeshBackend: Send + Sync {
    async fn get_mesh_status(&self) -> Result<Vec<MeshStatus>, KernelError>;
    async fn login_mesh(&self, name: &str) -> Result<String, KernelError>;
}
