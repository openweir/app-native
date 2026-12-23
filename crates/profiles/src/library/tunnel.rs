use super::*;
use client::ErrorCode;
use tokio::sync::OwnedMutexGuard;
use tokio::time::{Instant, timeout_at};

struct PreparedStart {
    backend: Arc<dyn KernelBackend>,
    guard: Option<OwnedMutexGuard<super::updates::RefreshState>>,
}

impl Drop for PreparedStart {
    fn drop(&mut self) {
        if let Some(guard) = self.guard.take() {
            let backend = self.backend.clone();
            tokio::spawn(async move {
                let _guard = guard;
                let _ = backend.stop().await;
            });
        }
    }
}

impl Core {
    /// Notes that the kernel started or loaded a configuration again.
    pub(super) async fn loaded(&self, preferences: &client::TunnelPreferences) {
        *self.given.lock().unwrap() = Some(preferences.withheld);
        self.loads
            .send_modify(|count| *count = count.wrapping_add(1));
        // A note left as it was closes the proxy at worst.
        let _ = self
            .deps
            .backend
            .set_sharing_current(!preferences.withheld)
            .await;
    }

    async fn read_stored(
        &self,
        routing: &RoutingState,
        profile: &Profile,
    ) -> Result<SourceInspection, ProfileError> {
        let text = self.effective_text(&profile.id)?;
        self.read(routing, profile, &text)
            .await?
            .ok_or_else(|| ProfileError::new(ProfileCode::NotRunning, "no core answers"))
    }

    async fn read_unread(&self, state: &mut LibraryState) -> Result<(), ProfileError> {
        let mut refused = Vec::new();
        for profile in state
            .list
            .profiles
            .iter_mut()
            .filter(|profile| profile.unread)
        {
            let id = &profile.id;
            let inspection = match self.read_stored(&state.routing, profile).await {
                Ok(read) => {
                    state.list.update_failed.remove(id);
                    read
                }
                Err(error) if error.code == ProfileCode::InvalidConfig => {
                    state.list.update_failed.insert(id.clone());
                    if !self.store().fall_back(id)? {
                        refused.push((id.clone(), error));
                        continue;
                    }
                    self.read_stored(&state.routing, profile).await?
                }
                Err(error) => return Err(error),
            };
            profile.proxy_count = Some(
                u32::try_from(inspection.node_count())
                    .map_err(|_| ProfileError::new(ProfileCode::TooLarge, "too many nodes"))?,
            );
            profile.has_rules = Some(inspection.has_rules);
            profile.unread = false;
            if profile.in_pool && state.list.active.is_none() {
                state.list.active = Some(id.clone());
            }
            if let Some(plan) = self.extracted(profile, &inspection)? {
                Routing(&self.deps.db).put_plan(&plan)?;
            } else if !inspection.has_rules {
                self.unlink(profile)?;
            }
            state.inspections.insert(id.clone(), inspection);
        }
        let readable = state.list.profiles.iter().any(|p| !p.unread && p.in_pool);
        if state.routing.mode.is_none() && readable {
            let plan = self.current_plan(&state.routing)?;
            Routing(&self.deps.db).put_plan(&plan)?;
            state.routing.mode = Some("plan".into());
            state.routing.plan_id = Some(plan.id);
        }
        state.report = None;
        self.save(state.clone())?;
        if !readable && let Some((_, error)) = refused.into_iter().next() {
            return Err(error);
        }
        Ok(())
    }
}

/// The keys choices are kept by: a composed group's ID or WARP's, which hold when they are named in
/// another language, else the name. The core takes either.
#[derive(Clone, Default, PartialEq, Eq)]
pub struct GroupKeys {
    ids: BTreeMap<String, String>,
    names: BTreeMap<String, String>,
}

impl GroupKeys {
    pub fn new<'a>(groups: impl IntoIterator<Item = (&'a str, &'a str)>) -> Self {
        let mut keys = Self::default();
        for (id, name) in groups {
            keys.ids.insert(name.into(), id.into());
            keys.names.insert(id.into(), name.into());
        }
        keys
    }

    pub fn of(report: Option<&CompositionReport>) -> Self {
        Self::new(report.into_iter().flat_map(|report| {
            let groups = report
                .groups
                .iter()
                .map(|group| (group.id.as_str(), group.name.as_str()));
            let warp = (!report.warp.is_empty()).then_some((regions::WARP, report.warp.as_str()));
            groups.chain(warp)
        }))
    }

    /// The key of a group or member by its name.
    pub fn key<'a>(&'a self, name: &'a str) -> &'a str {
        self.ids.get(name).map_or(name, String::as_str)
    }

    /// The name of the group or member a key stands for.
    pub fn name<'a>(&'a self, key: &'a str) -> &'a str {
        self.names.get(key).map_or(key, String::as_str)
    }
}

pub(super) fn choice_key(state: &LibraryState) -> Option<String> {
    (state.routing.plan_id.is_some() || !state.list.profiles.is_empty()).then(|| {
        format!(
            "choices:plan:{}",
            state.routing.plan_id.as_deref().unwrap_or("default")
        )
    })
}

impl Tunnel {
    pub async fn prepare_routing(&self) -> Result<(), ProfileError> {
        if self.core.state.borrow().routing.mode.as_deref() == Some("profile") {
            let _guard = self.core.lock.lock().await;
            self.core.migrate().await?;
        }
        Ok(())
    }

    /// A mode saved during a start or reload must reach the host after that configuration.
    pub async fn wait_for_load(&self) {
        drop(self.core.lock.lock().await);
    }

    /// Waits for pending reloads and recovers the composition when attaching to a running kernel.
    pub async fn prepare_report(&self) {
        let core = &self.core;
        let _guard = core.lock.lock().await;
        if core.state.borrow().report.is_some() {
            return;
        }
        let config = core.current_config(&core.state.borrow());
        if let Ok(config) = config
            && let Ok(Some(report)) = core.check(&config).await
        {
            core.state.send_modify(|state| state.report = Some(report));
        }
    }

    pub fn choice_key(&self) -> Option<String> {
        choice_key(&self.core.state.borrow())
    }

    /// The keys of the groups of the composition last read or started.
    pub fn group_keys(&self) -> GroupKeys {
        GroupKeys::of(self.core.state.borrow().report.as_ref())
    }

    pub fn preview_config(&self) -> Result<TunnelConfig, ProfileError> {
        let mut state = self.core.state.borrow().clone();
        for profile in &mut state.list.profiles {
            profile.unread = false;
        }
        self.core.current_config(&state)
    }

    pub fn choose(
        &self,
        key: &str,
        group: &client::ProxyGroup,
        member: &str,
    ) -> Result<bool, ProfileError> {
        let mut pending = self.pending.lock().unwrap();
        let state = self.core.state.borrow();
        if choice_key(&state).as_deref() != Some(key) {
            return Ok(false);
        }
        if !group.selectable() || !group.proxies.iter().any(|proxy| proxy.name == member) {
            return Err(ProfileError::new(
                ProfileCode::Other("invalid_request".into()),
                "Unknown selector or member",
            ));
        }
        let group = group.name.as_str();
        let store = store::State(&self.core.deps.db);
        let mut choices = store
            .get::<BTreeMap<String, String>>(key)?
            .unwrap_or_default();
        let keys = GroupKeys::of(state.report.as_ref());
        choices.remove(group);
        choices.insert(keys.key(group).into(), keys.key(member).into());
        store.set(key, &choices)?;

        let (cancel, cancelled) = tokio::sync::oneshot::channel();
        pending.insert(
            group.into(),
            PendingChoice {
                key: key.into(),
                member: member.into(),
                cancel,
            },
        );
        let backend = self.core.deps.backend.clone();
        let mut changes = self.core.state.subscribe();
        let lock = self.core.lock.clone();
        let events = self.choice_events.clone();
        let (key, group, member) = (key.to_owned(), group.to_owned(), member.to_owned());
        tokio::spawn(async move {
            tokio::select! {
                biased;
                _ = cancelled => (),
                _ = changes.wait_for(|state| choice_key(state).as_ref() != Some(&key)) => (),
                _ = async {
                    drop(lock.lock().await);
                    apply_choice(backend.as_ref(), &group, &member).await;
                } => (),
            }
            events.send_replace(());
        });
        Ok(true)
    }
    pub fn choice_events(&self) -> watch::Receiver<()> {
        self.choice_events.subscribe()
    }
    /// Changes each time the kernel starts or loads a configuration again.
    pub fn watch_loads(&self) -> watch::Receiver<u64> {
        self.core.loads.subscribe()
    }
    pub fn pending_choices(&self, key: &str) -> BTreeMap<String, String> {
        let mut pending = self.pending.lock().unwrap();
        pending.retain(|_, choice| !choice.cancel.is_closed());
        pending
            .iter()
            .filter(|(_, choice)| choice.key == key)
            .map(|(name, choice)| (name.clone(), choice.member.clone()))
            .collect()
    }

    pub fn confirm_choice(&self, key: &str, group: &client::ProxyGroup) {
        let mut pending = self.pending.lock().unwrap();
        if pending
            .get(&group.name)
            .is_some_and(|choice| choice.key == key && choice.member == group.now)
        {
            pending.remove(&group.name);
        }
    }

    fn switch_error(&self, error: KernelError, tun: bool, proxy: bool) -> ProfileError {
        if error.system_proxy_unavailable() {
            self.proxy_unavailable.send_replace(true);
        }
        if error.code != ErrorCode::UnsupportedMethod {
            return error.into();
        }
        let code = match (tun, proxy) {
            (true, true) => ProfileCode::TunAndSystemProxyUnsupported,
            (true, false) => ProfileCode::TunUnsupported,
            (false, true) => ProfileCode::SystemProxyUnsupported,
            (false, false) => return error.into(),
        };
        ProfileError::new(code, error.message)
    }

    pub async fn start(&self) -> Result<(), ProfileError> {
        let core = &self.core;
        let guard = core.lock.clone().lock_owned().await;
        core.migrate().await?;
        let state = core.state.borrow().clone();
        let options = run_options(&core.deps.settings.current());
        if state.routing.mode.as_deref() != Some("profile")
            && !state.list.profiles.iter().any(|profile| profile.unread)
        {
            return self.start_config(state).await;
        }
        core.deps.backend.prepare_start(&options).await?;
        let mut prepared = PreparedStart {
            backend: core.deps.backend.clone(),
            guard: Some(guard),
        };
        let result = async {
            core.migrate().await?;
            let mut state = core.state.borrow().clone();
            core.read_unread(&mut state).await?;
            self.start_config(state).await
        }
        .await;
        if result.is_err() {
            let _ = prepared.backend.stop().await;
        }
        prepared.guard.take();
        result
    }

    async fn start_config(&self, state: LibraryState) -> Result<(), ProfileError> {
        let core = &self.core;
        let mut config = core.current_config(&state)?;
        core.apply_tunnel_settings(&mut config, &core.deps.settings.current())?;
        let report = core.deps.backend.start(&config).await.map_err(|error| {
            self.switch_error(
                error,
                config.options.tun_enabled,
                config.options.system_proxy_enabled,
            )
        })?;
        core.loaded(&config.preferences).await;
        core.state.send_modify(|state| state.report = report);
        Ok(())
    }

    pub async fn stop(&self) -> Result<(), ProfileError> {
        let _guard = self.core.lock.lock().await;
        self.pending.lock().unwrap().clear();
        Ok(self.core.deps.backend.stop().await?)
    }

    pub async fn set_tun(&self, on: bool) -> Result<(), ProfileError> {
        self.reload(Some(on), None, None).await
    }

    pub async fn set_system_proxy(&self, on: bool) -> Result<(), ProfileError> {
        let _guard = self.core.lock.lock().await;
        let backend = &self.core.deps.backend;
        if backend.get_status().await?.running_or_recovering() {
            backend
                .set_system_proxy(on)
                .await
                .map_err(|error| self.switch_error(error, false, on))?;
        }
        Ok(())
    }

    pub async fn apply_settings(&self, settings: &Settings) -> Result<(), ProfileError> {
        self.reload(None, Some(settings), Some(saved_mode(settings)))
            .await
    }

    pub async fn apply_preferences(&self, settings: &Settings) -> Result<(), ProfileError> {
        self.reload(None, Some(settings), None).await
    }

    /// Gives a running tunnel the front proxy's password, or puts the earlier one back.
    pub async fn set_front_password(&self, password: &str) -> Result<(), ProfileError> {
        let credentials = &*self.core.deps.credentials;
        let keep = |password: &str| {
            if password.is_empty() {
                credentials.delete(preferences::FRONT_PASSWORD)
            } else {
                credentials.write(preferences::FRONT_PASSWORD, password)
            }
        };
        let earlier = credentials.read(preferences::FRONT_PASSWORD);
        keep(password)?;
        if preferences::front_enabled(&self.core.deps.settings.current().tunnel_settings)
            && let Err(error) = self.reload(None, None, None).await
        {
            if let Ok(earlier) = earlier {
                let _ = keep(earlier.as_ref().map_or("", |secret| secret.expose()));
            }
            return Err(error);
        }
        Ok(())
    }

    /// The password of the shared local proxy; an error when one was kept and cannot be read.
    pub fn sharing_password(&self) -> Result<Option<String>, ProfileError> {
        let password = self.core.sharing_password()?;
        Ok(password.map(|password| password.expose().into()))
    }

    /// Gives a running tunnel the saved login of the shared local proxy, or puts the earlier
    /// password back.
    pub async fn set_sharing_password(&self, password: &str) -> Result<(), ProfileError> {
        let credentials = &*self.core.deps.credentials;
        let state = store::State(&self.core.deps.db);
        let keep = |password: &str| {
            if password.is_empty() {
                match credentials.delete(sharing::PASSWORD) {
                    Err(CredentialError::Unavailable) if credentials.may_be_missing() => {}
                    deleted => deleted?,
                }
                state.delete(sharing::PASSWORD_KEPT)?;
            } else {
                credentials.write(sharing::PASSWORD, password)?;
                state.set(sharing::PASSWORD_KEPT, &true)?;
            }
            Ok::<_, ProfileError>(())
        };
        let requested = sharing::requested(&self.core.deps.settings.current());
        // One that cannot be read can still be replaced.
        let earlier = self.core.sharing_password();
        if requested {
            self.core.deps.backend.set_sharing_current(false).await?;
        }
        keep(password)?;
        if requested && let Err(error) = self.reload(None, None, None).await {
            let _ = match earlier {
                Ok(earlier) => keep(earlier.as_ref().map_or("", |secret| secret.expose())),
                Err(_) => state
                    .set(sharing::PASSWORD_KEPT, &true)
                    .map_err(ProfileError::from),
            };
            return Err(error);
        }
        Ok(())
    }

    /// Gives a running tunnel the settings when it may share its proxy in another way: iOS started
    /// it with what the kernel kept, or an earlier version did, without the login.
    pub async fn catch_up(&self) -> Result<(), ProfileError> {
        let core = &self.core;
        let _guard = core.lock.lock().await;
        let current = match core.deps.backend.sharing_current().await? {
            Some(current) => current,
            None => {
                let settings = core.deps.settings.current();
                let given = *core.given.lock().unwrap();
                match given {
                    _ if !sharing::requested(&settings) => true,
                    Some(false) => true,
                    Some(true) => core.sharing(&settings).is_err(),
                    None => core
                        .sharing(&settings)
                        .is_ok_and(|sharing| sharing.is_some_and(|open| open.login.is_none())),
                }
            }
        };
        if !current {
            self.reload_locked(None, None, None).await?;
        }
        Ok(())
    }

    pub async fn refresh_networks(&self) -> Result<(), ProfileError> {
        if self.core.state.borrow().routing.mode.as_deref() == Some("plan") {
            self.reload(None, None, None).await?;
        }
        Ok(())
    }

    async fn reload(
        &self,
        tun: Option<bool>,
        settings: Option<&Settings>,
        mode: Option<Mode>,
    ) -> Result<(), ProfileError> {
        let _guard = self.core.lock.lock().await;
        self.reload_locked(tun, settings, mode).await
    }

    async fn reload_locked(
        &self,
        tun: Option<bool>,
        settings: Option<&Settings>,
        mode: Option<Mode>,
    ) -> Result<(), ProfileError> {
        let core = &self.core;
        // A change can be refused after the kernel kept it, so a load that went well says it is current.
        if settings.is_some() {
            core.deps.backend.set_sharing_current(false).await?;
        }
        let status = match core.deps.backend.get_status().await {
            // The tunnel is another user's: the next start of this user's brings the settings.
            Err(error) if error.code == ErrorCode::OwnedByOtherUser && tun.is_none() => {
                return Ok(());
            }
            status => status?,
        };
        if !status.running_or_recovering() {
            return Ok(());
        }
        let mut config = core.current_config(&core.state.borrow())?;
        let current = core.deps.settings.current();
        let settings = settings.unwrap_or(&current);
        if let ConfigSource::Composition(input) = &mut config.source {
            input.url_test = Some(url_test(settings));
        }
        config.options = RunOptions {
            mode: mode.unwrap_or(config.options.mode),
            selections: config.options.selections,
            ..run_options(settings)
        };
        core.apply_tunnel_settings(&mut config, settings)?;
        if status.state == RunState::Running {
            config.options.tun_enabled = status.tun_enabled;
            config.options.system_proxy_enabled = status.system_proxy_enabled;
        }
        if let Some(on) = tun {
            config.options.tun_enabled = on;
        }
        let report = core.deps.backend.reload(&config).await.map_err(|error| {
            self.switch_error(
                error,
                config.options.tun_enabled,
                config.options.system_proxy_enabled,
            )
        })?;
        core.loaded(&config.preferences).await;
        if matches!(config.source, ConfigSource::Composition(_)) {
            core.state.send_modify(|state| state.report = report);
        }
        Ok(())
    }

    pub async fn deactivate_extension(&self) -> Result<(), ProfileError> {
        let deadline = Instant::now() + Duration::from_secs(90);
        let expired = || {
            ProfileError::new(
                ProfileCode::Timeout,
                "extension maintenance did not finish in time",
            )
        };
        timeout_at(deadline, async {
            let _guard = self.core.lock.lock().await;
            let remaining =
                deadline.saturating_duration_since(Instant::now() + Duration::from_secs(2));
            if remaining.is_zero() {
                return Err(expired());
            }
            Ok(self
                .core
                .deps
                .backend
                .deactivate_extension(remaining.min(Duration::from_secs(60)))
                .await?)
        })
        .await
        .map_err(|_| expired())?
    }

    pub fn system_proxy_unavailable(&self) -> watch::Receiver<bool> {
        self.proxy_unavailable.subscribe()
    }

    fn routing_unavailable() -> ProfileError {
        ProfileError::new(ProfileCode::UnsupportedMethod, "routing calls unavailable")
    }

    pub async fn match_rule(
        &self,
        host: &str,
        port: u16,
        network: &str,
    ) -> Result<client::RuleMatch, ProfileError> {
        let core = &self.core;
        self.prepare_routing().await?;
        let mut config = self.preview_config()?;
        let backend = core.deps.backend.clone();
        let Some(routing) = backend.routing() else {
            return Ok(configured_rules::test(
                self.configured_rules(config).await,
                host,
                port,
                network,
                ip_stack(&core.deps.settings.current().tunnel_settings),
            ));
        };
        core.apply_tunnel_settings(&mut config, &core.deps.settings.current())?;
        Ok(routing.match_rule(&config, host, port, network).await?)
    }

    pub async fn rules(&self) -> Result<Vec<client::Rule>, ProfileError> {
        let backend = self.core.deps.backend.clone();
        let Some(routing) = backend.routing() else {
            self.prepare_routing().await?;
            return Ok(self.configured_rules(self.preview_config()?).await);
        };
        match routing.list_rules().await {
            Err(error) if error.code == ErrorCode::NotRunning => Ok(vec![]),
            other => Ok(other?),
        }
    }

    pub async fn mesh_status(&self) -> Result<Vec<client::MeshStatus>, ProfileError> {
        let backend = self.core.deps.backend.clone();
        let mesh = backend.mesh().ok_or_else(Self::routing_unavailable)?;
        match mesh.get_mesh_status().await {
            Err(error) if error.code == ErrorCode::NotRunning => Ok(vec![]),
            other => Ok(other?),
        }
    }

    pub async fn login_mesh(&self, name: &str) -> Result<String, ProfileError> {
        let backend = self.core.deps.backend.clone();
        let mesh = backend.mesh().ok_or_else(Self::routing_unavailable)?;
        Ok(mesh.login_mesh(name).await?)
    }
}

async fn holds_choice(backend: &dyn KernelBackend, group: &str, member: &str) -> bool {
    backend.list_groups().await.is_ok_and(|groups| {
        groups
            .iter()
            .any(|item| item.name == group && item.now == member)
    })
}

async fn apply_choice(backend: &dyn KernelBackend, group: &str, member: &str) {
    let mut delay = Duration::from_millis(250);
    loop {
        match backend.get_status().await {
            Ok(status) if status.running_or_recovering() => {
                if holds_choice(backend, group, member).await {
                    return;
                }
                match backend.select_proxy(group, member).await {
                    Ok(()) if holds_choice(backend, group, member).await => return,
                    Err(error)
                        if error.code == ErrorCode::InvalidRequest
                            && status.recovery_state == client::RecoveryState::None =>
                    {
                        return;
                    }
                    _ => {}
                }
            }
            Ok(status)
                if matches!(
                    status.state,
                    RunState::Stopped | RunState::Failed | RunState::Stopping
                ) =>
            {
                return;
            }
            _ => {}
        }
        tokio::time::sleep(delay).await;
        delay = (delay * 2).min(Duration::from_secs(5));
    }
}
