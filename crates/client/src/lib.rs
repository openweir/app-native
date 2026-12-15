#![allow(
    unused_variables,
    reason = "Contract parameters are consumed by the implementing tasks"
)]
use std::{sync::Arc, time::Duration};
pub mod model;

pub mod error;

pub mod backend;

pub use backend::*;
pub use error::*;
pub use model::*;
pub type Env = std::collections::HashMap<String, String>;
pub fn connect_default(
    env: &Env,
    platform: product::ClientPlatform,
) -> Result<Arc<dyn KernelBackend>, KernelError> {
    todo!()
}
#[cfg(feature = "control")]
pub mod transport;

#[cfg(feature = "control")]
pub use transport::*;
#[cfg(feature = "control")]
pub mod framed;

#[cfg(feature = "control")]
pub use framed::*;
#[cfg(feature = "control")]
pub mod control;

#[cfg(feature = "control")]
pub use control::*;
#[cfg(feature = "control")]
pub mod extension;

#[cfg(feature = "control")]
pub use extension::*;
#[cfg(all(feature = "apple-manager", target_os = "macos"))]
pub mod apple;

#[cfg(all(feature = "apple-manager", target_os = "macos"))]
pub use apple::*;
#[cfg(feature = "testing")]
pub mod testing;

#[cfg(feature = "testing")]
pub use testing::*;
