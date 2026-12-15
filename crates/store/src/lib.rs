//! Synchronous persistence and credential boundaries.
#[cfg(test)]
use std::sync::Arc;
use std::{collections::BTreeSet, path::PathBuf};

/// Injectable wall clock for expiry and timestamps.
pub trait Clock: Send + Sync {
    /// Seconds since Unix epoch.
    fn now(&self) -> f64;
}

mod backup_targets;
mod db;
mod profiles;
mod providers;
mod routing;
mod settings;
mod state;
#[cfg(test)]
mod tests;
pub use db::Database;
pub use settings::{Settings, SettingsPatch, SettingsStore};

/// Validated stable profile key, never a filesystem path.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct ProfileId(String);
impl Profile {
    /// Local node collection, distinct from pasted links and filesystem imports.
    pub fn is_manual(&self) -> bool {
        self.id.as_str() == "manual" && matches!(self.kind, ProfileKind::File { path: None })
    }
    /// Stable identifiers independent of display names.
    pub fn provider_identity(&self) -> Option<(&str, i64)> {
        match &self.kind {
            ProfileKind::Provider {
                provider_id,
                remote_id,
            } => Some((provider_id, *remote_id)),
            _ => None,
        }
    }
}
impl ProfileId {
    /// Validate a persisted profile identifier.
    pub fn new(value: String) -> Result<Self, StoreError> {
        if value.trim().is_empty()
            || matches!(value.as_str(), "." | ".." | "global")
            || value.contains(['/', '\\', ':'])
            || value.chars().any(char::is_control)
        {
            return Err(StoreError::UnknownProfile);
        }
        Ok(Self(value))
    }

    /// Borrow the exact storage key.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Source of a profile. Subscription URLs are sensitive and must not be logged.
#[derive(Clone)]
#[cfg_attr(test, derive(PartialEq))]
pub enum ProfileKind {
    Subscription { url: String },
    File { path: Option<PathBuf> },
    Provider { provider_id: String, remote_id: i64 },
}

/// Persisted metadata, excluding configuration text.
#[derive(Clone)]
#[cfg_attr(test, derive(PartialEq))]
pub struct Profile {
    pub id: ProfileId,
    pub name: String,
    pub kind: ProfileKind,
    pub auto_update_hours: i32,
    pub updated_at: f64,
    pub usage: Option<Usage>,
    pub proxy_count: Option<u32>,
    pub has_override: bool,
    pub in_pool: bool,
    pub has_rules: Option<bool>,
    pub unread: bool,
    pub website: String,
    pub support: String,
}

/// Traffic byte counters and Unix expiry seconds.
#[derive(Clone)]
#[cfg_attr(test, derive(PartialEq))]
pub struct Usage {
    pub upload: u64,
    pub download: u64,
    pub total: u64,
    pub expire: u64,
}

/// Ordered library and active selection from one read.
#[derive(Clone)]
#[cfg_attr(test, derive(PartialEq))]
pub struct ProfileList {
    pub profiles: Vec<Profile>,
    pub active: Option<ProfileId>,
    /// In-memory update failures; not part of the persisted library.
    pub update_failed: BTreeSet<ProfileId>,
    pub has_global_override: bool,
}

/// Validator bound to the original resource.
#[derive(Clone)]
pub struct EntityTag {
    pub value: String,
    pub resource: String,
}

/// Provider identity and order, never a token.
#[derive(Clone)]
pub struct ProviderRecord {
    pub id: String,
    pub origin: String,
    pub name: String,
    pub account: String,
    pub user_id: String,
    pub position: u64,
    pub created_at: f64,
    pub updated_at: f64,
}

/// Saved routing selection.
#[derive(Clone)]
#[cfg_attr(test, derive(PartialEq))]
pub struct RoutingState {
    pub mode: Option<String>,
    pub profile_id: Option<ProfileId>,
    pub plan_id: Option<String>,
    pub info_pattern: Option<String>,
}

/// Stored plan, including read-only imported entries.
#[derive(Clone)]
#[cfg_attr(test, derive(PartialEq))]
pub struct Plan {
    pub id: String,
    pub name: String,
    pub fallback: String,
    pub groups: Vec<PlanGroup>,
    pub rules: Vec<PlanRule>,
    pub egress: serde_json::Value,
    pub source_id: Option<String>,
    pub rule_providers: serde_json::Map<String, serde_json::Value>,
}

/// Plan group and matching conditions.
#[derive(Clone)]
#[cfg_attr(test, derive(PartialEq))]
pub struct PlanGroup {
    pub id: String,
    pub kind: String,
    pub group_type: String,
    pub name: String,
    pub conditions: serde_json::Value,
    pub options: serde_json::Value,
    pub hidden: bool,
}

/// Ordered rule with a stable target.
#[derive(Clone)]
#[cfg_attr(test, derive(PartialEq))]
pub struct PlanRule {
    pub id: String,
    pub kind: String,
    pub content: serde_json::Value,
    pub target: String,
    pub enabled: bool,
}

/// Backup destination and last attempt.
#[derive(Clone)]
pub struct Target {
    pub id: String,
    pub provider: String,
    pub account: String,
    pub last_backup_at: Option<f64>,
    pub last_error: Option<String>,
}

/// Outer None preserves a field; inner None clears it.
#[derive(Default, Clone)]
pub struct RoutingPatch {
    pub mode: Option<Option<String>>,
    pub profile_id: Option<Option<ProfileId>>,
    pub plan_id: Option<Option<String>>,
    pub info_pattern: Option<Option<String>>,
}

/// Borrowed database access for profiles.
pub struct Profiles<'d>(pub &'d Database);

/// Borrowed database access for routing.
pub struct Routing<'d>(pub &'d Database);

/// Borrowed database access for providers.
pub struct Providers<'d>(pub &'d Database);
/// Borrowed database access for backup targets.
pub struct BackupTargets<'d>(pub &'d Database);
/// Borrowed database access for state.
pub struct State<'d>(pub &'d Database);

/// Credential handling isolated from SQLite.
pub mod secrets;
/// Database and content failures; never include configuration text.
#[derive(Debug)]
pub enum StoreError {
    Unusable(String),
    ConfigMissing,
    UnknownProfile,
    ProviderAccountConflict,
    UnknownProvider,
    Unwritable(String),
    Sqlite(rusqlite::Error),
}
impl From<rusqlite::Error> for StoreError {
    fn from(error: rusqlite::Error) -> Self {
        Self::Sqlite(error)
    }
}

impl StoreError {
    /// Stable, untranslated error identifier for feedback and diagnostics.
    pub fn code(&self) -> &str {
        match self {
            Self::ConfigMissing => "config_missing",
            Self::UnknownProfile => "unknown_profile",
            Self::ProviderAccountConflict => "provider_account_conflict",
            Self::UnknownProvider => "provider_unknown",
            Self::Unwritable(_) => "settings_unwritable",
            Self::Unusable(_) | Self::Sqlite(_) => "storage_failed",
        }
    }
}
