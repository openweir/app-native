use backup::{BackupEntry, BackupError, BackupProvider, ICloudLibrary, MemoryProvider, Snapshot};
use std::sync::Mutex;

pub struct FakeICloud {
    pub storage: MemoryProvider,
    pub failure: Mutex<Option<BackupError>>,
    pub list_failure: Mutex<Option<BackupError>>,
    pub gate: tokio::sync::Mutex<()>,
}
impl Default for FakeICloud {
    fn default() -> Self {
        Self {
            storage: MemoryProvider::new("cloud-account".into()),
            failure: Mutex::default(),
            list_failure: Mutex::default(),
            gate: tokio::sync::Mutex::new(()),
        }
    }
}
#[async_trait::async_trait]
impl ICloudLibrary for FakeICloud {
    async fn status(&self) -> Result<Option<String>, BackupError> {
        Ok(self.storage.account().await)
    }
    async fn save(&self, data: Vec<u8>) -> Result<String, BackupError> {
        let _guard = self.gate.lock().await;
        if let Some(error) = self.failure.lock().unwrap().clone() {
            return Err(error);
        }
        Ok(self.storage.upload(&Snapshot::decode(&data)?).await?.id)
    }
    async fn list(&self) -> Result<Vec<BackupEntry>, BackupError> {
        if let Some(error) = self.list_failure.lock().unwrap().clone() {
            return Err(error);
        }
        self.storage.list().await
    }
    async fn download(&self, id: &str) -> Result<Vec<u8>, BackupError> {
        Ok(self.storage.download(id).await?.encode())
    }
    async fn delete(&self, id: &str) -> Result<(), BackupError> {
        self.storage.delete(id).await
    }
}
