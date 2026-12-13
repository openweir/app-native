use std::{collections::HashMap, sync::Mutex};

#[cfg(test)]
mod tests;

/// Sensitive value excluded from serialization and diagnostic output.
#[derive(Clone)]
pub struct Secret {
    value: String,
}
impl std::fmt::Debug for Secret {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("[REDACTED]")
    }
}
impl Secret {
    /// Wrap a sensitive value.
    pub fn new(value: String) -> Self {
        Self { value }
    }

    /// Borrow only for credential storage or an authenticated request.
    pub fn expose(&self) -> &str {
        &self.value
    }
}

/// Failure accessing the platform credential vault.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CredentialError {
    Unavailable,
    Denied,
    Failed(String),
}
impl CredentialError {
    /// Stable, untranslated error identifier for feedback and diagnostics.
    pub fn code(&self) -> &str {
        match self {
            Self::Unavailable => "credentials_unavailable",
            Self::Denied => "credentials_denied",
            Self::Failed(_) => "credentials_failed",
        }
    }
}

/// Platform vault interface; absence is not an error.
pub trait CredentialStore: Send + Sync {
    /// Read a secret, distinguishing absence from unavailable storage.
    fn read(&self, key: &str) -> Result<Option<Secret>, CredentialError>;
    /// Store or replace a credential under a stable key.
    fn write(&self, key: &str, s: &str) -> Result<(), CredentialError>;
    /// Forget a credential, including one already absent.
    fn delete(&self, key: &str) -> Result<(), CredentialError>;
}

#[derive(serde::Serialize, serde::Deserialize)]
struct Session {
    token: String,
    user_id: String,
}

fn session(text: &str) -> Option<Secret> {
    let value: Session = serde_json::from_str(text).ok()?;
    if value.token.is_empty() || value.user_id.is_empty() {
        return None;
    }
    serde_json::to_string(&value).ok().map(Secret::new)
}

/// Compact JSON sessions with nonempty `token` and `user_id`, keyed by provider ID.
pub struct ProviderTokens<'a>(pub &'a dyn CredentialStore);
impl ProviderTokens<'_> {
    /// Read a secret, distinguishing absence from unavailable storage.
    pub fn read(&self, key: &str) -> Result<Option<Secret>, CredentialError> {
        Ok(self
            .0
            .read(&format!("provider:{key}"))?
            .and_then(|secret| session(secret.expose())))
    }

    /// Store or replace a credential under a stable key.
    pub fn write(&self, key: &str, s: &str) -> Result<(), CredentialError> {
        let grant =
            session(s).ok_or_else(|| CredentialError::Failed("invalid provider session".into()))?;
        self.0.write(&format!("provider:{key}"), grant.expose())
    }

    /// Forget a credential, including one already absent.
    pub fn delete(&self, key: &str) -> Result<(), CredentialError> {
        self.0.delete(&format!("provider:{key}"))
    }
}

/// Drive credential under the fixed `google-drive` key.
pub struct GoogleToken<'a>(pub &'a dyn CredentialStore);
impl GoogleToken<'_> {
    /// Load the refresh credential without exposing it to UI code.
    pub fn read(&self) -> Result<Option<Secret>, CredentialError> {
        self.0.read("google-drive")
    }
    /// Replace the persisted grant after successful authorization.
    pub fn write(&self, grant: &Secret) -> Result<(), CredentialError> {
        self.0.write("google-drive", grant.expose())
    }
    /// Forget the grant on sign-out or revocation.
    pub fn delete(&self) -> Result<(), CredentialError> {
        self.0.delete("google-drive")
    }
}

/// Ephemeral credential vault for tests.
#[derive(Default)]
pub struct MemoryCredentials {
    values: Mutex<HashMap<String, Secret>>,
}
impl CredentialStore for MemoryCredentials {
    fn read(&self, key: &str) -> Result<Option<Secret>, CredentialError> {
        Ok(self
            .values
            .lock()
            .map_err(|_| CredentialError::Unavailable)?
            .get(key)
            .cloned())
    }
    fn write(&self, key: &str, s: &str) -> Result<(), CredentialError> {
        self.values
            .lock()
            .map_err(|_| CredentialError::Unavailable)?
            .insert(key.into(), Secret::new(s.into()));
        Ok(())
    }
    fn delete(&self, key: &str) -> Result<(), CredentialError> {
        self.values
            .lock()
            .map_err(|_| CredentialError::Unavailable)?
            .remove(key);
        Ok(())
    }
}
