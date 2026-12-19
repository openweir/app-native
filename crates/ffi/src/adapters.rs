use super::*;
use client::KernelBackend;
#[cfg(feature = "foreign")]
use foreign::{Controller, Transport};

impl PlatformBridge {
    pub fn backend(&self) -> Result<Option<Arc<dyn KernelBackend>>, FfiError> {
        match (&self.transport, &self.tunnel) {
            #[cfg(feature = "foreign")]
            (Some(transport), Some(controller)) => {
                Ok(Some(Arc::new(client::ExtensionBackend::new(
                    Arc::new(Transport(transport.clone())),
                    Arc::new(Controller(controller.clone())),
                ))))
            }
            (None, None) => Ok(None),
            _ => Err(FfiError::NotConfigured),
        }
    }
}

#[cfg(feature = "foreign")]
mod foreign {
    use super::*;
    use client::{KernelError, MessageTransport, TransportError, TunnelController};
    use std::time::Duration;
    pub(super) struct Controller(pub(super) Arc<dyn ForeignTunnelController>);
    pub(super) struct Transport(pub(super) Arc<dyn ForeignMessageTransport>);

    impl From<FfiError> for TransportError {
        fn from(error: FfiError) -> Self {
            match error {
                FfiError::Timeout => Self::Timeout,
                FfiError::Cancelled => Self::Cancelled,
                FfiError::NotConnected => Self::NotConnected,
                FfiError::NotConfigured => Self::NotConfigured,
                FfiError::Failed {
                    code,
                    detail,
                    retryable,
                    args,
                    ..
                } => Self::Failed(KernelError {
                    code: code.into(),
                    message: detail,
                    retryable,
                    args: args.into_iter().collect(),
                }),
            }
        }
    }

    impl From<TunnelStatus> for client::TunnelStatus {
        fn from(status: TunnelStatus) -> Self {
            match status {
                TunnelStatus::NotConfigured => Self::NotConfigured,
                TunnelStatus::Invalid => Self::Invalid,
                TunnelStatus::Disconnected => Self::Disconnected,
                TunnelStatus::Connecting => Self::Connecting,
                TunnelStatus::Connected => Self::Connected,
                TunnelStatus::Reasserting => Self::Reasserting,
                TunnelStatus::Disconnecting => Self::Disconnecting,
            }
        }
    }

    fn millis(limit: Duration) -> u32 {
        limit.as_nanos().div_ceil(1_000_000).min(u32::MAX.into()) as u32
    }

    #[async_trait::async_trait]
    impl MessageTransport for Transport {
        async fn send(&self, request: Vec<u8>, limit: Duration) -> Result<Vec<u8>, TransportError> {
            Ok(self.0.send(request, millis(limit)).await?)
        }
    }

    #[async_trait::async_trait]
    impl TunnelController for Controller {
        async fn activate(&self, limit: Duration) -> Result<(), TransportError> {
            Ok(self.0.activate(millis(limit)).await?)
        }
        async fn start(
            &self,
            limit: Duration,
            options: &client::PlatformTunnelOptions,
        ) -> Result<(), TransportError> {
            let options = PlatformTunnelOptions {
                include_all_networks: options.include_all_networks,
                per_app: options.per_app.clone().map(|policy| match policy {
                    client::PerAppProxy::Include(packages) => PerAppProxy::Include { packages },
                    client::PerAppProxy::Exclude(packages) => PerAppProxy::Exclude { packages },
                }),
            };
            Ok(self.0.start(millis(limit), options).await?)
        }
        async fn stop(&self, limit: Duration) -> Result<(), TransportError> {
            Ok(self.0.stop(millis(limit)).await?)
        }
        async fn status(&self) -> Result<client::TunnelStatus, TransportError> {
            Ok(self.0.status().await?.into())
        }
        async fn deactivate(&self, limit: Duration) -> Result<(), TransportError> {
            Ok(self.0.deactivate(millis(limit)).await?)
        }
    }
}
