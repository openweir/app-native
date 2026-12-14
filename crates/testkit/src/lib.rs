//! Development-only deterministic kernel, clock and provider doubles.
pub use client::testing::{FakeKernel, Recorder};
mod clouds;
pub use clouds::{FakeGoogle, FakeICloud};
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

#[cfg(any(target_os = "macos", target_os = "linux"))]
mod dev_service;
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub use dev_service::DevService;
