use super::AppError;
use accounts::{ProviderCode, ProviderError};
use profiles::{ProfileCode, ProfileError};
use std::fmt;

impl AppError {
    pub(super) fn new(code: &str, message: impl Into<String>, retryable: bool) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            retryable,
            retry_after_s: None,
            args: i18n::Args::new(),
        }
    }

    /// A file the system refused, with the system's own words for the reason when it gave one.
    pub(super) fn file(code: &str, error: &std::io::Error) -> Self {
        let reason = error.raw_os_error().map(|_| error.to_string());
        Self::new(code, reason.unwrap_or_else(|| code.into()), false)
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for AppError {}

impl From<client::KernelError> for AppError {
    fn from(error: client::KernelError) -> Self {
        Self {
            args: error.args.clone(),
            ..Self::new(error.code(), &error.message, error.retryable)
        }
    }
}

impl From<store::StoreError> for AppError {
    fn from(error: store::StoreError) -> Self {
        Self::new(error.code(), error.code(), false)
    }
}

impl From<ProfileError> for AppError {
    fn from(error: ProfileError) -> Self {
        let retryable = matches!(
            error.code,
            ProfileCode::DownloadFailed
                | ProfileCode::Timeout
                | ProfileCode::ServiceUnavailable
                | ProfileCode::ConnectionClosed
                | ProfileCode::ExtensionBusy
        );
        Self {
            args: error.args.clone(),
            ..Self::new(error.code(), &error.message, retryable)
        }
    }
}

impl From<ProviderError> for AppError {
    fn from(error: ProviderError) -> Self {
        let retryable = matches!(
            error.code,
            ProviderCode::Unreachable | ProviderCode::RateLimited
        );
        Self {
            retry_after_s: error
                .retry_after
                .filter(|delay| delay.is_finite() && *delay >= 0.0),
            ..Self::new(error.code(), &error.message, retryable)
        }
    }
}

impl From<backup::BackupError> for AppError {
    fn from(error: backup::BackupError) -> Self {
        Self::new(
            error.code(),
            error.code(),
            matches!(
                error,
                backup::BackupError::Transfer(_)
                    | backup::BackupError::Unavailable
                    | backup::BackupError::Unreachable
            ),
        )
    }
}

impl From<store::secrets::CredentialError> for AppError {
    fn from(error: store::secrets::CredentialError) -> Self {
        Self::new(
            error.code(),
            error.code(),
            matches!(error, store::secrets::CredentialError::Unavailable),
        )
    }
}
