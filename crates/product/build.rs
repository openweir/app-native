use std::{
    env,
    fmt::Write,
    fs,
    path::{Path, PathBuf},
    process::Command,
};

fn git(args: &[&str]) -> Option<String> {
    let output = Command::new("git")
        .args(args)
        .current_dir(env::var_os("CARGO_MANIFEST_DIR")?)
        .output()
        .ok()?;
    let text = String::from_utf8(output.stdout).ok()?;
    (output.status.success() && !text.trim().is_empty()).then(|| text.trim().to_owned())
}

/// The version the app reports: `OPENWEIR_VERSION` when the embedding app sets its own,
/// else the newest `vX.Y.Z` tag behind HEAD, else the manifest's.
fn version() -> String {
    println!("cargo:rerun-if-env-changed=OPENWEIR_VERSION");
    if let Ok(version) = env::var("OPENWEIR_VERSION")
        && !version.trim().is_empty()
    {
        return version.trim().trim_start_matches('v').to_owned();
    }
    if let (Some(dir), Some(common)) = (
        git(&["rev-parse", "--absolute-git-dir"]),
        git(&["rev-parse", "--path-format=absolute", "--git-common-dir"]),
    ) {
        for path in [
            Path::new(&dir).join("HEAD"),
            Path::new(&common).join("packed-refs"),
            Path::new(&common).join("refs/tags"),
        ] {
            if path.exists() {
                println!("cargo:rerun-if-changed={}", path.display());
            }
        }
    }
    git(&[
        "describe",
        "--tags",
        "--abbrev=0",
        "--match",
        "v[0-9]*.[0-9]*.[0-9]*",
    ])
    .map_or_else(
        || env::var("CARGO_PKG_VERSION").unwrap(),
        |tag| tag.trim_start_matches('v').to_owned(),
    )
}

#[path = "src/notes.rs"]
mod notes;

/// The release's notes as `(section, items)`: the Markdown file `OPENWEIR_RELEASE_NOTES` names,
/// which the release workflow writes from the GitHub release. Items outside a section are
/// commit types the changelog hides.
fn release_notes() -> Vec<(String, Vec<String>)> {
    println!("cargo:rerun-if-env-changed=OPENWEIR_RELEASE_NOTES");
    let Some(path) = env::var_os("OPENWEIR_RELEASE_NOTES").filter(|path| !path.is_empty()) else {
        return Vec::new();
    };
    println!("cargo:rerun-if-changed={}", Path::new(&path).display());
    let text = fs::read_to_string(&path)
        .unwrap_or_else(|error| panic!("OPENWEIR_RELEASE_NOTES {path:?}: {error}"));
    notes::parse(&text)
}

fn main() {
    println!("cargo:rerun-if-changed=src/notes.rs");
    println!("cargo:rerun-if-env-changed=OPENWEIR_APP_STORE_ID");
    let id = env::var_os("OPENWEIR_APP_STORE_ID").filter(|id| !id.is_empty());
    let id = id.as_ref().map(|id| {
        let id = id
            .to_str()
            .expect("OPENWEIR_APP_STORE_ID must contain only ASCII digits");
        assert!(
            id.bytes().all(|b| b.is_ascii_digit()),
            "OPENWEIR_APP_STORE_ID must contain only ASCII digits"
        );
        id
    });
    let source = "../../product.json";
    println!("cargo:rerun-if-changed={source}");
    let data: serde_json::Value = serde_json::from_slice(&fs::read(source).unwrap()).unwrap();
    let get = |key: &str| {
        data.pointer(key)
            .and_then(|value| value.as_str())
            .unwrap_or_else(|| panic!("missing string {key}"))
    };
    let mut output = format!(
        "/// The version the app reports, from the release tag.\npub const VERSION: &str = {:?};\n",
        version()
    );
    writeln!(output, "pub const APP_STORE_ID: Option<&str> = {id:?};").unwrap();
    output.push_str("/// The release notes this build ships, by changelog section.\npub const RELEASE_NOTES: &[(&str, &[&str])] = &[\n");
    for (title, items) in release_notes() {
        writeln!(output, "({title:?}, &{items:?}),").unwrap();
    }
    output.push_str("];\n");
    for (name, key) in [
        ("DISPLAY_NAME", "/displayName"),
        ("PRODUCT_ID", "/productId"),
        ("BUNDLE_ID", "/bundleId"),
        ("MACOS_BUNDLE_ID", "/macos/bundleId"),
        ("MACOS_DISPLAY_NAME", "/macos/displayName"),
        ("REPOSITORY", "/repository"),
        ("GOOGLE_DESKTOP_CLIENT_ID", "/googleDesktopClientId"),
        ("UPDATE_FEED_URL", "/updateFeedUrl"),
        ("SERVICE_NAME", "/windows/serviceName"),
        ("UI_EXECUTABLE", "/windows/uiExecutable"),
        ("SERVICE_EXECUTABLE", "/windows/serviceExecutable"),
        ("LINUX_INSTALL_DIR", "/linux/installDir"),
        ("LINUX_UI_EXECUTABLE", "/linux/uiExecutable"),
        ("LINUX_SERVICE_EXECUTABLE", "/linux/serviceExecutable"),
        ("LINUX_UNIT", "/linux/unit"),
        ("LINUX_SOCKET", "/linux/socket"),
        ("LINUX_STATE_DIR", "/linux/stateDir"),
        ("LINUX_DESKTOP_ID", "/linux/desktopId"),
        ("LINUX_TUN_DEVICE", "/linux/tunDevice"),
        ("WINDOWS_SIGNER", "/signing/windowsSigner"),
        ("WINDOWS_SIGNER_EKU", "/signing/windowsSignerEku"),
        ("LINUX_UPDATE_KEY", "/signing/linuxUpdateKey"),
        ("APPLE_TEAM_ID", "/signing/appleTeamId"),
    ] {
        writeln!(
            output,
            "/// Product identifier from `{key}`.\npub const {name}: &str = {:?};",
            get(key)
        )
        .unwrap();
    }
    for (name, key) in [
        ("LINUX_ROUTE_TABLE", "routeTable"),
        ("LINUX_RULE_INDEX", "ruleIndex"),
    ] {
        let value = data["linux"][key]
            .as_u64()
            .filter(|value| *value > 0)
            .unwrap();
        writeln!(
            output,
            "/// Linux policy routing `{key}`.\npub const {name}: u32 = {value};"
        )
        .unwrap();
    }
    let mirrors = "../../resources/mirrors.json";
    println!("cargo:rerun-if-changed={mirrors}");
    let mirrors: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(mirrors).unwrap()).unwrap();
    for (name, key) in [("GITHUB_FILES", "files"), ("GITHUB_RELEASES", "releases")] {
        writeln!(
            output,
            "/// GitHub {key} hosts as URL templates, operators and hops, in the order to try them.\npub const {name}: &[(&str, &str, u8)] = &["
        )
        .unwrap();
        for host in mirrors[key].as_array().unwrap() {
            let url = host["url"].as_str().unwrap();
            assert!(url.starts_with("https://"));
            let operator = host["operator"].as_str().unwrap();
            let hops = host["hops"].as_u64().unwrap();
            writeln!(output, "({url:?}, {operator:?}, {hops}),").unwrap();
        }
        output.push_str("];\n");
    }
    let schemes: [String; 4] = serde_json::from_value(data["urlSchemes"].clone()).unwrap();
    writeln!(
        output,
        "/// Registered deep-link schemes.\npub const URL_SCHEMES: [&str;4] = {schemes:?};"
    )
    .unwrap();
    for (name, value) in [
        (
            "PIPE_NAME",
            format!(
                r"\\.\pipe\ProtectedPrefix\Administrators\{}",
                get("/productId")
            ),
        ),
        (
            "LINUX_UI_PATH",
            format!(
                "{}/{}",
                get("/linux/installDir"),
                get("/linux/uiExecutable")
            ),
        ),
        (
            "LINUX_SERVICE_PATH",
            format!(
                "{}/{}",
                get("/linux/installDir"),
                get("/linux/serviceExecutable")
            ),
        ),
    ] {
        writeln!(
            output,
            "/// Absolute product path for `{name}`.\npub const {name}: &str = {value:?};"
        )
        .unwrap();
    }
    fs::write(
        PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("product.rs"),
        output,
    )
    .unwrap();
}
