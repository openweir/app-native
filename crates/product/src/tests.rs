use super::*;

#[test]
fn github_hosts_follow_the_shared_table() {
    assert_eq!(
        github_files("HatScripts/circle-flags", "v2.9.0", "/flags/jp.svg")[0],
        "https://cdn.jsdelivr.net/gh/HatScripts/circle-flags@v2.9.0/flags/jp.svg"
    );
    let hosts = github_hosts("openweir/subconv", "rules");
    assert_eq!(
        hosts.last().unwrap(),
        &(
            "https://raw.githubusercontent.com/openweir/subconv/rules".to_owned(),
            "github",
            0
        )
    );
    assert_eq!(
        github_releases(REPOSITORY, "v1.3.0", "a.zip"),
        [
            "https://github.com/openweir/app-native/releases/download/v1.3.0/a.zip",
            "https://gh-proxy.com/https://github.com/openweir/app-native/releases/download/v1.3.0/a.zip"
        ]
    );
}

#[test]
fn each_release_host_has_its_own_update_manifest() {
    assert_eq!(
        update_feeds(),
        [
            UPDATE_FEED_URL.to_owned(),
            "https://gh-proxy.com/https://github.com/openweir/app-native/releases/latest/download/latest-gh-proxy.json".to_owned()
        ]
    );
}
