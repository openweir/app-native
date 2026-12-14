use super::*;
mod local;
#[cfg(test)]
mod tests;
use client::ProxyGroup;
use profiles::regions::{CODES, place, region_of};
use std::collections::HashMap;

pub(super) fn delay_test(settings: &store::Settings) -> client::DelayTest {
    if settings.delay_test == "tcp" {
        client::DelayTest::Tcp
    } else {
        client::DelayTest::Http
    }
}

fn group_view(group: &ProxyGroup, test: client::DelayTest) -> Group {
    let mut by_region: HashMap<&str, Vec<Node>> = HashMap::new();
    let mut others = Vec::new();
    let mut auto_member = None;
    for proxy in &group.proxies {
        match proxy.kind.as_str() {
            "URLTest" | "Fallback" | "LoadBalance" if auto_member.is_none() => {
                auto_member = Some(proxy.name.clone())
            }
            "Selector" | "URLTest" | "Fallback" | "LoadBalance" | "Direct" | "Reject" => {
                others.push(proxy.name.clone())
            }
            _ => by_region
                .entry(region_of(&proxy.name))
                .or_default()
                .push(Node {
                    name: proxy.name.clone(),
                    kind: proxy.kind.clone(),
                    delay_ms: proxy.delay(test),
                    selected: proxy.name == group.now,
                }),
        }
    }
    let regions = CODES
        .iter()
        .filter_map(|&code| {
            by_region.remove(code).map(|nodes| Region {
                code: code.into(),
                nodes,
            })
        })
        .collect();
    Group {
        name: group.name.clone(),
        kind: group.kind.clone(),
        now: group.now.clone(),
        selectable: group.selectable(),
        auto_member,
        regions,
        others,
    }
}

pub(super) fn panel(mode: Mode, groups: &[ProxyGroup], test: client::DelayTest) -> HomePanel {
    let groups = groups
        .iter()
        .filter(|group| match mode {
            Mode::Rule => group.name != "GLOBAL",
            Mode::Global => group.name == "GLOBAL",
            Mode::Direct => false,
        })
        .map(|group| group_view(group, test))
        .collect();
    HomePanel { mode, groups }
}

impl HomePanel {
    /// Follow the current choices without changing the selected member in each group.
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

    /// Filter a snapshot without changing selection or the backing watch stream.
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
            !group.regions.is_empty()
                || !group.others.is_empty()
                || group.auto_member.is_some()
                || (all && region.is_empty())
        });
        panel
    }
}

impl Group {
    fn contains(&self, name: &str) -> bool {
        self.auto_member.as_deref() == Some(name)
            || self.others.iter().any(|other| other == name)
            || self
                .regions
                .iter()
                .flat_map(|region| &region.nodes)
                .any(|node| node.name == name)
    }
}

/// Mode-specific proxy choices and region artwork.
pub struct HomeService {
    local: Arc<net::place::LocalPlace>,
    network: watch::Sender<()>,
    tunnel: TunnelService,
    flags: Arc<net::flags::FlagCache>,
}

impl HomeService {
    pub(super) fn new(tunnel: TunnelService) -> Self {
        let flags = Arc::new(net::flags::FlagCache::new(
            tunnel._shared.config.data_dir.join("flags"),
            net::HttpClient::new(),
        ));
        let local = Arc::new(net::place::LocalPlace::new(tunnel._shared.config.platform));
        let (network, changes) = watch::channel(());
        if !cfg!(test) {
            tunnel._shared.handle.spawn(local::monitor(
                tunnel.session.clone(),
                local.clone(),
                changes,
            ));
        }
        Self {
            tunnel,
            flags,
            local,
            network,
        }
    }

    /// Watch current proxy groups.
    pub fn panel(&self) -> watch::Receiver<HomePanel> {
        self.tunnel.session.panel.subscribe()
    }

    /// Select a member of a manual group.
    pub async fn select_proxy(&self, group: String, proxy: String) -> Result<(), AppError> {
        let shared = &self.tunnel._shared;
        let session = self.tunnel.session.clone();
        let backend = shared.backend.clone();
        shared
            .run(async move {
                if !session.panel.borrow().groups.iter().any(|item| {
                    item.name == group
                        && item.selectable
                        && item.now != proxy
                        && item.contains(&proxy)
                }) {
                    return Ok(());
                }
                backend.select_proxy(&group, &proxy).await?;
                session.refresh().await
            })
            .await
    }

    /// Measure delays for one group or all groups.
    pub async fn test_delays(&self, group: Option<String>) -> Result<(), AppError> {
        let shared = &self.tunnel._shared;
        let session = self.tunnel.session.clone();
        let backend = shared.backend.clone();
        let test = delay_test(&shared._settings.current());
        shared
            .run(async move {
                let names: Vec<_> = session
                    .panel
                    .borrow()
                    .groups
                    .iter()
                    .filter(|item| group.as_ref().is_none_or(|name| name == &item.name))
                    .map(|item| item.name.clone())
                    .collect();
                if names.is_empty() {
                    return Ok(());
                }
                for name in names {
                    backend.health_check(&name, test).await?;
                }
                session.refresh().await
            })
            .await
    }

    /// List localized map regions.
    pub fn regions(&self) -> Vec<RegionInfo> {
        let shared = &self.tunnel._shared;
        let zh = match shared._settings.current().language.as_str() {
            "zh" => true,
            "system" => shared.config.ui_languages.first().is_some_and(|tag| {
                tag.split(['-', '_'])
                    .next()
                    .is_some_and(|part| part.eq_ignore_ascii_case("zh"))
            }),
            _ => false,
        };
        CODES
            .iter()
            .filter_map(|&code| {
                let (lon, lat) = place(code)?;
                let (en, chinese) = match code {
                    "HK" => ("Hong Kong", "香港"),
                    "TW" => ("Taiwan", "台湾"),
                    "MO" => ("Macao", "澳门"),
                    "JP" => ("Japan", "日本"),
                    "KR" => ("South Korea", "韩国"),
                    "SG" => ("Singapore", "新加坡"),
                    "US" => ("United States", "美国"),
                    "CA" => ("Canada", "加拿大"),
                    "GB" => ("United Kingdom", "英国"),
                    "FR" => ("France", "法国"),
                    "DE" => ("Germany", "德国"),
                    "NL" => ("Netherlands", "荷兰"),
                    "RU" => ("Russia", "俄罗斯"),
                    "TR" => ("Turkey", "土耳其"),
                    "ID" => ("Indonesia", "印度尼西亚"),
                    "IN" => ("India", "印度"),
                    "TH" => ("Thailand", "泰国"),
                    "VN" => ("Vietnam", "越南"),
                    "MY" => ("Malaysia", "马来西亚"),
                    "PH" => ("Philippines", "菲律宾"),
                    "AU" => ("Australia", "澳大利亚"),
                    "AR" => ("Argentina", "阿根廷"),
                    "BR" => ("Brazil", "巴西"),
                    "AE" => ("United Arab Emirates", "阿联酋"),
                    "CN" => ("China", "中国"),
                    _ => (code, code),
                };
                Some(RegionInfo {
                    code: code.into(),
                    name: if zh { chinese } else { en }.into(),
                    lon,
                    lat,
                })
            })
            .collect()
    }

    /// Resolve a cached flag path if available.
    pub async fn flag_path(&self, code: String) -> Result<Option<String>, AppError> {
        let flags = self.flags.clone();
        self.tunnel
            ._shared
            .run(async move {
                Ok(flags
                    .get(&code)
                    .await
                    .and_then(|path| path.into_os_string().into_string().ok()))
            })
            .await
    }
}
