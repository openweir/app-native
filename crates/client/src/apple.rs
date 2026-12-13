use super::*;
/// Dynamically loaded macOS manager.
pub struct ManagerLibrary {
    _private: (),
}
impl ManagerLibrary {
    /// Load the manager from the application bundle.
    pub fn load(path: &std::path::Path) -> Result<Self, TransportError> {
        todo!()
    }

    /// Read the available cloud account.
    pub async fn icloud_status(&self) -> Result<Option<String>, TransportError> {
        todo!()
    }

    /// Save an encoded snapshot.
    pub async fn icloud_save(&self, data: Vec<u8>) -> Result<String, TransportError> {
        todo!()
    }

    /// List cloud file identifiers.
    pub async fn icloud_list(&self) -> Result<Vec<String>, TransportError> {
        todo!()
    }

    /// Retrieve one cloud file.
    pub async fn icloud_download(&self, id: &str) -> Result<Vec<u8>, TransportError> {
        todo!()
    }

    /// Delete one cloud file.
    pub async fn icloud_delete(&self, id: &str) -> Result<(), TransportError> {
        todo!()
    }
}

#[async_trait::async_trait]
impl MessageTransport for ManagerLibrary {
    async fn send(&self, request: Vec<u8>, timeout: Duration) -> Result<Vec<u8>, TransportError> {
        todo!()
    }
}
#[async_trait::async_trait]
impl TunnelController for ManagerLibrary {
    async fn activate(&self, t: Duration) -> Result<(), TransportError> {
        todo!()
    }
    async fn start(&self, t: Duration, o: &PlatformTunnelOptions) -> Result<(), TransportError> {
        todo!()
    }
    async fn stop(&self, t: Duration) -> Result<(), TransportError> {
        todo!()
    }
    async fn status(&self) -> Result<TunnelStatus, TransportError> {
        todo!()
    }
    async fn deactivate(&self, t: Duration) -> Result<(), TransportError> {
        todo!()
    }
}
