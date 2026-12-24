use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use std::{
    fs,
    io::{self, Read, Write},
    path::{Component, Path, PathBuf},
    time::Duration,
};

const TEXT_LIMIT: u64 = 4 << 20;
const EXPORT_LIFE: Duration = Duration::from_secs(24 * 60 * 60);

/// The files the interface writes, reads and hands over: it has no access of its own.
pub struct FilesService(Arc<Shared>);

pub(super) fn write_new(path: &str, data: &[u8]) -> io::Result<()> {
    fs::File::create_new(path)?.write_all(data)
}

fn file_in(folder: &Path, name: &str) -> io::Result<PathBuf> {
    let name = Path::new(name)
        .file_name()
        .ok_or(io::ErrorKind::InvalidInput)?;
    fs::create_dir_all(folder)?;
    Ok(folder.join(name))
}

/// Two exports in one second ask for the same name: the later one gets a number.
fn free_in(folder: &Path, name: &str) -> io::Result<PathBuf> {
    let path = file_in(folder, name)?;
    let stem = path.file_stem().unwrap_or_default().to_string_lossy();
    let extension = path
        .extension()
        .map(|extension| format!(".{}", extension.to_string_lossy()))
        .unwrap_or_default();
    let mut free = path.clone();
    let mut number = 1;
    while free.try_exists()? {
        number += 1;
        free = path.with_file_name(format!("{stem}-{number}{extension}"));
    }
    Ok(free)
}

fn emptied(folder: &Path) -> io::Result<()> {
    match fs::remove_dir_all(folder) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// Removes the exports of past days: the app a newer one was shared with may still be reading it.
fn drop_old(folder: &Path) -> io::Result<()> {
    let entries = match fs::read_dir(folder) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        entries => entries?,
    };
    for entry in entries {
        let entry = entry?;
        let age = entry.metadata()?.modified()?.elapsed().unwrap_or_default();
        if age > EXPORT_LIFE {
            fs::remove_file(entry.path())?;
        }
    }
    Ok(())
}

/// The folder of its own a kept file is in; any other path is refused.
fn kept_folder(picked: &Path, path: &Path) -> io::Result<PathBuf> {
    let mut parts = path
        .strip_prefix(picked)
        .map_err(|_| io::ErrorKind::InvalidInput)?
        .components();
    match (parts.next(), parts.next(), parts.next()) {
        (Some(Component::Normal(folder)), Some(Component::Normal(_)), None) => {
            Ok(picked.join(folder))
        }
        _ => Err(io::ErrorKind::InvalidInput.into()),
    }
}

fn clear(folders: [PathBuf; 2]) -> io::Result<()> {
    let [export, picked] = folders.map(|folder| emptied(&folder));
    export.and(picked)
}

impl FilesService {
    /// Also removes the picked files an earlier run left, and old exports.
    pub(super) fn new(shared: Arc<Shared>) -> Self {
        let files = Self(shared);
        let _ = emptied(&files.private("picked"));
        let _ = drop_old(&files.private("export"));
        files
    }
    async fn work<Output: Send + 'static>(
        &self,
        work: impl FnOnce() -> io::Result<Output> + Send + 'static,
    ) -> Result<Output, AppError> {
        self.0
            .run(async move {
                tokio::task::spawn_blocking(work)
                    .await
                    .map_err(io::Error::other)
                    .flatten()
                    .map_err(|error| AppError::file("storage_failed", &error))
            })
            .await
    }
    /// A folder inside the app's own container, which a phone's share sheet can read from.
    fn private(&self, name: &str) -> PathBuf {
        let config = &self.0.config;
        match config.platform {
            ClientPlatform::Ios => std::env::temp_dir().join("openweir"),
            _ => config.data_dir.join("tmp"),
        }
        .join(name)
    }
    fn folders(&self) -> [PathBuf; 2] {
        ["export", "picked"].map(|name| self.private(name))
    }
    /// Where a new export goes: the Documents folder, or on a phone a folder of the app's own.
    pub async fn export_path(&self, name: String) -> Result<String, AppError> {
        let phone = matches!(
            self.0.config.platform,
            ClientPlatform::Ios | ClientPlatform::Android
        );
        let private = self.private("export");
        self.work(move || {
            let folder = if phone {
                drop_old(&private)?;
                private
            } else {
                platform::documents::folder().ok_or(io::ErrorKind::NotFound)?
            };
            Ok(free_in(&folder, &name)?.display().to_string())
        })
        .await
    }
    pub async fn write_text(&self, path: String, text: String) -> Result<(), AppError> {
        self.work(move || write_new(&path, text.as_bytes())).await
    }
    pub async fn read_text(&self, path: String) -> Result<String, AppError> {
        self.work(move || {
            let mut text = String::new();
            fs::File::open(path)?
                .take(TEXT_LIMIT + 1)
                .read_to_string(&mut text)?;
            if text.len() as u64 > TEXT_LIMIT {
                return Err(io::ErrorKind::FileTooLarge.into());
            }
            Ok(text)
        })
        .await
    }
    /// Keeps a picked file's bytes, given in Base64, for the services that read a path. Each file
    /// gets a folder of its own, so several can be kept at once.
    pub async fn keep(&self, name: String, data: String) -> Result<String, AppError> {
        let folder = self
            .private("picked")
            .join(uuid::Uuid::new_v4().to_string());
        self.work(move || {
            let data = STANDARD.decode(data).map_err(io::Error::other)?;
            let path = file_in(&folder, &name)?;
            fs::write(&path, data).inspect_err(|_| {
                let _ = emptied(&folder);
            })?;
            Ok(path.display().to_string())
        })
        .await
    }
    /// Removes one file `keep` holds, by the path it gave.
    pub async fn discard(&self, path: String) -> Result<(), AppError> {
        let picked = self.private("picked");
        self.work(move || emptied(&kept_folder(&picked, Path::new(&path))?))
            .await
    }
    /// Removes a phone's exports and every kept file.
    pub async fn clear(&self) -> Result<(), AppError> {
        let folders = self.folders();
        self.work(move || clear(folders)).await
    }
}

#[tokio::test]
async fn a_phone_export_folder_drops_the_exports_of_past_days() {
    let dir = tests::TempDir::new();
    let host = Arc::new(tunnel::tests::Host::default());
    let app = App::open(AppConfig {
        platform: ClientPlatform::Android,
        ..tunnel::tests::config(&dir, host)
    })
    .unwrap();
    let first = app.files.export_path("first.log".into()).await.unwrap();
    app.files
        .write_text(first.clone(), "first".into())
        .await
        .unwrap();
    assert!(
        app.files
            .write_text(first.clone(), "again".into())
            .await
            .is_err()
    );
    assert_eq!(fs::read_to_string(&first).unwrap(), "first");
    for expected in ["first-2.log", "first-3.log"] {
        let next = app.files.export_path("first.log".into()).await.unwrap();
        assert_eq!(Path::new(&next).file_name().unwrap(), expected);
        app.files.write_text(next, "next".into()).await.unwrap();
    }
    let past = |days: u64| {
        let modified = std::time::SystemTime::now() - Duration::from_secs(days * 24 * 60 * 60 + 1);
        fs::File::options()
            .write(true)
            .open(&first)
            .unwrap()
            .set_modified(modified)
            .unwrap();
    };
    past(0);
    let second = app
        .files
        .export_path("../../second.log".into())
        .await
        .unwrap();
    assert_eq!(
        Path::new(&second),
        dir.0.join("tmp").join("export").join("second.log")
    );
    assert!(Path::new(&first).exists());
    past(1);
    app.files.export_path("third.log".into()).await.unwrap();
    assert!(!Path::new(&first).exists());
}

#[tokio::test]
async fn picked_files_are_kept_until_each_is_discarded() {
    let (dir, _host, app) = tunnel::tests::fixture().await;
    let files = &app.files;
    let picked = dir.0.join("tmp").join("picked");
    let keep = |text: &str| files.keep("../a.yaml".into(), STANDARD.encode(text));
    let first = keep("proxies: []").await.unwrap();
    let second = keep("rules: []").await.unwrap();
    assert_ne!(first, second);
    for path in [&first, &second] {
        let path = Path::new(path);
        assert!(path.starts_with(&picked) && path.ends_with("a.yaml"));
    }
    files.discard(first.clone()).await.unwrap();
    assert!(!Path::new(&first).parent().unwrap().exists());
    assert_eq!(files.read_text(second.clone()).await.unwrap(), "rules: []");

    let folder = Path::new(&second).parent().unwrap();
    for refused in [
        dir.file("own.yaml", "mine"),
        picked.clone(),
        folder.to_path_buf(),
        folder.join("..").join("a.yaml"),
        picked.join("..").join("..").join("own.yaml"),
    ] {
        let error = files.discard(refused.display().to_string()).await;
        assert_eq!(error.unwrap_err().code(), "storage_failed", "{refused:?}");
    }
    assert!(dir.0.join("own.yaml").exists() && Path::new(&second).exists());
    assert!(files.keep("a".into(), "*".into()).await.is_err());

    files.clear().await.unwrap();
    assert!(!picked.exists());
    files.clear().await.unwrap();
}

#[tokio::test]
async fn opening_the_app_clears_the_picked_files_an_earlier_run_left() {
    let dir = tests::TempDir::new();
    for folder in ["tmp/export", "tmp/picked/one"] {
        fs::create_dir_all(dir.0.join(folder)).unwrap();
        dir.file(&format!("{folder}/left.yaml"), "left");
    }
    let host = Arc::new(tunnel::tests::Host::default());
    let _app = App::open(tunnel::tests::config(&dir, host)).unwrap();
    assert!(dir.0.join("tmp/export/left.yaml").exists());
    assert!(!dir.0.join("tmp/picked").exists());
}

#[tokio::test]
async fn a_refused_file_gives_the_reason_of_the_system() {
    let (dir, _host, app) = tunnel::tests::fixture().await;
    let missing = dir.0.join("missing.yaml").display().to_string();
    let error = app.files.read_text(missing).await.unwrap_err();
    assert_eq!(error.code(), "storage_failed");
    assert!(error.message.contains("os error"));
    let error = app.files.discard("missing.yaml".into()).await.unwrap_err();
    assert_eq!(error.message, error.code());
}
