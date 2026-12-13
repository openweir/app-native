//! Development-only deterministic kernel, clock and provider doubles.
#![allow(
    unused_variables,
    reason = "Contract parameters are consumed by the implementing tasks"
)]
pub use client::testing::{FakeKernel, Recorder};
/// Local OAuth and Drive endpoint double, isolated from real accounts.
pub struct FakeGoogle {
    _private: (),
}
impl FakeGoogle {
    /// Start a loopback server for one sample identity.
    pub async fn start(account: String) -> std::io::Result<Self> {
        todo!()
    }
    /// Return the local server origin for endpoint injection.
    pub fn address(&self) -> String {
        todo!()
    }
    /// Force access token renewal on the next request.
    pub fn expire_access(&self) {
        todo!()
    }
    /// Invalidate all grants including refresh tokens.
    pub fn revoke_all(&self) {
        todo!()
    }
}
/// Controllable wall clock in Unix seconds.
pub struct FakeClock {
    seconds: std::sync::Mutex<f64>,
}
impl FakeClock {
    /// Set initial epoch seconds.
    pub fn new(now: f64) -> Self {
        Self {
            seconds: std::sync::Mutex::new(now),
        }
    }

    /// Move time forward without sleeping.
    pub fn advance(&self, seconds: f64) {
        *self.seconds.lock().unwrap_or_else(|err| err.into_inner()) += seconds;
    }
}
impl store::Clock for FakeClock {
    fn now(&self) -> f64 {
        *self.seconds.lock().unwrap_or_else(|err| err.into_inner())
    }
}

mod provider;
pub use provider::FakeProvider;
