use super::*;
use std::{sync::Mutex, time::Duration};

#[derive(Default)]
struct Android(Mutex<Vec<&'static str>>);

#[async_trait::async_trait]
impl ForeignTunnelController for Android {
    async fn activate(&self, timeout_ms: u32) -> Result<(), FfiError> {
        assert!(timeout_ms > 0);
        self.0.lock().unwrap().push("activate");
        Ok(())
    }
    async fn start(&self, timeout_ms: u32, options: PlatformTunnelOptions) -> Result<(), FfiError> {
        assert!(timeout_ms > 0);
        assert!(options.include_all_networks);
        assert!(
            matches!(options.per_app, Some(PerAppProxy::Exclude { packages }) if packages == ["org.example.app"])
        );
        self.0.lock().unwrap().push("start");
        Ok(())
    }
    async fn stop(&self, timeout_ms: u32) -> Result<(), FfiError> {
        assert!(timeout_ms > 0);
        self.0.lock().unwrap().push("stop");
        Ok(())
    }
    async fn status(&self) -> Result<TunnelStatus, FfiError> {
        Ok(TunnelStatus::Disconnected)
    }
    async fn deactivate(&self, timeout_ms: u32) -> Result<(), FfiError> {
        assert!(timeout_ms > 0 && timeout_ms <= 1000);
        self.0.lock().unwrap().push("deactivate");
        Ok(())
    }
}

#[async_trait::async_trait]
impl ForeignMessageTransport for Android {
    async fn send(&self, req: Vec<u8>, timeout_ms: u32) -> Result<Vec<u8>, FfiError> {
        assert!(!req.is_empty() && timeout_ms > 0);
        Err(FfiError::NotConnected)
    }
}

impl Android {
    fn bridge(self: &Arc<Self>) -> PlatformBridge {
        PlatformBridge {
            tunnel: Some(self.clone()),
            transport: Some(self.clone()),
        }
    }
}

#[tokio::test]
async fn disconnected_android_is_stopped_and_empty() {
    let android = Arc::new(Android::default());
    let mut bridge = android.bridge();
    let backend = bridge.backend().unwrap().unwrap();
    bridge.transport = None;
    assert!(matches!(bridge.backend(), Err(FfiError::NotConfigured)));
    assert_eq!(
        backend.get_info().await.unwrap().state,
        client::RunState::Stopped
    );
    assert_eq!(
        backend.get_status().await.unwrap().state,
        client::RunState::Stopped
    );
    assert!(backend.list_groups().await.unwrap().is_empty());
    assert!(backend.poll_traffic().await.unwrap().is_empty());
    assert!(backend.poll_connections().await.unwrap().is_empty());
    backend
        .prepare_start(&client::RunOptions {
            selections: Default::default(),
            tun_enabled: true,
            system_proxy_enabled: false,
            mixed_port: 7890,
            allow_lan: false,
            tun_stack: client::TunStack::Profile,
            mode: client::Mode::Rule,
            platform: client::PlatformTunnelOptions {
                include_all_networks: true,
                per_app: Some(client::PerAppProxy::Exclude(vec!["org.example.app".into()])),
            },
        })
        .await
        .unwrap();
    backend.stop().await.unwrap();
    backend
        .deactivate_extension(Duration::from_secs(1))
        .await
        .unwrap();
    assert_eq!(
        *android.0.lock().unwrap(),
        ["activate", "start", "stop", "deactivate"]
    );
}

#[test]
fn a_native_refusal_keeps_its_text_and_values() {
    let args = HashMap::from([("limit".to_owned(), "512".to_owned())]);
    let refusal = FfiError::Failed {
        code: "automatic_group_too_large".into(),
        detail: "An automatic group has 513 nodes.".into(),
        retryable: false,
        retry_after_s: None,
        args: args.clone(),
    };
    let client::TransportError::Failed(error) = refusal.into() else {
        panic!("a refusal stays a failure");
    };
    assert_eq!(error.code(), "automatic_group_too_large");
    assert_eq!(error.message, "An automatic group has 513 nodes.");
    assert_eq!(error.args, args.into_iter().collect());
}
