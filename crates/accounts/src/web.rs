use super::{Origin, Url};

/// Account security page on the validated origin.
pub fn security(origin: &Origin) -> Url {
    origin.page("/settings/security")
}

/// Device management page on the validated origin.
pub fn devices(origin: &Origin) -> Url {
    origin.page("/settings/devices")
}
