use client::{ControlBackend, Takeover, UnixSocket};
use std::{
    env, io,
    path::{Path, PathBuf},
    process::{Child, Command},
    sync::Arc,
    time::Duration,
};
use tempfile::TempDir;
use tokio::time::{Instant, sleep};

/// An isolated, unprivileged Go service. No system service or proxy settings are used.
pub struct DevService {
    child: Option<Child>,
    directory: TempDir,
    binary: PathBuf,
}

impl DevService {
    pub fn enabled() -> bool {
        env::var_os("OPENWEIR_E2E").as_deref() == Some("1".as_ref())
    }

    pub async fn start() -> io::Result<Self> {
        let directory = tempfile::tempdir_in("/tmp")?;
        let binary = match env::var_os("OPENWEIR_DEV_SERVICE") {
            Some(path) => PathBuf::from(path).canonicalize()?,
            None => {
                let path = directory.path().join("service");
                let output = path.clone();
                let status = tokio::task::spawn_blocking(move || {
                    Command::new("go")
                        .current_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/../../core"))
                        .args(["build", "-o"])
                        .arg(output)
                        .arg("./service")
                        .status()
                })
                .await??;
                if !status.success() {
                    return Err(io::Error::other(format!("go build: {status}")));
                }
                path
            }
        };
        let mut service = Self {
            directory,
            binary,
            child: None,
        };
        service.restart().await?;
        Ok(service)
    }

    pub fn directory(&self) -> &Path {
        self.directory.path()
    }
    pub fn socket(&self) -> PathBuf {
        self.directory().join("control.sock")
    }
    pub fn backend(&self) -> Arc<ControlBackend> {
        Arc::new(ControlBackend::new(
            Arc::new(UnixSocket(self.socket())),
            Takeover::None,
        ))
    }

    pub async fn restart(&mut self) -> io::Result<()> {
        self.stop();
        let socket = self.socket();
        if socket.exists() {
            std::fs::remove_file(&socket)?;
        }
        self.child = Some(
            Command::new(&self.binary)
                .current_dir(self.directory())
                .arg("-socket")
                .arg(&socket)
                .arg("-home")
                .arg(self.directory().join("home"))
                .spawn()?,
        );
        let deadline = Instant::now() + Duration::from_secs(15);
        loop {
            if let Some(status) = self.child.as_mut().unwrap().try_wait()? {
                return Err(io::Error::other(format!("dev service exited: {status}")));
            }
            if tokio::net::UnixStream::connect(&socket).await.is_ok() {
                return Ok(());
            }
            if Instant::now() >= deadline {
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    "dev service socket",
                ));
            }
            sleep(Duration::from_millis(25)).await;
        }
    }

    pub fn stop(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}
impl Drop for DevService {
    fn drop(&mut self) {
        self.stop();
    }
}
