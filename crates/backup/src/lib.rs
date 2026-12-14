//! Portable snapshots and scheduled storage. Old backups are not imported (D9).
use store::Database;
pub use store::Target;
/// Snapshot, persistence or transfer failure without file contents.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BackupError {
    InvalidFormat,
    UnsupportedVersion,
    TooLarge,
    InvalidData,
    Unavailable,
    NotSignedIn,
    NotFound,
    Conflict,
    Storage(String),
    Transfer(String),
    Cancelled,
    Full,
    Unreachable,
    NotAuthorized,
    SignInTimedOut,
    BrowserFailed,
    Credentials,
}
impl BackupError {
    /// Stable, untranslated error identifier for feedback and diagnostics.
    pub fn code(&self) -> &str {
        match self {
            Self::InvalidFormat | Self::InvalidData => "not_a_backup",
            Self::UnsupportedVersion => "newer_backup",
            Self::TooLarge => "too_large",
            Self::Unavailable => "cloud_unavailable",
            Self::NotSignedIn => "not_signed_in",
            Self::NotFound => "backup_missing",
            Self::Conflict => "conflict",
            Self::Storage(_) => "storage_failed",
            Self::Transfer(_) => "cloud_failed",
            Self::Cancelled => "cancelled",
            Self::Full => "cloud_full",
            Self::Unreachable => "cloud_unreachable",
            Self::NotAuthorized => "not_authorized",
            Self::SignInTimedOut => "sign_in_timed_out",
            Self::BrowserFailed => "browser_failed",
            Self::Credentials => "credentials_unavailable",
        }
    }
}

/// Replace local records or merge non-conflicting data.
#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum RestoreMode {
    Replace,
    Merge,
}

/// Profile and plan counts.
#[derive(Clone)]
pub struct Counts {
    pub profiles: u64,
    pub plans: u64,
}

/// Preview metadata safe to display before restore.
#[derive(Clone)]
pub struct SnapshotInfo {
    pub created_at: f64,
    pub device: String,
    pub app_version: String,
    pub counts: Counts,
}

/// One remote snapshot and its byte size.
#[derive(Clone)]
pub struct BackupEntry {
    pub id: String,
    pub info: SnapshotInfo,
    pub size: u64,
}

/// Per-target result of a scheduled attempt.
#[derive(Clone)]
pub struct Outcome {
    pub target: Target,
    pub uploaded: bool,
    pub error: Option<BackupError>,
}

impl From<store::StoreError> for BackupError {
    fn from(error: store::StoreError) -> Self {
        Self::Storage(error.code().into())
    }
}
mod snapshot;
pub use snapshot::{Snapshot, export, restore};

pub mod auto;
pub mod google;
pub mod provider;
pub use auto::AutoBackup;
pub use google::{GoogleDriveProvider, LoopbackRedirect, OAuthRedirect};
pub use provider::{DirectoryProvider, ICloudProvider, MemoryProvider};
/// Storage interface for portable backup files.
#[async_trait::async_trait]
pub trait BackupProvider: Send + Sync {
    /// Stable provider identifier.
    fn kind(&self) -> &str;
    /// Enable this destination and return its account.
    async fn sign_in(&self) -> Result<String, BackupError>;
    /// Disconnect without deleting saved files.
    async fn sign_out(&self) -> Result<(), BackupError>;
    /// Current connected account, if available.
    async fn account(&self) -> Option<String>;
    /// Save one snapshot.
    async fn upload(&self, s: &Snapshot) -> Result<BackupEntry, BackupError>;
    /// Enumerate available snapshots.
    async fn list(&self) -> Result<Vec<BackupEntry>, BackupError>;
    /// Download and validate by entry id.
    async fn download(&self, id: &str) -> Result<Snapshot, BackupError>;
    /// Delete only the named entry.
    async fn delete(&self, id: &str) -> Result<(), BackupError>;
}

/// Apple cloud storage supplied by the platform.
#[async_trait::async_trait]
pub trait ICloudLibrary: Send + Sync {
    /// Return the current cloud account if available.
    async fn status(&self) -> Result<Option<String>, BackupError>;
    /// Write encoded bytes and return the entry id.
    async fn save(&self, data: Vec<u8>) -> Result<String, BackupError>;
    /// Enumerate cloud files and preview metadata.
    async fn list(&self) -> Result<Vec<BackupEntry>, BackupError>;
    /// Fetch one file by opaque id.
    async fn download(&self, id: &str) -> Result<Vec<u8>, BackupError>;
    /// Remove only the named cloud file.
    async fn delete(&self, id: &str) -> Result<(), BackupError>;
}
