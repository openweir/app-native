//! Learns where nodes' traffic leaves: Cloudflare's trace through a node gives its exit address and
//! country, which place the node before its name does; ip-api.com gives the exit's city for the
//! map. It probes nodes whose names place them nowhere right after each one's latency test, or
//! after a subscription update when no test ran, and the nodes in use when connecting or
//! switching. Each node at most once at a time, however many of these ask for it.

use super::*;
use client::Fetch;
use net::{
    ipapi,
    trace::{self, Trace},
};
use profiles::regions::{City, Exit, ExitPlace, RECENT, WARP, key, placeable};
use std::{
    collections::{BTreeMap, HashSet},
    net::IpAddr,
    sync::Mutex as SyncMutex,
};
use tokio::{
    sync::{OnceCell, Semaphore},
    task::JoinSet,
    time::{Duration, Instant, sleep_until},
};

#[cfg(test)]
mod tests;

/// How long after WARP did not say where it leaves it is asked again.
const WARP_RETRY: Duration = Duration::from_secs(60);
/// The first request through WARP also brings its own connection up.
pub(super) const WARP_TIMEOUT_MS: u32 = 10_000;

type Flight = Arc<OnceCell<Option<Trace>>>;

/// A node of the composed config as the core names it, with what keys and places it.
#[derive(Clone)]
struct Pooled {
    name: String,
    original: String,
    key: String,
}

pub(crate) struct Placing {
    library: Arc<profiles::Library>,
    session: Arc<tunnel::Session>,
    ui_languages: Vec<String>,
    slots: Semaphore,
    flights: SyncMutex<HashMap<String, Flight>>,
    learned: SyncMutex<Vec<(String, String, Trace)>>,
    batch: ipapi::Gate,
    single: ipapi::Gate,
    places: watch::Sender<Vec<NodeExit>>,
}

/// How many nodes a platform probes at once.
fn concurrency(platform: product::ClientPlatform) -> usize {
    match platform {
        product::ClientPlatform::Ios => 2,
        product::ClientPlatform::Android => 4,
        _ => 8,
    }
}

/// Each subscription with when it last updated and whether the core has read it, to tell when one
/// is added, updated or first read.
fn updates(state: &profiles::LibraryState) -> Vec<(String, u64, bool)> {
    state
        .list
        .profiles
        .iter()
        .map(|profile| {
            let id = profile.id.as_str().to_owned();
            (id, profile.updated_at.to_bits(), profile.unread)
        })
        .collect()
}

/// The nodes in use: what each group of the panel resolves to.
fn in_use(panel: &HomePanel) -> Vec<String> {
    let mut names = Vec::new();
    for group in &panel.groups {
        if let Some(name) = panel.resolved_name(&group.name)
            && !names.iter().any(|known| known == name)
        {
            names.push(name.to_owned());
        }
    }
    names
}

fn header<'a>(headers: &'a HashMap<String, String>, name: &str) -> Option<&'a str> {
    headers.get(name).map(String::as_str)
}

impl Placing {
    pub fn new(
        library: Arc<profiles::Library>,
        session: Arc<tunnel::Session>,
        platform: product::ClientPlatform,
        ui_languages: Vec<String>,
    ) -> Self {
        Self {
            library,
            session,
            ui_languages,
            slots: Semaphore::new(concurrency(platform)),
            flights: SyncMutex::default(),
            learned: SyncMutex::default(),
            batch: ipapi::Gate::default(),
            single: ipapi::Gate::default(),
            places: watch::Sender::new(Vec::new()),
        }
    }

    fn now(&self) -> i64 {
        self.library.dependencies().clock.now() as i64
    }

    fn lang(&self) -> &'static str {
        let settings = self.library.dependencies().settings.current();
        ipapi::lang(crate::resolve_language(&settings.language, &self.ui_languages).id())
    }

    fn pool(&self) -> HashMap<String, Pooled> {
        self.library
            .state()
            .borrow()
            .report
            .iter()
            .flat_map(|report| &report.nodes)
            .filter(|node| !node.server.is_empty())
            .map(|node| {
                let pooled = Pooled {
                    name: node.name.clone(),
                    original: node.original_name.clone(),
                    key: key(&node.kind, &node.server, node.port),
                };
                (node.name.clone(), pooled)
            })
            .collect()
    }

    /// The pool and the running WARP exit, which is asked about only when it is in use or checked.
    fn placed(&self) -> HashMap<String, Pooled> {
        let mut pool = self.pool();
        if let Some(name) = self.warp() {
            let warp = Pooled {
                name: name.clone(),
                original: name.clone(),
                key: WARP.into(),
            };
            pool.insert(name, warp);
        }
        pool
    }

    /// The name of the WARP exit in the composed config.
    fn warp(&self) -> Option<String> {
        let state = self.library.state();
        let state = state.borrow();
        let name = &state.report.as_ref()?.warp;
        (!name.is_empty()).then(|| name.clone())
    }

    /// Asks where WARP leaves right now, whenever it was last learned.
    pub async fn check_warp(&self) -> Option<(String, Trace, Option<ExitPlace>)> {
        let name = self.warp()?;
        let trace = self.trace(&name, WARP_TIMEOUT_MS).await?;
        self.learned_all(vec![(WARP.into(), name.clone(), trace.clone())])
            .await;
        let place = self.library.profiles.node_exits().place(WARP);
        Some((name, trace, place))
    }

    /// The trace through `name`: the first endpoint, the second only if that fails. A country
    /// outside the region table counts as no answer, so it is never kept.
    async fn trace(&self, name: &str, timeout_ms: u32) -> Option<Trace> {
        let _slot = self.slots.acquire().await.ok()?;
        let backend = self.library.dependencies().backend.clone();
        for url in trace::THROUGH_NODE {
            let request = Fetch {
                method: "GET".into(),
                url: url.into(),
                timeout_ms,
                max_bytes: trace::MAX_BODY as u32,
                ..Default::default()
            };
            if let Ok(reply) = backend.fetch_via(name, &request).await
                && let Some(trace) = trace::parse(reply.status, &reply.body)
                && placeable(&trace.country)
            {
                return Some(trace);
            }
        }
        None
    }

    /// The trace through a node, shared with every other caller asking for the same node while it
    /// runs.
    async fn probe(&self, node: &Pooled) -> Option<Trace> {
        let flight = {
            let mut flights = self
                .flights
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            flights.entry(node.key.clone()).or_default().clone()
        };
        let timeout_ms = if node.key == WARP {
            WARP_TIMEOUT_MS
        } else {
            let settings = self.library.dependencies().settings.current();
            settings.url_test_timeout * 1000
        };
        let result = flight
            .get_or_init(|| self.trace(&node.name, timeout_ms))
            .await
            .clone();
        let mut flights = self
            .flights
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        if flights
            .get(&node.key)
            .is_some_and(|current| Arc::ptr_eq(current, &flight))
        {
            flights.remove(&node.key);
        }
        result
    }

    async fn record(&self, learned: &[(String, String, Trace)]) {
        let at = self.now();
        let _ = self
            .library
            .profiles
            .record_exits(|exits| {
                for (key, _, trace) in learned {
                    exits.nodes.insert(
                        key.clone(),
                        Exit {
                            ip: trace.ip,
                            country: trace.country.clone(),
                            at,
                        },
                    );
                }
            })
            .await;
    }

    async fn record_cities(&self, cities: Vec<ipapi::City>, lang: &str) {
        if cities.is_empty() {
            return;
        }
        let at = self.now();
        let _ = self
            .library
            .profiles
            .record_exits(|exits| {
                for found in cities {
                    exits.cities.insert(
                        found.ip,
                        City {
                            country: found.country,
                            city: found.city,
                            lat: found.lat,
                            lon: found.lon,
                            lang: lang.into(),
                            at,
                        },
                    );
                }
            })
            .await;
    }

    /// Called as soon as a node's latency test answers: probes it if its name places it nowhere
    /// and its exit is not fresh, in the test's own slot. [`Self::settle`] records what it learned.
    pub async fn after_test(&self, name: &str) {
        let Some(node) = self.pool().remove(name) else {
            return;
        };
        if !self
            .library
            .profiles
            .node_exits()
            .wanted(&node.original, &node.key, self.now())
        {
            return;
        }
        if let Some(trace) = self.probe(&node).await {
            self.learned
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .push((node.key, node.name, trace));
        }
    }

    /// Records what the probes after a latency test learned, then asks ip-api.com for the cities of
    /// new exits.
    pub async fn settle(&self) {
        let learned = std::mem::take(
            &mut *self
                .learned
                .lock()
                .unwrap_or_else(|error| error.into_inner()),
        );
        self.learned_all(learned).await;
    }

    async fn learned_all(&self, learned: Vec<(String, String, Trace)>) {
        if learned.is_empty() {
            return;
        }
        self.record(&learned).await;
        let lang = self.lang();
        let exits = self.library.profiles.node_exits();
        let mut ips: Vec<IpAddr> = Vec::new();
        for (_, _, trace) in &learned {
            if exits.needs_city(trace.ip, lang) && !ips.contains(&trace.ip) {
                ips.push(trace.ip);
            }
        }
        let via = &learned[0].1;
        let mut cities = Vec::new();
        for chunk in ips.chunks(ipapi::BATCH_SIZE) {
            if !self.batch.open() {
                break;
            }
            let request = Fetch {
                method: "POST".into(),
                url: ipapi::batch_url(lang),
                headers: HashMap::from([("content-type".into(), "application/json".into())]),
                body: ipapi::batch_body(chunk),
                timeout_ms: 10_000,
                max_bytes: ipapi::MAX_BODY as u32,
            };
            let backend = self.library.dependencies().backend.clone();
            let Ok(reply) = backend.fetch_via(via, &request).await else {
                break;
            };
            self.batch.answered(
                reply.status,
                header(&reply.headers, "x-rl"),
                header(&reply.headers, "x-ttl"),
            );
            if reply.status == 200 {
                cities.extend(ipapi::parse_batch(&reply.body));
            }
        }
        self.record_cities(cities, lang).await;
    }

    /// After a subscription update: once no latency test runs, probes the nodes whose names place
    /// them nowhere, whose exits are not fresh and whose latest test did not fail.
    async fn after_update(self: &Arc<Self>) {
        self.session.panel.quiet().await;
        let panel = self.session.panel.subscribe().borrow().clone();
        let failed: HashSet<&str> = panel
            .groups
            .iter()
            .flat_map(|group| &group.regions)
            .flat_map(|region| &region.nodes)
            .filter(|node| node.delay_ms == Some(0))
            .map(|node| node.name.as_str())
            .collect();
        let exits = self.library.profiles.node_exits();
        let now = self.now();
        let mut wanted: BTreeMap<String, Pooled> = BTreeMap::new();
        for node in self.pool().into_values() {
            if !failed.contains(node.name.as_str()) && exits.wanted(&node.original, &node.key, now)
            {
                wanted.entry(node.key.clone()).or_insert(node);
            }
        }
        let mut pending = JoinSet::new();
        for node in wanted.into_values() {
            let placing = self.clone();
            pending.spawn(async move {
                let trace = placing.probe(&node).await?;
                Some((node.key, node.name, trace))
            });
        }
        let learned = pending.join_all().await.into_iter().flatten().collect();
        self.learned_all(learned).await;
    }

    /// When connecting or switching: probes the nodes in use whose exits were not learned in the
    /// last [`RECENT`] seconds, whatever their names say, and asks for a new exit's city through
    /// the node. WARP leaves near whatever it goes through, so it is probed each time. Returns the
    /// nodes that answered.
    async fn follow(self: &Arc<Self>, names: Vec<String>) -> Vec<String> {
        let pool = self.placed();
        let exits = self.library.profiles.node_exits();
        let now = self.now();
        let mut pending = JoinSet::new();
        let mut keys = HashSet::new();
        for node in names.iter().filter_map(|name| pool.get(name)) {
            let known = node.key != WARP && exits.within(&node.key, now, RECENT);
            if known || !keys.insert(node.key.clone()) {
                continue;
            }
            let (placing, node) = (self.clone(), node.clone());
            pending.spawn(async move {
                let trace = placing.probe(&node).await?;
                Some((node.key, node.name, trace))
            });
        }
        let learned: Vec<_> = pending.join_all().await.into_iter().flatten().collect();
        if learned.is_empty() {
            return vec![];
        }
        self.record(&learned).await;
        let lang = self.lang();
        let exits = self.library.profiles.node_exits();
        let mut cities = Vec::new();
        for (_, name, trace) in &learned {
            if !exits.needs_city(trace.ip, lang) || !self.single.open() {
                continue;
            }
            let request = Fetch {
                method: "GET".into(),
                url: ipapi::single_url(Some(trace.ip), lang),
                timeout_ms: 5_000,
                max_bytes: ipapi::MAX_BODY as u32,
                ..Default::default()
            };
            let backend = self.library.dependencies().backend.clone();
            let Ok(reply) = backend.fetch_via(name, &request).await else {
                continue;
            };
            self.single.answered(
                reply.status,
                header(&reply.headers, "x-rl"),
                header(&reply.headers, "x-ttl"),
            );
            if reply.status == 200
                && let Some(city) = ipapi::parse(&reply.body)
                && city.ip == trace.ip
            {
                cities.push(city);
            }
        }
        self.record_cities(cities, lang).await;
        learned.into_iter().map(|(_, name, _)| name).collect()
    }

    /// Follows subscription fetches and the panel: after every fetch, manual, automatic or an
    /// import, a newer region table; after a fetch or another change of the subscriptions, the
    /// subscription-time probes once the core runs, held while the OS asks to save battery or data;
    /// the nodes in use on connecting and switching.
    pub async fn run(self: Arc<Self>) {
        let mut library = self.library.state();
        let mut fetches = self.library.profiles.watch_fetches();
        let mut panel = self.session.panel.subscribe();
        let mut stamps = updates(&library.borrow_and_update());
        let mut constrained = platform::constrained::watch();
        let mut queued = false;
        let mut followed = HashSet::new();
        let loads = self.library.tunnel.watch_loads();
        let mut beneath = Default::default();
        let mut again = None;
        loop {
            let (live, names) = {
                let panel = panel.borrow_and_update();
                (panel.source == PanelSource::Kernel, in_use(&panel))
            };
            if live {
                let warp = self.warp().filter(|warp| names.contains(warp));
                if let Some(warp) = &warp {
                    // What WARP goes through may have changed with the configuration or a node in
                    // use. Its connection may outlive that, so it is asked again later too.
                    let others = names.iter().filter(|name| *name != warp).cloned();
                    let now: (u64, Vec<String>) = (*loads.borrow(), others.collect());
                    if beneath != now || again.is_none_or(|at| at <= Instant::now()) {
                        beneath = now;
                        followed.remove(warp);
                    }
                } else {
                    again = None;
                }
                let fresh: Vec<_> = names
                    .into_iter()
                    .filter(|name| followed.insert(name.clone()))
                    .collect();
                if !fresh.is_empty() {
                    let asked = warp.filter(|warp| fresh.contains(warp));
                    let answered = self.follow(fresh).await;
                    if let Some(warp) = asked {
                        let wait = if answered.contains(&warp) {
                            Duration::from_secs(RECENT as u64)
                        } else {
                            WARP_RETRY
                        };
                        again = Some(Instant::now() + wait);
                    }
                }
                if queued {
                    platform::constrained::refresh();
                    if !*constrained.borrow_and_update() {
                        queued = false;
                        self.after_update().await;
                    }
                }
            } else {
                followed.clear();
                again = None;
            }
            tokio::select! {
                changed = library.changed() => {
                    if changed.is_err() {
                        return;
                    }
                    let next = updates(&library.borrow_and_update());
                    queued |= next.iter().any(|item| !stamps.contains(item));
                    stamps = next;
                }
                changed = fetches.changed() => {
                    if changed.is_err() {
                        return;
                    }
                    let _ = self.library.profiles.refresh_region_table().await;
                    queued = true;
                }
                changed = constrained.changed() => if changed.is_err() {
                    return;
                },
                changed = panel.changed() => if changed.is_err() {
                    return;
                },
                () = sleep_until(again.unwrap_or_else(Instant::now)), if again.is_some() => {}
            }
        }
    }

    /// Where the composed config's nodes leave, by the names the core gives them.
    fn exit_places(&self) -> Vec<NodeExit> {
        let exits = self.library.profiles.node_exits();
        let mut places: Vec<NodeExit> = self
            .placed()
            .into_values()
            .filter_map(|node| {
                let place = exits.place(&node.key)?;
                Some(NodeExit {
                    name: node.name,
                    country: place.country,
                    city: place.city,
                    latitude: place.lat,
                    longitude: place.lon,
                })
            })
            .collect();
        places.sort_by(|a, b| a.name.cmp(&b.name));
        places
    }

    pub fn subscribe_places(&self) -> watch::Receiver<Vec<NodeExit>> {
        self.places.subscribe()
    }

    /// Keeps [`Self::subscribe_places`] current as exits are learned and the composed config
    /// changes.
    pub async fn publish_places(self: Arc<Self>) {
        let mut library = self.library.state();
        let mut exits = self.library.profiles.watch_node_exits();
        loop {
            let places = self.exit_places();
            self.places.send_if_modified(|current| {
                let changed = *current != places;
                *current = places;
                changed
            });
            tokio::select! {
                changed = library.changed() => if changed.is_err() {
                    return;
                },
                changed = exits.changed() => if changed.is_err() {
                    return;
                },
            }
        }
    }
}
