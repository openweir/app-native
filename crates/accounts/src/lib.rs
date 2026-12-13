//! Stateless provider access and reconciliation.
#![allow(
    unused_variables,
    reason = "Contract parameters are consumed by the implementing tasks"
)]
use std::collections::BTreeMap;
use store::{Profile, ProfileId, ProfileList, ProviderRecord, secrets::Secret};
use url::Url;
mod types;
pub use types::*;
#[cfg(test)]
mod tests;
/// Stateless authenticated and public provider operations.
#[async_trait::async_trait]
pub trait ProviderApi: Send + Sync {
    /// Read public site metadata.
    async fn site(&self, o: &Origin) -> Result<Site, ProviderError>;
    /// Discover supported credential and captcha methods.
    async fn sign_in_options(&self, o: &Origin) -> Result<SignInOptions, ProviderError>;
    /// Authenticate by email or username.
    async fn sign_in_password(
        &self,
        o: &Origin,
        identifier: &str,
        password: &str,
    ) -> Result<SignInOutcome, ProviderError>;
    /// Send a one-time email code.
    async fn send_email_code(&self, o: &Origin, email: &str) -> Result<(), ProviderError>;
    /// Exchange an email code for the next step.
    async fn sign_in_email_code(
        &self,
        o: &Origin,
        email: &str,
        code: &str,
    ) -> Result<SignInOutcome, ProviderError>;
    /// Verify TOTP against the original challenge cookies.
    async fn verify_totp(
        &self,
        c: &TwoFactorChallenge,
        code: &str,
    ) -> Result<Session, ProviderError>;
    /// Read the authenticated identity.
    async fn account(&self, o: &Origin, token: &Secret) -> Result<Account, ProviderError>;
    /// Invalidate the remote session.
    async fn sign_out(&self, o: &Origin, token: &Secret) -> Result<(), ProviderError>;
    /// List billing records for this account.
    async fn subscriptions(
        &self,
        o: &Origin,
        token: &Secret,
    ) -> Result<Vec<RemoteSubscription>, ProviderError>;
    /// Refresh one billing record.
    async fn subscription(
        &self,
        o: &Origin,
        token: &Secret,
        id: i64,
    ) -> Result<RemoteSubscription, ProviderError>;
    /// Fetch a configuration by authenticated id.
    async fn config(
        &self,
        o: &Origin,
        token: &Secret,
        id: i64,
    ) -> Result<net::Response, ProviderError>;
    /// Fetch a secret link without forwarding account credentials.
    async fn link(&self, url: &Secret) -> Result<net::Response, ProviderError>;
}

mod api;
pub use api::HttpProviderApi;
/// Public directory and artwork.
pub mod directory;
/// Pure reconciliation and selection policy.
pub mod sync;
/// Allowed account destinations.
pub mod web;
