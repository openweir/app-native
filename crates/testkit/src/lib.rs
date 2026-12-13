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

/// Local scripted HTTP provider; drops its listener on teardown.
pub struct FakeProvider {
    _private: (),
}
impl FakeProvider {
    /// Start a loopback server on an ephemeral port.
    pub async fn start() -> std::io::Result<Self> {
        todo!()
    }

    /// Return the origin to probe.
    pub fn address(&self) -> String {
        todo!()
    }

    /// Choose the billing access mode.
    pub fn set_access(&self, mode: &str) {
        todo!()
    }

    /// Script an HTTP error or redirect.
    pub fn respond_next(&self, status: u16, redirect: Option<String>) {
        todo!()
    }

    /// Require captcha in the named scenes.
    pub fn set_captcha(&self, scenes: Vec<String>) {
        todo!()
    }

    /// Return the ordered, sanitized request log.
    pub fn requests(&self) -> Vec<String> {
        todo!()
    }
}
