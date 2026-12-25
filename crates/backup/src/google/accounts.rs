use crate::BackupError;
use store::secrets::Secret;

/// The Google accounts a device holds, and the access tokens it issues for them.
#[async_trait::async_trait]
pub trait GoogleAccounts: Send + Sync {
    /// Asks which account to use.
    async fn choose(&self) -> Result<String, BackupError>;
    /// Only an `interactive` request may ask for consent; without it, a missing consent is
    /// [`BackupError::NotSignedIn`].
    async fn token(
        &self,
        account: &str,
        scope: &str,
        interactive: bool,
    ) -> Result<Secret, BackupError>;
    /// Forgets a token Google refused, so the next request gets a new one.
    async fn invalidate(&self, token: &Secret);
}
