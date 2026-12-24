use super::{activity::mask, files::write_new, *};
use jiff::Timestamp;
use std::{
    fs,
    io::{self, Read},
    path::Path,
    time::{Duration, UNIX_EPOCH},
};

pub struct AboutService {
    shared: Arc<Shared>,
    activity: Arc<ActivityService>,
}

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

const CRASHES_FAILED: &str = "crash_reports_failed";
const CRASH_TEXT_LIMIT: u64 = 64 << 10;

/// The crash reports in the core's folder, as the core itself lists them.
fn reports(directory: &Path) -> io::Result<Vec<client::CrashReport>> {
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let mut reports = Vec::new();
    for entry in entries {
        let entry = entry?;
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        let Some((stamp, pid)) = name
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
        let modified = metadata.modified()?.duration_since(UNIX_EPOCH);
        let mut text = Vec::new();
        fs::File::open(entry.path())?
            .take(CRASH_TEXT_LIMIT)
            .read_to_end(&mut text)?;
        reports.push(client::CrashReport {
            name,
            modified_unix_ms: modified.unwrap_or_default().as_millis() as i64,
            size: metadata.len(),
            text: String::from_utf8_lossy(&text).into_owned(),
        });
    }
    reports.sort_by_key(|report| std::cmp::Reverse(report.modified_unix_ms));
    Ok(reports)
}

fn crash_text(reports: &[client::CrashReport]) -> String {
    let mut output = String::new();
    for report in reports {
        let time = Timestamp::from_millisecond(report.modified_unix_ms).unwrap_or_default();
        output += &format!(
            "{} {time} {} bytes\n{}\n",
            report.name,
            report.size,
            mask(&report.text)
        );
    }
    output
}

/// Where the core's crash reports are read and cleared.
enum Crashes {
    /// And the file that says when reports were cleared while the core did not answer: they are
    /// gone for the person at once, and from the core as soon as it answers.
    Core(Arc<dyn KernelBackend>, PathBuf),
    Folder(PathBuf),
}

impl Crashes {
    /// Android's core answers only while a tunnel is up, but its home is among the app's files.
    fn of(shared: &Shared) -> Self {
        match shared.config.platform {
            ClientPlatform::Android => {
                Self::Folder(shared.config.data_dir.join("core").join("crashes"))
            }
            _ => Self::Core(
                shared.backend.clone(),
                shared.config.data_dir.join("crash-reports-cleared"),
            ),
        }
    }
    async fn list(&self) -> Result<Vec<client::CrashReport>, AppError> {
        match self {
            Self::Core(backend, cleared) => {
                let mut reports = backend.crash_reports().await?;
                let at = fs::read_to_string(cleared).ok();
                if let Some(at) = at.and_then(|at| at.parse::<i64>().ok()) {
                    reports.retain(|report| report.modified_unix_ms > at);
                    if reports.is_empty() && backend.clear_crash_reports().await.is_ok() {
                        let _ = fs::remove_file(cleared);
                    }
                }
                Ok(reports)
            }
            Self::Folder(folder) => {
                reports(folder).map_err(|error| AppError::file(CRASHES_FAILED, &error))
            }
        }
    }
    async fn clear(&self) -> Result<(), AppError> {
        let folder = match self {
            Self::Core(backend, cleared) => {
                return match backend.clear_crash_reports().await {
                    Ok(()) => {
                        let _ = fs::remove_file(cleared);
                        Ok(())
                    }
                    Err(error)
                        if matches!(
                            error.code,
                            client::ErrorCode::NotRunning | client::ErrorCode::ServiceUnavailable
                        ) =>
                    {
                        let now = Timestamp::now().as_millisecond();
                        fs::write(cleared, now.to_string())
                            .map_err(|error| AppError::file(CRASHES_FAILED, &error))
                    }
                    Err(error) => Err(error.into()),
                };
            }
            Self::Folder(folder) => folder,
        };
        for report in self.list().await? {
            if let Err(error) = fs::remove_file(folder.join(report.name))
                && error.kind() != io::ErrorKind::NotFound
            {
                return Err(AppError::file(CRASHES_FAILED, &error));
            }
        }
        Ok(())
    }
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
    pub(super) fn new(shared: Arc<Shared>, activity: Arc<ActivityService>) -> Self {
        Self { shared, activity }
    }
    pub fn versions(&self) -> Versions {
        let (send, receive) = std::sync::mpsc::sync_channel(1);
        let backend = self.shared.backend.clone();
        self.shared.handle.spawn(async move {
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
    pub async fn store_release(
        &self,
        country: Option<String>,
    ) -> Result<Option<StoreRelease>, AppError> {
        let Some(id) = product::APP_STORE_ID else {
            return Ok(None);
        };
        let platform = self.shared.config.platform;
        self.shared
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
        let backend = self.shared.backend.clone();
        let platform = self.shared.config.platform;
        let activity = self.activity.clone();
        self.shared
            .run(async move {
                let versions = read_versions(backend.clone()).await;
                let logs = activity.masked_logs().await;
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
                    "logs": logs.lines().collect::<Vec<_>>(),
                });
                write_new(&path, format!("{data:#}").as_bytes())
                    .map_err(|error| AppError::file("diagnostics_failed", &error))
            })
            .await
    }
    /// Fails without a report to write: a core that stopped meanwhile gives none.
    pub async fn export_crash_reports(&self, path: String) -> Result<(), AppError> {
        let crashes = Crashes::of(&self.shared);
        self.shared
            .run(async move {
                let reports = crashes.list().await?;
                if reports.is_empty() {
                    return Err(AppError::new(CRASHES_FAILED, CRASHES_FAILED, false));
                }
                write_new(&path, crash_text(&reports).as_bytes())
                    .map_err(|error| AppError::file(CRASHES_FAILED, &error))
            })
            .await
    }
    pub async fn clear_crash_reports(&self) -> Result<(), AppError> {
        let crashes = Crashes::of(&self.shared);
        self.shared.run(async move { crashes.clear().await }).await
    }
    pub async fn crash_reports(&self) -> Result<Vec<CrashReport>, AppError> {
        let crashes = Crashes::of(&self.shared);
        self.shared
            .run(async move {
                let reports = crashes.list().await?;
                Ok(reports
                    .into_iter()
                    .map(|report| CrashReport {
                        id: report.name,
                        created_at: report.modified_unix_ms as f64 / 1000.0,
                        summary: format!("Service crash ({} bytes)", report.size),
                    })
                    .collect())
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
}
#[cfg(test)]
fn crash(name: &str, seconds: i64, text: &str) -> client::CrashReport {
    client::CrashReport {
        name: name.into(),
        modified_unix_ms: seconds * 1000,
        size: text.len() as u64,
        text: text.into(),
    }
}
#[tokio::test]
async fn diagnostics_and_crash_summaries_exclude_private_contents() {
    let (dir, host, app) = tunnel::tests::fixture().await;
    assert!(app.about.crash_reports().await.unwrap().is_empty());
    host.inner
        .set_crash_reports(vec![crash("go-123-4.log", 1000, "secret")]);
    let reports = app.about.crash_reports().await.unwrap();
    assert_eq!(reports.len(), 1);
    assert_eq!(reports[0].id, "go-123-4.log");
    assert_eq!(reports[0].created_at, 1000.0);
    assert!(!reports[0].summary.contains("secret"));
    let path = dir.0.join("diagnostics.json").display().to_string();
    app.about.export_diagnostics(path.clone()).await.unwrap();
    let data = fs::read_to_string(&path).unwrap();
    assert!(!data.contains("secret") && !data.contains("Tokyo"));
    let error = app.about.export_diagnostics(path).await.unwrap_err();
    assert_eq!(error.code(), "diagnostics_failed");
    assert!(error.message.contains("os error"));
    app.about.clear_crash_reports().await.unwrap();
    assert!(app.about.crash_reports().await.unwrap().is_empty());
}
#[tokio::test]
async fn crash_reports_cleared_without_the_core_stay_away_and_go_once_it_answers() {
    let (dir, host, app) = tunnel::tests::fixture().await;
    let marker = dir.0.join("crash-reports-cleared");
    let away = || {
        host.inner.fail_next(
            testkit::Op::ClearCrashReports,
            client::KernelError {
                code: client::ErrorCode::NotRunning,
                message: String::new(),
                retryable: false,
                args: Default::default(),
            },
        )
    };
    let old = crash("go-123-4.log", 1000, "old");
    host.inner.set_crash_reports(vec![old.clone()]);
    away();
    app.about.clear_crash_reports().await.unwrap();
    assert!(marker.exists());

    let later = Timestamp::now().as_second() + 60;
    host.inner
        .set_crash_reports(vec![crash("go-456-5.log", later, "new"), old.clone()]);
    let listed = app.about.crash_reports().await.unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, "go-456-5.log");
    assert!(marker.exists());

    host.inner.set_crash_reports(vec![old]);
    away();
    assert!(app.about.crash_reports().await.unwrap().is_empty());
    assert!(marker.exists());
    assert!(app.about.crash_reports().await.unwrap().is_empty());
    assert!(!marker.exists());
    assert!(
        client::KernelBackend::crash_reports(&host.inner)
            .await
            .unwrap()
            .is_empty()
    );
}
#[tokio::test]
async fn crash_reports_export_their_masked_text() {
    let (dir, host, app) = tunnel::tests::fixture().await;
    let path = dir.0.join("crashes.txt").display().to_string();
    let none = app.about.export_crash_reports(path.clone()).await;
    assert_eq!(none.unwrap_err().code(), CRASHES_FAILED);
    host.inner.set_crash_reports(vec![
        crash(
            "go-456-5.log",
            2000,
            "panic: Get https://example.com/hidden",
        ),
        crash("go-123-4.log", 1000, "panic: first"),
    ]);
    host.inner.fail_next(
        testkit::Op::CrashReports,
        client::KernelError {
            code: client::ErrorCode::Timeout,
            message: String::new(),
            retryable: true,
            args: Default::default(),
        },
    );
    let refused = app.about.export_crash_reports(path.clone()).await;
    assert_eq!(refused.unwrap_err().code(), "timeout");
    assert!(!Path::new(&path).exists());
    app.about.export_crash_reports(path.clone()).await.unwrap();
    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        "go-456-5.log 1970-01-01T00:33:20Z 37 bytes\npanic: Get ***\n\
         go-123-4.log 1970-01-01T00:16:40Z 12 bytes\npanic: first\n"
    );
    assert!(app.about.export_crash_reports(path).await.is_err());
}
#[tokio::test]
async fn android_reads_the_core_folder_without_a_tunnel() {
    let dir = tests::TempDir::new();
    let host = Arc::new(tunnel::tests::Host::default());
    let app = App::open(AppConfig {
        platform: ClientPlatform::Android,
        ..tunnel::tests::config(&dir, host.clone())
    })
    .unwrap();
    assert!(app.about.crash_reports().await.unwrap().is_empty());
    fs::create_dir_all(dir.0.join("core/crashes")).unwrap();
    for (name, text, seconds) in [
        ("go-123-4.log", "panic: first", 1000),
        ("go-456-5.log", "panic: second", 2000),
        ("go-789-6.log", "", 3000),
        ("other.log", "unlisted", 4000),
    ] {
        let path = dir.file(&format!("core/crashes/{name}"), text);
        fs::File::options()
            .write(true)
            .open(path)
            .unwrap()
            .set_modified(UNIX_EPOCH + Duration::from_secs(seconds))
            .unwrap();
    }
    let path = dir.0.join("crashes.txt").display().to_string();
    app.about.export_crash_reports(path.clone()).await.unwrap();
    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        "go-456-5.log 1970-01-01T00:33:20Z 13 bytes\npanic: second\n\
         go-123-4.log 1970-01-01T00:16:40Z 12 bytes\npanic: first\n"
    );
    app.about.clear_crash_reports().await.unwrap();
    assert!(app.about.crash_reports().await.unwrap().is_empty());
    for kept in ["go-789-6.log", "other.log"] {
        assert!(dir.0.join("core/crashes").join(kept).exists());
    }
    assert_eq!(host.count("crash_reports"), 0);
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
