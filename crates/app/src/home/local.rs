use super::*;
use net::place::{LocalPlace, PlaceError};

impl HomeService {
    pub fn local_place(&self) -> Option<Place> {
        self.local.subscribe().borrow().clone()
    }

    pub fn local_place_updated_at(&self) -> Option<std::time::SystemTime> {
        self.local.updated_at()
    }

    pub fn watch_local_place(&self) -> watch::Receiver<Option<Place>> {
        self.local.subscribe()
    }

    pub fn network_changed(&self) {
        self.network.send_replace(());
    }

    pub async fn refresh_local_place(&self) -> Result<Place, AppError> {
        let session = self.tunnel.session.clone();
        let local = self.local.clone();
        let shared = &self.tunnel._shared;
        let lang = city_lang(&shared._library, &shared.config.ui_languages);
        self.tunnel
            ._shared
            .run(async move {
                session.refresh().await?;
                refresh(&local, session.subscribe_state(), lang).await
            })
            .await
    }
}

/// The language ip-api.com names cities in: the app's, when it speaks it.
fn city_lang(library: &profiles::Library, ui_languages: &[String]) -> &'static str {
    let settings = library.dependencies().settings.current();
    net::ipapi::lang(crate::resolve_language(&settings.language, ui_languages).id())
}

async fn refresh(
    local: &LocalPlace,
    mut state: watch::Receiver<TunnelState>,
    lang: &str,
) -> Result<Place, AppError> {
    tokio::select! {
        biased;
        _ = state.wait_for(|state| state.phase != Phase::Idle) => Err(AppError::new("place_not_direct", "Tunnel is not idle", true)),
        result = local.refresh(lang) => result.map_err(|error| match error {
            PlaceError::RateLimited(delay) => AppError {
                retry_after_s: Some(delay.as_secs_f64()),
                ..AppError::new("place_rate_limited", "Local place recently requested", true)
            },
            PlaceError::Unanswered => AppError::new("place_unanswered", "No trace endpoint answered", true),
        }),
    }
}

pub(super) async fn monitor(
    session: Arc<tunnel::Session>,
    local: Arc<LocalPlace>,
    changes: watch::Receiver<()>,
    library: Arc<profiles::Library>,
    ui_languages: Vec<String>,
) {
    let _ = session.refresh().await;
    monitor_idle(session.subscribe_state(), changes, |state| {
        let lang = city_lang(&library, &ui_languages);
        let local = local.clone();
        async move { refresh(&local, state, lang).await }
    })
    .await;
}

pub(super) async fn monitor_idle<F: Future<Output = Result<Place, AppError>>>(
    mut state: watch::Receiver<TunnelState>,
    mut changes: watch::Receiver<()>,
    mut lookup: impl FnMut(watch::Receiver<TunnelState>) -> F,
) {
    use std::time::Duration;
    let mut backoff = 30;
    while state
        .wait_for(|state| state.phase == Phase::Idle)
        .await
        .is_ok()
    {
        changes.borrow_and_update();
        let result = lookup(state.clone()).await;
        let retry = async {
            let Err(error) = result else {
                return std::future::pending().await;
            };
            let delay = error
                .retry_after_s
                .map(Duration::from_secs_f64)
                .unwrap_or_else(|| {
                    let delay = Duration::from_secs(backoff);
                    backoff = (backoff * 2).min(1800);
                    delay
                });
            tokio::time::sleep(delay).await;
        };
        tokio::select! {
            _ = retry => continue,
            result = state.wait_for(|state| state.phase != Phase::Idle) => if result.is_err() { return; },
            result = changes.changed() => if result.is_err() { return; },
        }
        backoff = 30;
    }
}
