use super::*;
mod configuration;
mod policy;
pub use policy::{DelayResult, PolicyPanel};
mod local;
mod placing;
#[cfg(test)]
mod tests;
use client::ProxyGroup;
use profiles::regions::{self, region_of};
use std::collections::{HashMap, HashSet};

/// What a composition says of the members of its groups that their names do not.
#[derive(Default)]
struct Members {
    regions: HashMap<String, String>,
    /// WARP's name, empty when no group offers it, and the groups it connects through.
    warp: String,
    warp_loops: HashSet<String>,
}

impl Members {
    fn new(regions: HashMap<String, String>, report: Option<&client::CompositionReport>) -> Self {
        Self {
            regions,
            warp: report.map(|report| report.warp.clone()).unwrap_or_default(),
            warp_loops: report
                .into_iter()
                .flat_map(|report| &report.groups)
                .filter(|group| group.warp == client::WarpMembership::Loop)
                .map(|group| group.name.clone())
                .collect(),
        }
    }
}

pub(super) fn delay_test(settings: &store::Settings) -> client::DelayTest {
    match settings.delay_test.as_str() {
        "tcp" => client::DelayTest::Tcp,
        "icmp" => client::DelayTest::Icmp,
        _ => client::DelayTest::Connect,
    }
}

/// The kinds of group that pick a member by themselves.
const AUTOMATIC: [&str; 3] = ["URLTest", "Fallback", "LoadBalance"];

/// The member a group uses. An automatic group the kernel has not measured yet uses its first.
fn current(group: &ProxyGroup) -> &str {
    match group.proxies.first() {
        Some(first)
            if group.now.is_empty() && matches!(group.kind.as_str(), "URLTest" | "Fallback") =>
        {
            &first.name
        }
        _ => &group.now,
    }
}

/// The groups global mode shows: GLOBAL, the automatic groups it holds, and every group they
/// pass through on the way to a node.
fn in_global(groups: &[ProxyGroup]) -> Vec<&str> {
    let named = |name: &str| groups.iter().find(|group| group.name == name);
    let held = |name: &str| {
        named("GLOBAL").is_some_and(|global| global.proxies.iter().any(|proxy| proxy.name == name))
    };
    let mut kept: Vec<&str> = Vec::new();
    for start in groups.iter().filter(|group| {
        group.name == "GLOBAL" || (AUTOMATIC.contains(&group.kind.as_str()) && held(&group.name))
    }) {
        let mut at = Some(start);
        for _ in 0..8 {
            let Some(group) = at.filter(|group| !kept.contains(&group.name.as_str())) else {
                break;
            };
            kept.push(&group.name);
            at = named(current(group));
        }
    }
    kept
}

fn group_view(group: &ProxyGroup, test: client::DelayTest, members: &Members) -> Group {
    let now = current(group);
    let mut by_region: Vec<Region> = Vec::new();
    let mut others = Vec::new();
    let mut auto_member = None;
    let mut warp = members
        .warp_loops
        .contains(&group.name)
        .then(|| WarpMember {
            name: members.warp.clone(),
            delay_ms: None,
            available: false,
        });
    for proxy in &group.proxies {
        if !members.warp.is_empty() && proxy.name == members.warp {
            warp = Some(WarpMember {
                name: proxy.name.clone(),
                delay_ms: proxy.delay(test),
                available: true,
            });
            continue;
        }
        match proxy.kind.as_str() {
            "URLTest" | "Fallback" | "LoadBalance" if auto_member.is_none() => {
                auto_member = Some(proxy.name.clone())
            }
            "Selector" | "URLTest" | "Fallback" | "LoadBalance" | "Direct" | "Reject" => {
                others.push(proxy.name.clone())
            }
            _ => {
                let code = members
                    .regions
                    .get(&proxy.name)
                    .cloned()
                    .unwrap_or_else(|| region_of(&proxy.name));
                let node = Node {
                    name: proxy.name.clone(),
                    kind: proxy.kind.clone(),
                    delay_ms: proxy.delay(test),
                    tested_at: None,
                    selected: proxy.name == now,
                };
                match by_region.iter_mut().find(|region| region.code == code) {
                    Some(region) => region.nodes.push(node),
                    None => by_region.push(Region {
                        code,
                        nodes: vec![node],
                    }),
                }
            }
        }
    }
    let (other, mut regions): (Vec<Region>, Vec<Region>) = by_region
        .into_iter()
        .partition(|region| region.code == regions::OTHER);
    regions.extend(other);
    Group {
        name: group.name.clone(),
        kind: group.kind.clone(),
        now: now.to_owned(),
        selectable: group.selectable(),
        follow: None,
        applying: false,
        auto_member,
        warp,
        regions,
        others,
    }
}

fn sort_by_delay(panel: &mut HomePanel) {
    for region in panel.groups.iter_mut().flat_map(|group| &mut group.regions) {
        region
            .nodes
            .sort_by_key(|node| node.delay_ms.filter(|ms| *ms > 0).unwrap_or(u32::MAX));
    }
}

#[cfg(test)]
fn panel(mode: Mode, groups: &[ProxyGroup], test: client::DelayTest) -> HomePanel {
    let mut panel = project(mode, groups, test, PanelSource::Kernel, &Members::default());
    sort_by_delay(&mut panel);
    panel
}

fn project(
    mode: Mode,
    groups: &[ProxyGroup],
    test: client::DelayTest,
    source: PanelSource,
    members: &Members,
) -> HomePanel {
    let global = in_global(groups);
    let mut groups: Vec<_> = groups
        .iter()
        .filter(|group| match mode {
            Mode::Rule => group.name != "GLOBAL",
            Mode::Global => global.contains(&group.name.as_str()),
            Mode::Direct => false,
        })
        .map(|group| group_view(group, test, members))
        .collect();
    groups.sort_by_key(|group| group.name != "GLOBAL");
    HomePanel {
        mode,
        groups,
        source,
    }
}

impl HomePanel {
    pub fn resolved_name(&self, name: &str) -> Option<&str> {
        let mut group = self.groups.iter().find(|group| group.name == name)?;
        for _ in 0..8 {
            if let Some(next) = self.groups.iter().find(|next| next.name == group.now) {
                group = next;
            } else {
                return group.contains(&group.now).then_some(&group.now);
            }
        }
        None
    }

    pub fn filtered(&self, query: &str, region: &str) -> Self {
        let mut panel = self.clone();
        let query = query.trim().to_lowercase();
        panel.groups.retain_mut(|group| {
            let all = group.name.to_lowercase().contains(&query);
            let matches = |name: &str| all || name.to_lowercase().contains(&query);
            group.regions.retain_mut(|row| {
                row.nodes.retain(|node| matches(&node.name));
                (region.is_empty() || region == row.code) && !row.nodes.is_empty()
            });
            group
                .others
                .retain(|name| region.is_empty() && matches(name));
            group.auto_member = group
                .auto_member
                .take()
                .filter(|name| region.is_empty() && matches(name));
            group.warp = group
                .warp
                .take()
                .filter(|warp| region.is_empty() && matches(&warp.name));
            !group.regions.is_empty()
                || !group.others.is_empty()
                || group.warp.is_some()
                || group.auto_member.is_some()
                || (all && region.is_empty())
        });
        panel
    }
}

impl Group {
    fn contains(&self, name: &str) -> bool {
        self.auto_member.as_deref() == Some(name)
            || self
                .warp
                .as_ref()
                .is_some_and(|warp| warp.available && warp.name == name)
            || self.others.iter().any(|other| other == name)
            || self
                .regions
                .iter()
                .flat_map(|region| &region.nodes)
                .any(|node| node.name == name)
    }
}

pub struct HomeService {
    local: Arc<net::place::LocalPlace>,
    network: watch::Sender<()>,
    tunnel: TunnelService,
    flags: Arc<net::flags::FlagCache>,
    placing: Arc<placing::Placing>,
}

impl HomeService {
    pub(super) fn new(tunnel: TunnelService) -> Self {
        let flags = Arc::new(net::flags::FlagCache::new(
            tunnel._shared.config.data_dir.join("flags"),
            net::HttpClient::new(),
        ));
        let local = Arc::new(net::place::LocalPlace::new(tunnel._shared.config.platform));
        let (network, changes) = watch::channel(());
        let shared = &tunnel._shared;
        let placing = Arc::new(placing::Placing::new(
            shared._library.clone(),
            tunnel.session.clone(),
            shared.config.platform,
            shared.config.ui_languages.clone(),
        ));
        tunnel.session.panel.attach(placing.clone());
        shared.handle.spawn(placing.clone().publish_places());
        if !cfg!(test) {
            shared.handle.spawn(local::monitor(
                tunnel.session.clone(),
                local.clone(),
                changes,
                shared._library.clone(),
                shared.config.ui_languages.clone(),
            ));
            shared.handle.spawn(placing.clone().run());
        }
        Self {
            tunnel,
            flags,
            local,
            network,
            placing,
        }
    }

    pub fn panel(&self) -> watch::Receiver<HomePanel> {
        self.tunnel.session.panel.subscribe()
    }

    pub fn delay_progress(&self) -> watch::Receiver<DelayProgress> {
        self.tunnel.session.panel.progress()
    }

    pub async fn select_proxy(&self, group: String, proxy: String) -> Result<(), AppError> {
        let shared = &self.tunnel._shared;
        let session = self.tunnel.session.clone();
        shared
            .run(async move { session.panel.select(&group, &proxy).await })
            .await
    }

    pub async fn test_delays(&self, group: Option<String>) -> Result<DelayResult, AppError> {
        self.measure(group, None).await
    }

    pub async fn choose_region(&self, group: String, region: String) -> Result<(), AppError> {
        let session = self.tunnel.session.clone();
        self.tunnel
            ._shared
            .run(async move { session.panel.choose_region(&group, &region).await })
            .await
    }

    pub async fn test_nodes(&self, names: Vec<String>) -> Result<DelayResult, AppError> {
        self.measure(None, Some(names)).await
    }

    async fn measure(
        &self,
        group: Option<String>,
        names: Option<Vec<String>>,
    ) -> Result<DelayResult, AppError> {
        let shared = &self.tunnel._shared;
        let session = self.tunnel.session.clone();
        shared
            .run(async move { session.panel.measure(group, names).await })
            .await
    }

    /// Where traffic through the running WARP exit leaves, and how long a request takes.
    pub async fn check_warp(&self) -> Result<WarpCheck, AppError> {
        let shared = &self.tunnel._shared;
        let library = shared._library.clone();
        let placing = self.placing.clone();
        shared
            .run(async move {
                let (warp, trace, place) = placing.check_warp().await.ok_or_else(|| {
                    AppError::new("warp_unreachable", "No answer through WARP", true)
                })?;
                let deps = library.dependencies();
                let delay_ms = deps
                    .backend
                    .test_delay(
                        &warp,
                        client::DelayTest::Connect,
                        &deps.settings.current().url_test_url,
                        placing::WARP_TIMEOUT_MS,
                    )
                    .await
                    .ok()
                    .filter(|ms| *ms > 0);
                Ok(WarpCheck {
                    ip: trace.ip.to_string(),
                    country: trace.country,
                    city: place.and_then(|place| place.city),
                    delay_ms,
                })
            })
            .await
    }

    /// Where each node of the composed config leaves, by the name the core gives it, for the nodes
    /// whose exits have been learned.
    pub fn watch_exit_places(&self) -> watch::Receiver<Vec<NodeExit>> {
        self.placing.subscribe_places()
    }

    pub fn regions(&self) -> Vec<RegionInfo> {
        let shared = &self.tunnel._shared;
        let tag = crate::resolve_language(
            &shared._settings.current().language,
            &shared.config.ui_languages,
        )
        .id();
        let table = regions::current();
        table
            .codes()
            .filter_map(|code| table.get(code))
            .map(|region| RegionInfo {
                code: region.code.clone(),
                name: region.name(tag).into(),
                lon: region.lon,
                lat: region.lat,
            })
            .collect()
    }

    /// A region's flag as an image source, downloaded once and then read from disk.
    pub async fn flag(&self, code: String) -> Result<Option<String>, AppError> {
        let flags = self.flags.clone();
        self.tunnel
            ._shared
            .run(async move { Ok(flags.image(&code).await) })
            .await
    }
}
