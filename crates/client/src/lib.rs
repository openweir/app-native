//! Transport-neutral kernel contract and optional control adapters.
#![allow(
    unused_variables,
    reason = "Contract parameters are consumed by the implementing tasks"
)]
use std::{sync::Arc, time::Duration};
/// Kernel domain values.
pub mod model;

/// Stable failures.
pub mod error;

/// Backend and capability contracts.
pub mod backend;

pub use backend::*;
pub use error::*;
pub use model::*;
/// Environment overrides for selecting a service.
pub type Env = std::collections::HashMap<String, String>;
/// Choose the default host or report an unavailable service.
pub fn connect_default(
    env: &Env,
    platform: product::ClientPlatform,
) -> Result<Arc<dyn KernelBackend>, KernelError> {
    todo!()
}
#[cfg(feature = "control")]
/// Transport backend contracts.
pub mod transport;

#[cfg(feature = "control")]
pub use transport::*;
#[cfg(feature = "control")]
/// Framed backend contracts.
pub mod framed;

#[cfg(feature = "control")]
pub use framed::*;
#[cfg(feature = "control")]
/// Control backend contracts.
pub mod control;

#[cfg(feature = "control")]
pub use control::*;
#[cfg(feature = "control")]
/// Extension backend contracts.
pub mod extension;

#[cfg(feature = "control")]
pub use extension::*;
#[cfg(all(feature = "apple-manager", target_os = "macos"))]
/// Apple backend contracts.
pub mod apple;

#[cfg(all(feature = "apple-manager", target_os = "macos"))]
pub use apple::*;
#[cfg(feature = "testing")]
/// Testing backend contracts.
pub mod testing;

#[cfg(feature = "testing")]
pub use testing::*;
