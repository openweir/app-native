use super::{Origin, Url};

pub fn security(origin: &Origin) -> Url {
    origin.page("/settings/security")
}
