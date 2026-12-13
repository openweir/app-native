//! Shared product identity and HTTP client names.
include!(concat!(env!("OUT_DIR"), "/product.rs"));
/// Little-endian control frames start with these bytes.
pub const FRAME_MAGIC: [u8; 4] = *b"WEIR";
/// Required by both the frame and the control handshake.
pub const PROTOCOL_VERSION: u16 = 1;
/// Target of the application, not the build machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClientPlatform {
    Windows,
    MacOs,
    Linux,
    Android,
    Ios,
}
/// Version of the workspace release.
pub fn version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}
/// User agent for provider API requests.
pub fn api_user_agent(platform: ClientPlatform) -> String {
    use ClientPlatform::*;
    let label = match platform {
        Windows => "Windows",
        MacOs => "macOS",
        Linux => "Linux",
        Android => "Android",
        Ios => "iOS",
    };
    format!("{DISPLAY_NAME}/{} ({label})", version())
}
/// Config servers use the suffix to select the compatible template.
pub fn config_user_agent(platform: ClientPlatform) -> String {
    format!("{} clash.meta", api_user_agent(platform))
}
/// Value of X-OpenWeir-Client for the target platform.
pub fn client_header(platform: ClientPlatform) -> &'static str {
    use ClientPlatform::*;
    match platform {
        Windows => "windows",
        MacOs => "macos",
        Linux => "linux",
        Android => "android",
        Ios => "ios",
    }
}
