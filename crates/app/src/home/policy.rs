use super::*;
use configuration::Configuration;
use std::{collections::HashSet, time::Duration};
use tokio::{
    sync::{Mutex, MutexGuard},
    task::JoinSet,
};

pub struct DelayResult {
    pub method: String,
    pub fallback: bool,
}

#[derive(Default)]
struct Snapshot {
    key: Option<String>,
    revision: u64,
    config: Configuration,
    follows: HashMap<String, String>,
}

enum Target {
    Kernel(String, Option<String>),
    Direct(profiles::NodeAddress),
}

fn method(test: client::DelayTest) -> &'static str {
    match test {
        client::DelayTest::Connect => "connect",
        client::DelayTest::Tcp => "tcp",
        client::DelayTest::Icmp => "icmp",
    }
}

fn stored(
    delays: &store::Latencies,
    endpoints: &HashMap<String, profiles::NodeAddress>,
    name: &str,
    test: client::DelayTest,
) -> Option<store::Latency> {
    delays.latency(&endpoints.get(name)?.key(), method(test))
}

pub struct PolicyPanel {
    library: Arc<profiles::Library>,
    current: Mutex<Snapshot>,
    output: watch::Sender<HomePanel>,
    probes: Mutex<()>,
    progress: watch::Sender<DelayProgress>,
    placing: std::sync::OnceLock<Arc<super::placing::Placing>>,
}

impl PolicyPanel {
    pub fn new(library: Arc<profiles::Library>) -> Self {
        let mode = library.dependencies().settings.with(crate::saved_mode);
        Self {
            library,
            current: Mutex::default(),
            probes: Mutex::default(),
            progress: watch::Sender::default(),
            placing: std::sync::OnceLock::new(),
            output: watch::Sender::new(HomePanel {
                source: PanelSource::Configuration,
                mode,
                groups: vec![],
            }),
        }
    }

    pub fn subscribe(&self) -> watch::Receiver<HomePanel> {
        self.output.subscribe()
    }

    pub fn progress(&self) -> watch::Receiver<DelayProgress> {
        self.progress.subscribe()
    }

    /// Lets the exit probes follow each node's latency test.
    pub(super) fn attach(&self, placing: Arc<super::placing::Placing>) {
        let _ = self.placing.set(placing);
    }

    /// Waits for a running latency test to end.
    pub(super) async fn quiet(&self) {
        drop(self.probes.lock().await);
    }

    fn report(&self, done: usize, total: usize) {
        let count = |value: usize| u32::try_from(value).unwrap_or(u32::MAX);
        self.progress.send_replace(DelayProgress {
            done: count(done),
            total: count(total),
        });
    }

    pub(crate) fn edits(&self) -> watch::Receiver<()> {
        self.library.dependencies().db.policy_changes()
    }

    pub(crate) fn choice_events(&self) -> watch::Receiver<()> {
        self.library.tunnel.choice_events()
    }

    pub(crate) async fn republish(&self) {
        let snapshot = self.current.lock().await;
        let (mode, source) = self.display();
        self.publish(&snapshot, mode, source);
    }

    fn display(&self) -> (Mode, PanelSource) {
        let p = self.output.borrow();
        (p.mode, p.source)
    }

    pub(crate) async fn reconcile(&self) -> Result<(), AppError> {
        let mut snapshot = self.current.lock().await;
        let (mode, source) = self.display();
        self.update(&mut snapshot, mode, source, None)
    }

    fn update(
        &self,
        snapshot: &mut Snapshot,
        mode: Mode,
        source: PanelSource,
        initial: Option<&str>,
    ) -> Result<(), AppError> {
        if let Some(key) = &snapshot.key
            && !snapshot.follows.is_empty()
        {
            let test = self.library.dependencies().settings.with(delay_test);
            let delays = store::Latencies::read(&self.library.dependencies().db)?;
            let mut removed = false;
            for group in &mut snapshot.config.groups {
                let follow = snapshot.config.keys.key(&group.name).to_owned();
                let Some(region) = snapshot
                    .follows
                    .get(&follow)
                    .or_else(|| snapshot.follows.get(&group.name))
                else {
                    continue;
                };
                let view = group_view(group, test, &snapshot.config.members);
                let best = view
                    .regions
                    .iter()
                    .find(|r| &r.code == region)
                    .and_then(|r| {
                        r.nodes.iter().min_by_key(|node| {
                            let delay = node.delay_ms.or_else(|| {
                                stored(&delays, &snapshot.config.endpoints, &node.name, test)
                                    .map(|kept| kept.delay_ms)
                            });
                            delay.filter(|v| *v > 0).unwrap_or(u32::MAX)
                        })
                    });
                if let Some(node) = best.filter(|_| group.selectable()) {
                    if (initial == Some(group.name.as_str()) || group.now != node.name)
                        && self.library.tunnel.choose(key, group, &node.name)?
                    {
                        group.now.clone_from(&node.name);
                        snapshot.revision += 1;
                    }
                } else {
                    snapshot.follows.remove(&follow);
                    snapshot.follows.remove(&group.name);
                    removed = true;
                }
            }
            if removed {
                self.save_follows(snapshot)?;
            }
        }
        self.publish(snapshot, mode, source);
        Ok(())
    }

    fn save_follows(&self, snapshot: &Snapshot) -> Result<(), AppError> {
        if let Some(key) = &snapshot.key {
            store::State(&self.library.dependencies().db)
                .set(&format!("follow:{key}"), &snapshot.follows)?;
        }
        Ok(())
    }

    fn publish(&self, snapshot: &Snapshot, mode: Mode, source: PanelSource) {
        let (test, sorted) = self
            .library
            .dependencies()
            .settings
            .with(|settings| (delay_test(settings), settings.sort_by_latency));
        let mut panel = project(
            mode,
            &snapshot.config.groups,
            test,
            source,
            &snapshot.config.members,
        );
        if let Some(key) = &snapshot.key {
            let pending = self.library.tunnel.pending_choices(key);
            for group in &mut panel.groups {
                group.follow = snapshot
                    .follows
                    .get(snapshot.config.keys.key(&group.name))
                    .or_else(|| snapshot.follows.get(&group.name))
                    .cloned();
                group.applying = pending.contains_key(&group.name);
            }
        }
        if let Ok(delays) = store::Latencies::read(&self.library.dependencies().db) {
            for node in panel
                .groups
                .iter_mut()
                .flat_map(|group| &mut group.regions)
                .flat_map(|region| &mut region.nodes)
            {
                let Some(kept) = stored(&delays, &snapshot.config.endpoints, &node.name, test)
                else {
                    continue;
                };
                if *node.delay_ms.get_or_insert(kept.delay_ms) == kept.delay_ms {
                    node.tested_at = Some(kept.measured_at_ms());
                }
            }
        }
        if sorted {
            sort_by_delay(&mut panel);
        }
        self.output
            .send_if_modified(|current| std::mem::replace(current, panel) != *current);
    }

    pub(crate) async fn show_mode(&self, mode: Mode) {
        let snapshot = self.current.lock().await;
        let source = self.output.borrow().source;
        self.publish(&snapshot, mode, source);
    }

    async fn load_kernel<'a>(
        &'a self,
        snapshot: MutexGuard<'a, Snapshot>,
    ) -> Result<Option<MutexGuard<'a, Snapshot>>, AppError> {
        let deps = self.library.dependencies();
        let revision = snapshot.revision;
        let key = snapshot.key.clone();
        drop(snapshot);
        let pending = key
            .as_deref()
            .map(|key| self.library.tunnel.pending_choices(key))
            .unwrap_or_default();
        self.library.tunnel.prepare_report().await;
        let library = self.library.state();
        let mut groups = deps.backend.list_groups().await?;
        let mut snapshot = self.current.lock().await;
        if snapshot.revision != revision
            || snapshot.key != key
            || library.has_changed().unwrap_or(true)
        {
            return Ok(None);
        }
        for group in &mut groups {
            if let (Some(key), Some(member)) = (&key, pending.get(&group.name)) {
                if group.now == *member {
                    self.library.tunnel.confirm_choice(key, group);
                } else if group.proxies.iter().any(|proxy| &proxy.name == member) {
                    group.now.clone_from(member);
                }
            }
        }
        let endpoints = self.kernel_endpoints();
        let mut results = HashMap::new();
        for proxy in groups.iter().flat_map(|group| &group.proxies) {
            let Some(address) = endpoints.get(&proxy.name) else {
                continue;
            };
            for test in [
                client::DelayTest::Connect,
                client::DelayTest::Tcp,
                client::DelayTest::Icmp,
            ] {
                if let Some(delay_ms) = proxy.delay(test) {
                    results.insert(
                        (address.key(), method(test)),
                        store::Latency {
                            delay_ms,
                            measured_at: deps.clock.now(),
                        },
                    );
                }
            }
        }
        if !results.is_empty() {
            self.library
                .profiles
                .record_latencies(results, true)
                .await?;
        }
        let exits = self.library.profiles.node_exits();
        let library = self.library.state().borrow().clone();
        let report = library.report.as_ref();
        let regions = report
            .iter()
            .flat_map(|report| &report.nodes)
            .map(|node| {
                let key = regions::key(&node.kind, &node.server, node.port);
                let region = exits.country(&key).unwrap_or(node.region.as_str());
                (node.name.clone(), region.to_owned())
            })
            .collect();
        snapshot.config = Configuration {
            groups,
            endpoints,
            members: Members::new(regions, report),
            keys: self.library.tunnel.group_keys(),
        };
        Ok(Some(snapshot))
    }

    pub async fn refresh(&self, live: bool, fetch: bool) -> Result<(), AppError> {
        self.library.tunnel.prepare_routing().await?;
        let mut snapshot = self.current.lock().await;
        let key = self.library.tunnel.choice_key();
        let deps = self.library.dependencies();
        let switched = key != snapshot.key;
        if switched {
            let follows = match &key {
                Some(key) => store::State(&deps.db)
                    .get(&format!("follow:{key}"))?
                    .unwrap_or_default(),
                None => HashMap::new(),
            };
            *snapshot = Snapshot {
                follows,
                key,
                ..Default::default()
            };
        }
        let source = if live {
            PanelSource::Kernel
        } else {
            PanelSource::Configuration
        };
        let changed = self.output.borrow().source != source;
        if live && fetch {
            let Some(updated) = self.load_kernel(snapshot).await? else {
                return Ok(());
            };
            snapshot = updated;
        } else if live && changed {
            snapshot.revision += 1;
        } else if !live && (fetch || changed || switched) {
            let key = snapshot.key.clone();
            drop(snapshot);
            let mut config = configuration::read(&self.library).await.unwrap_or_default();
            snapshot = self.current.lock().await;
            if snapshot.key != key || self.library.tunnel.choice_key() != key {
                return Ok(());
            }
            if let Some(key) = &snapshot.key
                && let Some(choices) = store::State(&deps.db).get::<HashMap<String, String>>(key)?
            {
                for group in config.groups.iter_mut().filter(|group| group.selectable()) {
                    if let Some(member) = choices
                        .get(config.keys.key(&group.name))
                        .or_else(|| choices.get(&group.name))
                        .map(|member| config.keys.name(member))
                        && group.proxies.iter().any(|proxy| proxy.name == member)
                    {
                        group.now = member.to_owned();
                    }
                }
            }
            snapshot.revision += 1;
            snapshot.config = config;
        } else if !switched && self.output.borrow().mode == deps.settings.with(crate::saved_mode) {
            return Ok(());
        }
        self.update(
            &mut snapshot,
            deps.settings.with(crate::saved_mode),
            source,
            None,
        )
    }

    pub async fn select(&self, group: &str, proxy: &str) -> Result<(), AppError> {
        let mut snapshot = self.current.lock().await;
        let invalid = || AppError::new("invalid_request", "Unknown group or member", false);
        let Snapshot {
            key,
            config,
            revision,
            ..
        } = &mut *snapshot;
        let key = key.as_deref().ok_or_else(invalid)?;
        let item = config
            .groups
            .iter_mut()
            .find(|item| item.name == group)
            .ok_or_else(invalid)?;
        let (mode, source) = {
            let panel = self.output.borrow();
            (panel.mode, panel.source)
        };
        if !self.library.tunnel.choose(key, item, proxy)? {
            return Ok(());
        }
        *revision += 1;
        item.now = proxy.into();
        let follow = snapshot.config.keys.key(group).to_owned();
        if snapshot.follows.remove(&follow).is_some() | snapshot.follows.remove(group).is_some() {
            self.save_follows(&snapshot)?;
        }
        self.publish(&snapshot, mode, source);
        Ok(())
    }

    pub async fn choose_region(&self, group: &str, region: &str) -> Result<(), AppError> {
        let mut snapshot = self.current.lock().await;
        let (mode, source) = self.display();
        if !self
            .output
            .borrow()
            .groups
            .iter()
            .any(|g| g.name == group && g.selectable && g.regions.iter().any(|r| r.code == region))
        {
            return Err(AppError::new(
                "invalid_request",
                "Unknown group or region",
                false,
            ));
        }
        let follow = snapshot.config.keys.key(group).to_owned();
        snapshot.follows.remove(group);
        snapshot.follows.insert(follow, region.into());
        self.save_follows(&snapshot)?;
        self.update(&mut snapshot, mode, source, Some(group))
    }

    pub async fn measure(
        &self,
        group: Option<String>,
        nodes: Option<Vec<String>>,
    ) -> Result<DelayResult, AppError> {
        let _batch = self.probes.lock().await;
        let snapshot = self.current.lock().await;
        let panel = self.output.borrow().clone();
        let live = panel.source == PanelSource::Kernel;
        let progress = nodes.is_none();
        let mut names = nodes.unwrap_or_else(|| {
            panel
                .groups
                .iter()
                .filter(|g| group.as_ref().is_none_or(|n| n == &g.name))
                .map(|g| g.name.clone())
                .collect()
        });
        let groups: HashMap<_, _> = snapshot
            .config
            .groups
            .iter()
            .map(|g| (g.name.as_str(), g))
            .collect();
        let members: HashSet<_> = snapshot
            .config
            .groups
            .iter()
            .flat_map(|g| &g.proxies)
            .filter(|p| !matches!(p.kind.as_str(), "Direct" | "Reject"))
            .map(|p| p.name.as_str())
            .collect();
        let mut seen = HashSet::new();
        let mut targets = Vec::new();
        while let Some(name) = names.pop() {
            if !seen.insert(name.clone()) {
                continue;
            }
            if let Some(g) = groups.get(name.as_str()) {
                if progress {
                    names.extend(g.proxies.iter().map(|m| m.name.clone()));
                }
            } else if live && members.contains(name.as_str()) {
                targets.push(Target::Kernel(
                    name.clone(),
                    snapshot
                        .config
                        .endpoints
                        .get(&name)
                        .map(profiles::NodeAddress::key),
                ));
            } else if !live && let Some(address) = snapshot.config.endpoints.get(&name) {
                targets.push(Target::Direct(address.clone()));
            }
        }
        drop(snapshot);
        self.probe(targets, progress).await
    }

    fn kernel_endpoints(&self) -> HashMap<String, profiles::NodeAddress> {
        self.library
            .state()
            .borrow()
            .report
            .iter()
            .flat_map(|report| &report.nodes)
            .filter(|node| !node.server.is_empty())
            .map(|node| {
                (
                    node.name.clone(),
                    profiles::NodeAddress {
                        name: node.name.clone(),
                        protocol: node.kind.clone(),
                        server: node.server.clone(),
                        port: node.port,
                    },
                )
            })
            .collect()
    }

    pub(crate) async fn test_profile(
        &self,
        id: &store::ProfileId,
    ) -> Result<DelayResult, AppError> {
        let _batch = self.probes.lock().await;
        let addresses = self.library.profiles.profile_addresses(id).await?;
        let mut running = HashMap::new();
        if !addresses.is_empty()
            && self
                .library
                .dependencies()
                .backend
                .get_status()
                .await
                .is_ok_and(|status| status.running_or_recovering())
        {
            self.library.tunnel.prepare_report().await;
            for (name, address) in self.kernel_endpoints() {
                running.insert(address.key(), name);
            }
        }
        let targets = addresses
            .into_iter()
            .map(|address| {
                let key = address.key();
                match running.get(&key) {
                    Some(name) => Target::Kernel(name.clone(), Some(key)),
                    None => Target::Direct(address),
                }
            })
            .collect();
        self.probe(targets, false).await
    }

    async fn probe(&self, targets: Vec<Target>, progress: bool) -> Result<DelayResult, AppError> {
        let deps = self.library.dependencies();
        let settings = deps.settings.current();
        let test = delay_test(&settings);
        let timeout_ms = settings.url_test_timeout * 1000;
        let warp = {
            let state = self.library.state();
            let state = state.borrow();
            state.report.as_ref().map(|report| report.warp.clone())
        };
        let live = targets
            .iter()
            .any(|target| matches!(target, Target::Kernel(..)));
        let mut results = HashMap::new();
        let total = targets.len();
        let mut done = 0;
        if progress {
            self.report(0, total);
        }
        let mut fallback = targets
            .iter()
            .any(|target| matches!(target, Target::Direct(_)))
            && test == client::DelayTest::Connect;
        let mut pending = JoinSet::new();
        let mut targets = targets.into_iter();
        loop {
            while pending.len() < 8 {
                let Some(target) = targets.next() else {
                    break;
                };
                let timeout_ms = match &target {
                    Target::Kernel(name, _) if warp.as_ref() == Some(name) => {
                        timeout_ms.max(super::placing::WARP_TIMEOUT_MS)
                    }
                    _ => timeout_ms,
                };
                let backend = deps.backend.clone();
                let url = settings.url_test_url.clone();
                let placing = self.placing.get().filter(|_| live).cloned();
                pending.spawn(async move {
                    let mut replaced = false;
                    let (key, delay) = match target {
                        Target::Direct(endpoint) => {
                            let (server, port) = (&endpoint.server, endpoint.port);
                            let timeout = Duration::from_millis(timeout_ms.into());
                            let delay = if test == client::DelayTest::Icmp {
                                match net::icmp_delay(server, timeout).await {
                                    Some(delay) => delay,
                                    None => {
                                        replaced = true;
                                        net::tcp_delay(server, port, timeout).await
                                    }
                                }
                            } else {
                                net::tcp_delay(server, port, timeout).await
                            };
                            (Some(endpoint.key()), delay)
                        }
                        Target::Kernel(name, key) => {
                            let delay = backend
                                .test_delay(&name, test, &url, timeout_ms)
                                .await
                                .unwrap_or(0);
                            if delay > 0
                                && let Some(placing) = placing
                            {
                                placing.after_test(&name).await;
                            }
                            (key, delay)
                        }
                    };
                    (key, delay, replaced)
                });
            }
            let Some(result) = pending.join_next().await else {
                break;
            };
            let (key, delay, replaced) =
                result.map_err(|_| AppError::new("cancelled", "Probe cancelled", true))?;
            fallback |= replaced;
            done += 1;
            if progress {
                self.report(done, total);
            }
            if let Some(key) = key {
                results.insert(
                    (key, method(test)),
                    store::Latency {
                        delay_ms: delay,
                        measured_at: deps.clock.now(),
                    },
                );
            }
        }
        if !results.is_empty() {
            self.library
                .profiles
                .record_latencies(results, false)
                .await?;
        }
        if let Some(placing) = self.placing.get().filter(|_| live).cloned() {
            tokio::spawn(async move { placing.settle().await });
        }
        let mut snapshot = self.current.lock().await;
        let (mode, source) = self.display();
        if live && source == PanelSource::Kernel {
            if let Some(mut current) = self.load_kernel(snapshot).await? {
                self.update(&mut current, mode, source, None)?;
            }
        } else {
            self.update(&mut snapshot, mode, source, None)?;
        }
        Ok(DelayResult {
            method: if fallback {
                "tcp".into()
            } else {
                settings.delay_test
            },
            fallback,
        })
    }
}
