use super::*;
use std::{
    fs,
    io::{self, Write},
    path::Path,
    time::{Duration, UNIX_EPOCH},
};

pub struct AboutService(Arc<Shared>);

fn version(text: &str) -> String {
    if text.trim().is_empty() {
        "—".into()
    } else {
        text.into()
    }
}
async fn read_versions(backend: Arc<dyn KernelBackend>) -> Versions {
    let info = tokio::time::timeout(Duration::from_secs(3), backend.get_info())
        .await
        .ok()
        .and_then(Result::ok);
    Versions {
        app: product::version().into(),
        core: version(info.as_ref().map_or("", |value| &value.core_version)),
        service: version(info.as_ref().map_or("", |value| &value.service_version)),
    }
}

fn bundled(directory: &Path) -> Option<Vec<License>> {
    let data: serde_json::Value =
        serde_json::from_slice(&fs::read(directory.join("third_party.json")).ok()?).ok()?;
    let notices = fs::read_to_string(directory.join("THIRD_PARTY_NOTICES.txt")).unwrap_or_default();
    let texts: std::collections::HashMap<_, _> = notices
        .split("---- [")
        .skip(1)
        .filter_map(|entry| {
            let (header, text) = entry.split_once('\n')?;
            Some((header.split_once(']')?.0.parse::<u64>().ok()?, text.trim()))
        })
        .collect();
    data["components"]
        .as_array()?
        .iter()
        .map(|component| {
            let text = if let Some(text) = component["text"].as_str() {
                text.to_owned()
            } else {
                component["notices"]
                    .as_array()?
                    .iter()
                    .map(|id| texts.get(&id.as_u64()?).copied())
                    .collect::<Option<Vec<_>>>()?
                    .join("\n\n")
            };
            Some(License {
                name: component["name"].as_str()?.into(),
                version: component["version"].as_str()?.into(),
                license: component["license"].as_str()?.into(),
                text,
            })
        })
        .collect()
}

fn reports(directory: &Path) -> io::Result<Vec<CrashReport>> {
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let mut reports = Vec::new();
    for entry in entries {
        let entry = entry?;
        let Some(id) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        let Some((stamp, pid)) = id
            .strip_prefix("go-")
            .and_then(|name| name.strip_suffix(".log"))
            .and_then(|name| name.split_once('-'))
        else {
            continue;
        };
        if stamp.parse::<u64>().is_err()
            || !matches!(pid.parse::<u32>(), Ok(1..))
            || !entry.file_type()?.is_file()
        {
            continue;
        }
        let metadata = entry.metadata()?;
        if metadata.len() == 0 {
            continue;
        }
        reports.push(CrashReport {
            id,
            created_at: metadata
                .modified()?
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs_f64(),
            summary: format!("Service crash ({} bytes)", metadata.len()),
        });
    }
    reports.sort_by(|left, right| right.created_at.total_cmp(&left.created_at));
    Ok(reports)
}

pub struct StoreRelease {
    pub version: String,
    pub notes: String,
    pub url: String,
}

fn lookup_url(id: &str, country: Option<&str>) -> url::Url {
    let mut url = url::Url::parse("https://itunes.apple.com/lookup").unwrap();
    url.query_pairs_mut().append_pair("id", id);
    if let Some(cc) =
        country.filter(|cc| cc.len() == 2 && cc.bytes().all(|b| b.is_ascii_alphabetic()))
    {
        url.query_pairs_mut()
            .append_pair("country", &cc.to_ascii_lowercase());
    }
    url
}

fn newer(candidate: &str, running: &str) -> bool {
    fn parts(text: &str) -> Option<Vec<u64>> {
        let mut parts = text
            .split('.')
            .map(|part| {
                if !part.bytes().all(|b| b.is_ascii_digit()) {
                    return None;
                }
                part.parse().ok()
            })
            .collect::<Option<Vec<u64>>>()?;
        while parts.last() == Some(&0) {
            parts.pop();
        }
        Some(parts)
    }
    let base = running.split_once('-').map_or(running, |(base, _)| base);
    matches!((parts(candidate), parts(base)), (Some(a), Some(b)) if a > b)
}

fn parse_lookup(body: &[u8], id: &str, running: &str) -> Result<Option<StoreRelease>, AppError> {
    let invalid = || AppError::new("invalid_response", "Invalid App Store response", false);
    let data: serde_json::Value = serde_json::from_slice(body).map_err(|_| invalid())?;
    if data["resultCount"].as_u64().ok_or_else(invalid)? == 0 {
        return Ok(None);
    }
    let result = &data["results"][0];
    let version = result["version"].as_str().ok_or_else(invalid)?;
    let notes = match result.get("releaseNotes") {
        None => "",
        Some(value) => value.as_str().ok_or_else(invalid)?,
    };
    Ok(newer(version, running).then(|| StoreRelease {
        version: version.into(),
        notes: notes.into(),
        url: format!("itms-apps://apps.apple.com/app/id{id}"),
    }))
}

impl AboutService {
    pub(super) fn new(shared: Arc<Shared>) -> Self {
        Self(shared)
    }
    pub fn versions(&self) -> Versions {
        let (send, receive) = std::sync::mpsc::sync_channel(1);
        let backend = self.0.backend.clone();
        self.0.handle.spawn(async move {
            let _ = send.send(read_versions(backend).await);
        });
        receive
            .recv_timeout(Duration::from_secs(3))
            .unwrap_or_else(|_| Versions {
                app: product::version().into(),
                core: version(""),
                service: version(""),
            })
    }
    pub fn licenses(&self) -> Vec<License> {
        let mut licenses = vec![License {
            name: product::DISPLAY_NAME.into(),
            version: product::version().into(),
            license: env!("CARGO_PKG_LICENSE").into(),
            text: include_str!("../../../LICENSE").into(),
        }];
        if let Ok(exe) = std::env::current_exe()
            && let Some(dir) = exe.parent()
        {
            let resources = if dir.ends_with("MacOS") {
                dir.join("../Resources")
            } else {
                dir.to_owned()
            };
            licenses.extend(bundled(&resources.join("licenses")).unwrap_or_default());
        }
        licenses
    }
    pub async fn store_release(
        &self,
        country: Option<String>,
    ) -> Result<Option<StoreRelease>, AppError> {
        let Some(id) = product::APP_STORE_ID else {
            return Ok(None);
        };
        let platform = self.0.config.platform;
        self.0
            .run(async move {
                let policy = net::Policy {
                    user_agent: product::api_user_agent(platform),
                    timeout: Duration::from_secs(10),
                    max_body: 1024 * 1024,
                    redirects: net::Redirects::HttpOnly,
                    headers: vec![],
                    scrub: vec![],
                };
                let request =
                    net::Request::new(Default::default(), lookup_url(id, country.as_deref()));
                let response = net::HttpClient::new()
                    .send(request, &policy)
                    .await
                    .map_err(|err| AppError::new(err.code(), "App Store lookup failed", true))?;
                if !(200..300).contains(&response.status) || response.truncated {
                    return Err(AppError::new(
                        "store_lookup_failed",
                        "App Store lookup failed",
                        true,
                    ));
                }
                parse_lookup(&response.body, id, product::VERSION)
            })
            .await
    }

    pub async fn export_diagnostics(&self, path: String) -> Result<(), AppError> {
        let backend = self.0.backend.clone();
        let platform = self.0.config.platform;
        self.0
            .run(async move {
                let versions = read_versions(backend.clone()).await;
                let safe = |value: String| {
                    if value.len() <= 128
                        && value
                            .chars()
                            .all(|ch| ch.is_ascii_alphanumeric() || ".-+_".contains(ch))
                    {
                        value
                    } else {
                        version("")
                    }
                };
                let data = serde_json::json!({
                    "app": versions.app,
                    "core": safe(versions.core),
                    "service": safe(versions.service),
                    "platform": product::client_header(platform),
                    "core_available": backend.core_available(),
                });
                fs::File::create_new(path)
                    .and_then(|mut file| file.write_all(data.to_string().as_bytes()))
                    .map_err(|_| {
                        AppError::new("diagnostics_failed", "Cannot write diagnostics", false)
                    })
            })
            .await
    }
    pub async fn clear_crash_reports(&self) -> Result<(), AppError> {
        let directory = self.0.config.data_dir.join("crashes");
        for report in self.crash_reports().await? {
            if let Err(error) = fs::remove_file(directory.join(report.id))
                && error.kind() != io::ErrorKind::NotFound
            {
                return Err(AppError::new(
                    "crash_reports_failed",
                    "Cannot clear crash reports",
                    false,
                ));
            }
        }
        Ok(())
    }
    pub async fn crash_reports(&self) -> Result<Vec<CrashReport>, AppError> {
        let directory = self.0.config.data_dir.join("crashes");
        self.0
            .run(async move {
                reports(&directory).map_err(|_| {
                    AppError::new("crash_reports_failed", "Cannot list crash reports", false)
                })
            })
            .await
    }
}

#[tokio::test]
async fn about_shows_the_versions() {
    let (_dir, _host, app) = tunnel::tests::fixture().await;
    let versions = app.about.versions();
    assert_eq!(versions.app, product::version());
    assert_eq!(versions.core, "simulated");
    assert_eq!(versions.service, "simulated");
    assert_eq!(app.about.licenses()[0].license, "GPL-3.0-only");
}
#[test]
fn bundled_notices_are_resolved_in_component_order() {
    let dir = tests::TempDir::new();
    dir.file(
        "third_party.json",
        r#"{"components":[{"name":"Example","version":"1","license":"MIT","notices":[2,1]}]}"#,
    );
    dir.file(
        "THIRD_PARTY_NOTICES.txt",
        "---- [1] ----\nFirst\n---- [2] ----\nSecond\n",
    );
    assert_eq!(bundled(&dir.0).unwrap()[0].text, "Second\n\nFirst");
}

#[tokio::test]
async fn diagnostics_and_crash_summaries_exclude_private_contents() {
    let (dir, _host, app) = tunnel::tests::fixture().await;
    assert!(app.about.crash_reports().await.unwrap().is_empty());
    fs::create_dir(dir.0.join("crashes")).unwrap();
    dir.file("crashes/go-123-4.log", "secret");
    dir.file("crashes/go-123-5.log", "");
    dir.file("crashes/other.log", "secret");
    let reports = app.about.crash_reports().await.unwrap();
    assert_eq!(reports.len(), 1);
    assert_eq!(reports[0].id, "go-123-4.log");
    assert!(!reports[0].summary.contains("secret"));
    app.about.clear_crash_reports().await.unwrap();
    assert!(app.about.crash_reports().await.unwrap().is_empty());
    assert!(dir.0.join("crashes/go-123-5.log").exists());
    assert!(dir.0.join("crashes/other.log").exists());
    let path = dir.0.join("diagnostics.json").display().to_string();
    app.about.export_diagnostics(path.clone()).await.unwrap();
    let data = fs::read_to_string(&path).unwrap();
    assert!(!data.contains("secret") && !data.contains("Tokyo"));
    assert!(app.about.export_diagnostics(path).await.is_err());
}

#[test]
fn store_versions() {
    assert!(newer("1.10", "1.9.9-beta.1"));
    assert!(newer("1.2.0.1", "1.2"));
    for (candidate, running) in [
        ("1.2", "1.2.0-rc"),
        ("1.1", "1.2"),
        ("2.x", "1"),
        ("2", "1..0"),
        ("2-beta", "1"),
    ] {
        assert!(!newer(candidate, running));
    }
}

#[test]
fn store_lookup() {
    assert_eq!(
        lookup_url("42", Some("GB")).as_str(),
        "https://itunes.apple.com/lookup?id=42&country=gb"
    );
    assert_eq!(lookup_url("42", Some("a1")), lookup_url("42", None));
    let parse = |body: &str| parse_lookup(body.as_bytes(), "42", "1.0");
    let release = parse(r#"{"resultCount":1,"results":[{"version":"2","releaseNotes":"Fixed"}]}"#)
        .unwrap()
        .unwrap();
    assert_eq!(release.version, "2");
    assert_eq!(release.notes, "Fixed");
    assert_eq!(release.url, "itms-apps://apps.apple.com/app/id42");
    assert_eq!(
        parse(r#"{"resultCount":1,"results":[{"version":"2"}]}"#)
            .unwrap()
            .unwrap()
            .notes,
        ""
    );
    assert!(
        parse(r#"{"resultCount":0,"results":[]}"#)
            .unwrap()
            .is_none()
    );
    assert!(
        parse(r#"{"resultCount":1,"results":[{"version":"1"}]}"#)
            .unwrap()
            .is_none()
    );
    assert!(parse(r#"{"resultCount":1,"results":[]}"#).is_err());
    assert!(parse("invalid").is_err());
}
