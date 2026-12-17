include!(concat!(env!("OUT_DIR"), "/product.rs"));
pub const FRAME_MAGIC: [u8; 4] = *b"WEIR";
pub const PROTOCOL_VERSION: u16 = 1;
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClientPlatform {
    Windows,
    MacOs,
    Linux,
    Android,
    Ios,
}
pub fn version() -> &'static str {
    VERSION
}

/// The URLs of a file in a GitHub repository at a ref, in the order to try them.
pub fn github_files(repo: &str, git_ref: &str, path: &str) -> Vec<String> {
    GITHUB_FILES
        .iter()
        .map(|(url, _, _)| {
            url.replace("{repo}", repo)
                .replace("{ref}", git_ref)
                .replace("{path}", path.trim_start_matches('/'))
        })
        .collect()
}

/// The hosts of a GitHub repository's files at a ref: each root URL, operator and hops.
pub fn github_hosts(repo: &str, git_ref: &str) -> Vec<(String, &'static str, u8)> {
    GITHUB_FILES
        .iter()
        .map(|(url, operator, hops)| {
            let root = url.replace("{repo}", repo).replace("{ref}", git_ref);
            (
                root.trim_end_matches("/{path}").to_owned(),
                *operator,
                *hops,
            )
        })
        .collect()
}

/// The update manifest of each release host, in the order to try them: GitHub's names GitHub's
/// archives, a proxy's names the archives through that proxy.
pub fn update_feeds() -> Vec<String> {
    GITHUB_RELEASES
        .iter()
        .map(|(url, operator, hops)| {
            release_url(url, REPOSITORY, "latest", &update_manifest(operator, *hops))
        })
        .collect()
}

/// The file name of a release host's update manifest.
pub fn update_manifest(operator: &str, hops: u8) -> String {
    if hops == 0 {
        "latest.json".into()
    } else {
        format!("latest-{operator}.json")
    }
}

/// The URLs of a release asset, in the order to try them; tag "latest" names the latest release.
pub fn github_releases(repo: &str, tag: &str, file: &str) -> Vec<String> {
    GITHUB_RELEASES
        .iter()
        .map(|(url, _, _)| release_url(url, repo, tag, file))
        .collect()
}

fn release_url(template: &str, repo: &str, tag: &str, file: &str) -> String {
    let release = if tag == "latest" {
        "latest/download".to_owned()
    } else {
        format!("download/{tag}")
    };
    template
        .replace("{repo}", repo)
        .replace("{release}", &release)
        .replace("{file}", file)
}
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
pub fn config_user_agent(platform: ClientPlatform) -> String {
    format!("{} clash.meta", api_user_agent(platform))
}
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

#[cfg(test)]
mod tests;
