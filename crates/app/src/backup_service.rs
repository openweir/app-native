use super::*;
use backup::{
    AutoBackup, BackupError, BackupProvider, ICloudProvider, Outcome, Snapshot, Target,
    provider::{read_file, write_file},
};
use std::{path::Path, time::Duration};
use store::{BackupTargets, StoreError};
use tokio::sync::Mutex;

impl From<backup::SnapshotInfo> for FileInfo {
    fn from(info: backup::SnapshotInfo) -> Self {
        Self {
            legacy: false,
            created_at: info.created_at,
            device: info.device,
            app_version: info.app_version,
            profiles: info.counts.profiles as u32,
            plans: info.counts.plans as u32,
        }
    }
}
impl From<Target> for BackupTarget {
    fn from(target: Target) -> Self {
        Self {
            id: target.id,
            provider: target.provider,
            account: target.account,
            last_backup_at: target.last_backup_at,
            last_error: target.last_error,
        }
    }
}
type Provider = Arc<dyn BackupProvider>;

const GOOGLE_DRIVE: &str = "google_drive";
fn targets(db: &store::Database) -> Result<Vec<Target>, StoreError> {
    let mut targets = BackupTargets(db).list()?;
    targets.retain(|target| target.provider != GOOGLE_DRIVE);
    Ok(targets)
}
/// Drops the Google Drive sign-in that versions up to 1.11 could keep. The target goes after its
/// token, so that a locked keyring is tried again at the next start.
fn forget_google_drive(shared: &Shared) {
    let db = shared.db.clone();
    let credentials = shared.config.credentials.clone();
    let mut old = BackupTargets(&db).list().unwrap_or_default();
    old.retain(|target| target.provider == GOOGLE_DRIVE);
    if old.is_empty() {
        return;
    }
    shared.handle.spawn_blocking(move || {
        if credentials.delete("google-drive").is_ok() {
            for target in old {
                let _ = BackupTargets(&db).delete(&target.id);
            }
        }
    });
}

pub struct BackupService {
    shared: Arc<Shared>,
    cloud: Arc<Cloud>,
}
struct Cloud {
    auto: AutoBackup,
    view: watch::Sender<BackupView>,
    lock: Mutex<()>,
    icloud: Option<Provider>,
    db: Arc<store::Database>,
}
impl Cloud {
    fn targets(&self) -> Result<Vec<Target>, AppError> {
        Ok(targets(&self.db)?)
    }
    async fn refresh(&self) -> Result<(), AppError> {
        let targets: Vec<BackupTarget> = self.targets()?.into_iter().map(Into::into).collect();
        let icloud_available = match &self.icloud {
            Some(provider) => provider.account().await.is_some(),
            None => false,
        };
        if icloud_available
            && !self.view.borrow().icloud_available
            && targets.iter().any(|target| target.provider == "icloud")
        {
            self.auto.changed();
        }
        self.view.send_if_modified(|view| {
            let before = view.clone();
            view.targets = targets;
            view.icloud_available = icloud_available;
            view.due_at = self.auto.due_at();
            *view != before
        });
        Ok(())
    }
    async fn target(&self, id: &str) -> Result<Provider, AppError> {
        let target = self
            .targets()?
            .into_iter()
            .find(|target| target.id == id)
            .ok_or(BackupError::NotFound)?;
        Ok(self
            .auto
            .provider(&target)
            .await
            .ok_or(BackupError::NotSignedIn)?)
    }
    async fn enable(&self, provider: &Provider, account: String) -> Result<(), AppError> {
        let repo = BackupTargets(&self.db);
        let mut id = None;
        for target in self
            .targets()?
            .into_iter()
            .filter(|target| target.provider == provider.kind())
        {
            if target.account == account && id.is_none() {
                id = Some(target.id)
            } else {
                repo.delete(&target.id)?
            }
        }
        let id = match id {
            Some(id) => id,
            None => {
                let id = uuid::Uuid::new_v4().to_string();
                repo.put(&Target {
                    id: id.clone(),
                    provider: provider.kind().into(),
                    account,
                    last_backup_at: None,
                    last_error: None,
                })?;
                id
            }
        };
        report(self.auto.backup_target(&id).await?)
    }
    async fn tick(&self, catch_up: bool, refresh_accounts: bool) -> Result<(), AppError> {
        self.auto.poll_changes();
        let due_at = self.auto.due_at();
        let due = due_at.is_some_and(|due| due <= self.db.now());
        if !due && !catch_up {
            if refresh_accounts {
                return self.refresh().await;
            }
            self.view
                .send_if_modified(|view| std::mem::replace(&mut view.due_at, due_at) != due_at);
            return Ok(());
        }
        self.view.send_modify(|view| view.busy = true);
        let result = async {
            let mut outcomes = if catch_up {
                self.auto.try_catch_up().await?
            } else {
                Vec::new()
            };
            outcomes.extend(self.auto.try_run_due().await?);
            report(outcomes)
        }
        .await;
        self.finish(result).await
    }
    async fn finish<T>(&self, result: Result<T, AppError>) -> Result<T, AppError> {
        let refreshed = self.refresh().await;
        let result = result.and_then(|value| refreshed.map(|_| value));
        self.view.send_modify(|view| {
            view.busy = false;
            view.last_error = result.as_ref().err().map(|error| error.code.clone())
        });
        result
    }
}
fn report(outcomes: Vec<Outcome>) -> Result<(), AppError> {
    match outcomes.into_iter().find_map(|outcome| outcome.error) {
        Some(error) => Err(error.into()),
        None => Ok(()),
    }
}

impl BackupService {
    pub(super) fn new(shared: Arc<Shared>) -> Self {
        let icloud = shared
            .config
            .icloud
            .clone()
            .map(|library| Arc::new(ICloudProvider::new(library)) as Provider);
        let providers = icloud.iter().cloned().collect();
        let db = shared.db.clone();
        forget_google_drive(&shared);
        let auto = AutoBackup::new(db.clone(), shared.clock.clone(), providers);
        let targets: Vec<_> = targets(&db)
            .unwrap_or_default()
            .into_iter()
            .map(Into::into)
            .collect();
        let mut last = targets.is_empty().then(|| db.now());
        if !targets.is_empty() {
            auto.changed();
        }
        let view = watch::Sender::new(BackupView {
            targets,
            busy: false,
            icloud_available: false,
            due_at: auto.due_at(),
            last_error: None,
        });
        let cloud = Arc::new(Cloud {
            auto,
            view,
            lock: Mutex::new(()),
            icloud,
            db,
        });
        let weak = Arc::downgrade(&cloud);
        let mut foreground = shared.foreground.subscribe();
        shared.handle.spawn(async move {
            let mut ticker = tokio::time::interval(Duration::from_secs(5));
            ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            let mut checked = None;
            loop {
                let resumed = tokio::select! {
                    _ = ticker.tick() => false,
                    result = foreground.changed() => {
                        if result.is_err() { break; }
                        if !*foreground.borrow() { continue; }
                        true
                    }
                };
                let Some(cloud) = weak.upgrade() else { break };
                let Ok(_guard) = cloud.lock.try_lock() else {
                    continue;
                };
                let now = cloud.db.now();
                let catch_up = last.is_none_or(|then| now - then >= 3600.);
                if catch_up {
                    last = Some(now)
                }
                let refresh = resumed || checked.is_none_or(|then| now - then >= 60.);
                if refresh {
                    checked = Some(now);
                }
                if let Err(error) = cloud.tick(catch_up, refresh).await {
                    cloud
                        .view
                        .send_modify(|view| view.last_error = Some(error.code))
                }
            }
        });
        Self { shared, cloud }
    }
    pub fn view(&self) -> watch::Receiver<BackupView> {
        self.cloud.view.subscribe()
    }
    #[cfg(test)]
    pub(super) async fn tick(&self, catch_up: bool) -> Result<(), AppError> {
        let _guard = self.cloud.lock.lock().await;
        self.cloud.tick(catch_up, true).await
    }
    async fn command<
        T: Send + 'static,
        F: Future<Output = Result<T, AppError>> + Send + 'static,
    >(
        &self,
        work: impl FnOnce(Arc<Cloud>) -> F + Send + 'static,
    ) -> Result<T, AppError> {
        let cloud = self.cloud.clone();
        self.shared
            .run(async move {
                let _guard = cloud.lock.lock().await;
                cloud.view.send_modify(|view| view.busy = true);
                let result = work(cloud.clone()).await;
                cloud.finish(result).await
            })
            .await
    }
    pub async fn export_file(&self, path: String) -> Result<(), AppError> {
        let db = self.shared.db.clone();
        self.shared
            .run(async move {
                worker(move || {
                    write_file(
                        Path::new(&path),
                        &backup::export(&db, std::env::consts::OS, product::version())?.encode(),
                    )
                })
                .await
            })
            .await
    }
    pub async fn inspect_file(&self, path: String) -> Result<FileInfo, AppError> {
        self.shared
            .run(
                async move { worker(move || Ok(read_file(Path::new(&path))?.info().into())).await },
            )
            .await
    }
    pub async fn restore_file(&self, path: String, mode: RestoreMode) -> Result<(), AppError> {
        let shared = self.shared.clone();
        self.command(move |_| async move {
            let snapshot = worker(move || read_file(Path::new(&path))).await?;
            apply(shared, snapshot, mode).await
        })
        .await
    }
    pub async fn enable_i_cloud(&self) -> Result<(), AppError> {
        self.command(|cloud| async move {
            let provider = cloud.icloud.as_ref().ok_or(BackupError::Unavailable)?;
            cloud.enable(provider, provider.sign_in().await?).await
        })
        .await
    }
    pub async fn disable_target(&self, id: String) -> Result<(), AppError> {
        self.command(move |cloud| async move { Ok(BackupTargets(&cloud.db).delete(&id)?) })
            .await
    }
    pub async fn backup_now(&self) -> Result<(), AppError> {
        self.command(|cloud| async move { report(cloud.auto.backup(true).await?) })
            .await
    }
    pub async fn list(&self, target_id: String) -> Result<Vec<BackupEntry>, AppError> {
        self.command(move |cloud| async move {
            Ok(cloud
                .target(&target_id)
                .await?
                .list()
                .await?
                .into_iter()
                .map(|entry| BackupEntry {
                    id: entry.id,
                    info: entry.info.into(),
                    size: entry.size,
                })
                .collect())
        })
        .await
    }
    pub async fn restore(
        &self,
        target_id: String,
        entry_id: String,
        mode: RestoreMode,
    ) -> Result<(), AppError> {
        let shared = self.shared.clone();
        self.command(move |cloud| async move {
            let snapshot = cloud.target(&target_id).await?.download(&entry_id).await?;
            apply(shared, snapshot, mode).await
        })
        .await
    }
    pub async fn delete_all(&self, target_id: String) -> Result<(), AppError> {
        self.command(move |cloud| async move {
            let provider = cloud.target(&target_id).await?;
            for entry in provider.list().await? {
                provider.delete(&entry.id).await?
            }
            cloud.auto.poll_changes();
            cloud.auto.forget(&target_id)?;
            Ok(())
        })
        .await
    }
}
async fn worker<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, BackupError> + Send + 'static,
) -> Result<T, AppError> {
    Ok(tokio::task::spawn_blocking(work)
        .await
        .map_err(|_| BackupError::Cancelled)??)
}
async fn apply(shared: Arc<Shared>, snapshot: Snapshot, mode: RestoreMode) -> Result<(), AppError> {
    let db = shared.db.clone();
    let settings = shared._settings.clone();
    shared
        ._library
        .profiles
        .restore(Box::new(move || {
            backup::restore(&db, &snapshot, mode)
                .map_err(|error| StoreError::Unusable(error.code().into()))?;
            settings.reload()?;
            Ok(())
        }))
        .await?;
    shared._library.accounts.reload().await?;
    shared.refresh_views();
    let _ = shared.events.send(AppEvent::RestoreCompleted);
    Ok(())
}
