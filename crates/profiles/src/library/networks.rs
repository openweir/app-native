use super::*;
use client::{
    EasyTierSettings, Egress, MeshNetwork, MeshSettings, TailscaleSettings, VpnGateServer,
    WarpAccount, WarpProtocol, ZeroTierSettings,
};
use serde::Deserialize;
use serde_json::json;
use store::secrets::CredentialError;

const ACCOUNT: &str = "exits.warp.account";
/// Kept from asking the service to give the account another key until its answer is saved: the
/// service may have taken the key even if no answer came.
const REKEYING: &str = "exits.warp.rekeying";

#[derive(Default)]
pub(super) struct Exits {
    registration: Mutex<()>,
    servers: std::sync::RwLock<Vec<VpnGateServer>>,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Document {
    networks: Vec<Network>,
    warp: Option<Warp>,
    gate: Option<Gate>,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Network {
    enabled: bool,
    id: String,
    kind: String,
    name: String,
    device: String,
    login: String,
    control: String,
    network: String,
    peers: String,
    via: String,
    tailscale: Options,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Options {
    accept_routes: Option<bool>,
    exit_node: String,
    always_derp: bool,
    low_power: Option<bool>,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Warp {
    enabled: bool,
    via: String,
    protocol: String,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Gate {
    enabled: bool,
    via: String,
    countries: Vec<String>,
    count: Option<usize>,
    assign: String,
}

fn protocol(value: &str) -> Result<WarpProtocol, ProfileError> {
    match value {
        "" | "masque-h2" => Ok(WarpProtocol::MasqueH2),
        "masque-h3" => Ok(WarpProtocol::MasqueH3),
        "wireguard" => Ok(WarpProtocol::Wireguard),
        _ => Err(ProfileError::new(
            ProfileCode::InvalidConfig,
            "unknown WARP protocol",
        )),
    }
}

/// The group WARP goes through, Auto when the plan no longer has it. The clients before WARP was a
/// member of the groups all saved "Proxy", the main group; its ID is a choice.
fn warp_via(plan: &Plan, name: &str) -> String {
    match name {
        "" | "🚀 Proxy" | "Proxy" => "auto".into(),
        _ if name.starts_with("region:") && name != "region:*" => name.into(),
        _ => group_id(plan, name).unwrap_or_else(|| "auto".into()),
    }
}

fn group_id(plan: &Plan, name: &str) -> Option<String> {
    let mut groups = plan.groups.iter();
    let named = groups.clone().find(|group| group.name == name);
    let group = named.or_else(|| groups.find(|group| group.id == name))?;
    Some(group.id.clone())
}

/// The group an exit or network goes through: the plan's group of that name or id, a region's, or
/// the proxy group when the plan no longer has it.
fn via(plan: &Plan, name: &str) -> String {
    match name {
        "" | "🚀 Proxy" | "Proxy" | "节点选择" => "proxy".into(),
        "♻️ Auto" | "Auto" | "自动选择" => "auto".into(),
        _ if name.starts_with("region:") && name != "region:*" => name.into(),
        _ => group_id(plan, name).unwrap_or_else(|| "proxy".into()),
    }
}

fn credentials(error: CredentialError) -> ProfileError {
    ProfileError::new(ProfileCode::CredentialsUnavailable, error.code())
}

fn selected(servers: &[VpnGateServer], countries: &[String], count: usize) -> Vec<VpnGateServer> {
    servers
        .iter()
        .filter(|server| {
            countries.is_empty()
                || countries
                    .iter()
                    .any(|code| code.eq_ignore_ascii_case(&server.country))
        })
        .take(count.clamp(1, 10))
        .cloned()
        .collect()
}

impl Core {
    fn account(&self) -> Result<Option<WarpAccount>, ProfileError> {
        self.deps
            .credentials
            .read(ACCOUNT)
            .map_err(credentials)?
            .map(|secret| {
                serde_json::from_str(secret.expose()).map_err(|_| {
                    ProfileError::new(
                        ProfileCode::CredentialsUnavailable,
                        "invalid WARP credential",
                    )
                })
            })
            .transpose()
    }

    fn running_group(
        &self,
        name: &str,
        via: fn(&Plan, &str) -> String,
    ) -> Result<String, ProfileError> {
        let state = self.state.borrow();
        if state.routing.mode.as_deref() != Some("plan") {
            return Ok(name.into());
        }
        let plan = self.current_plan(&state.routing)?;
        let mut id = via(&plan, name);
        let keys = GroupKeys::of(state.report.as_ref());
        // A region is a group only while it has nodes.
        if id.starts_with("region:") && keys.name(&id) == id {
            id = via(&plan, "");
        }
        if keys.name(&id) != id {
            return Ok(keys.name(&id).into());
        }
        let named = plan
            .groups
            .iter()
            .find(|group| group.id == id && !group.name.is_empty());
        Ok(match (named, id.as_str()) {
            (Some(group), _) => group.name.clone(),
            (None, "proxy" | "auto") => plans::builtin_name((self.deps.plan_locale)(), &id),
            (None, _) => name.into(),
        })
    }

    pub(super) fn networks(
        &self,
        plan: &Plan,
    ) -> Result<(Plan, Vec<MeshNetwork>, Egress), ProfileError> {
        let doc: Document = serde_json::from_str(&self.deps.settings.current().network_settings)
            .map_err(|_| {
                ProfileError::new(ProfileCode::InvalidConfig, "invalid network settings")
            })?;
        let mut mesh = Vec::new();
        for item in doc.networks.into_iter().filter(|item| item.enabled) {
            if cfg!(target_os = "ios") && item.kind != "tailscale" {
                continue;
            }
            let secret = || {
                self.deps
                    .credentials
                    .read(&format!("settings.network.{}.secret", item.id))
                    .map_err(credentials)
                    .map(|value| {
                        value
                            .map(|value| value.expose().to_owned())
                            .unwrap_or_default()
                    })
            };
            let settings = match item.kind.as_str() {
                "tailscale" => MeshSettings::Tailscale(TailscaleSettings {
                    hostname: item.device,
                    control_url: item.control,
                    auth_key: if item.login == "browser" {
                        String::new()
                    } else {
                        secret()?
                    },
                    accept_routes: item.tailscale.accept_routes.unwrap_or(true),
                    low_power: item.tailscale.low_power.unwrap_or(true),
                    exit_node: item.tailscale.exit_node,
                    always_derp: item.tailscale.always_derp,
                }),
                "zerotier" => MeshSettings::ZeroTier(ZeroTierSettings {
                    network: item.network,
                    identity_secret: String::new(),
                }),
                "easytier" => MeshSettings::EasyTier(EasyTierSettings {
                    network_name: item.network,
                    network_secret: secret()?,
                    hostname: item.device,
                    ipv4: String::new(),
                    peers: item
                        .peers
                        .split(',')
                        .map(str::trim)
                        .filter(|peer| !peer.is_empty())
                        .map(String::from)
                        .collect(),
                }),
                _ => continue,
            };
            mesh.push(MeshNetwork {
                id: item.id,
                name: item.name,
                settings,
                via: if matches!(item.via.as_str(), "" | "DIRECT") {
                    String::new()
                } else {
                    via(plan, &item.via)
                },
            });
        }
        let mut plan = plan.clone();
        let mut egress = Egress {
            warp: None,
            vpngate: vec![],
        };
        if let Some(warp) = doc.warp {
            plan.egress["warp"] = json!({"enabled":warp.enabled,"via":warp_via(&plan,&warp.via)});
            if warp.enabled {
                protocol(&warp.protocol)?;
                // An account for another protocol serves until this one's is registered.
                egress.warp = self.account()?;
            }
        }
        if let Some(gate) = doc.gate {
            let count = gate.count.unwrap_or(5).clamp(1, 10);
            let enabled = gate.enabled && !cfg!(target_os = "ios");
            plan.egress["vpngate"] = json!({"enabled":enabled,"via":via(&plan,&gate.via),"count":count,"countries":gate.countries,"mode":if gate.assign=="rotate" {"single"} else {"per-site"}});
            if enabled {
                egress.vpngate =
                    selected(&self.exits.servers.read().unwrap(), &gate.countries, count);
            }
        }
        Ok((plan, mesh, egress))
    }
}

impl Tunnel {
    pub async fn register_warp(
        &self,
        via: &str,
        transport: &str,
        reset: bool,
    ) -> Result<(String, i64), ProfileError> {
        let core = &self.core;
        let _guard = core.exits.registration.lock().await;
        let wanted = protocol(transport)?;
        let vault = &core.deps.credentials;
        let old = core.account()?;
        if !reset
            && let Some(account) = &old
            && account.protocol == wanted
            && vault.read(REKEYING).map_err(credentials)?.is_none()
        {
            return Ok((account.device_id.clone(), account.registered_at_unix_ms));
        }
        let old = old.filter(|_| !reset);
        let backend = core.deps.backend.exits().ok_or_else(exits_unavailable)?;
        let group = core.running_group(via, warp_via)?;
        if old.is_some() {
            vault.write(REKEYING, "1").map_err(credentials)?;
        }
        let account = backend.register_warp(&group, wanted, old.as_ref()).await?;
        vault
            .write(
                ACCOUNT,
                &serde_json::to_string(&account).expect("serializable WARP account"),
            )
            .map_err(credentials)?;
        vault.delete(REKEYING).map_err(credentials)?;
        Ok((account.device_id, account.registered_at_unix_ms))
    }

    pub async fn forget_exits(&self) -> Result<(), ProfileError> {
        let _guard = self.core.exits.registration.lock().await;
        self.core.exits.servers.write().unwrap().clear();
        let vault = &self.core.deps.credentials;
        vault.delete(REKEYING).map_err(credentials)?;
        vault.delete(ACCOUNT).map_err(credentials)
    }

    pub async fn list_vpn_gate(
        &self,
        via: &str,
        countries: &[String],
        count: usize,
    ) -> Result<Vec<(String, String, u32)>, ProfileError> {
        let core = &self.core;
        let backend = core.deps.backend.exits().ok_or_else(exits_unavailable)?;
        let group = core.running_group(via, self::via)?;
        let servers = backend.list_vpn_gate(&group).await?;
        let list = selected(&servers, countries, count)
            .into_iter()
            .map(|server| (server.host_name, server.country, server.ping_ms))
            .collect();
        *core.exits.servers.write().unwrap() = servers;
        Ok(list)
    }
}

fn exits_unavailable() -> ProfileError {
    ProfileError::new(ProfileCode::UnsupportedMethod, "exit calls unavailable")
}

#[cfg(test)]
mod tests {
    use super::*;
    use store::PlanGroup;

    fn plan() -> Plan {
        let group = |id: &str, name: &str| PlanGroup {
            id: id.into(),
            kind: "custom".into(),
            group_type: "select".into(),
            name: name.into(),
            conditions: json!({}),
            options: json!({}),
            hidden: false,
        };
        Plan {
            id: "default".into(),
            name: "Default".into(),
            fallback: "proxy".into(),
            groups: vec![group("proxy", "Proxy"), group("ai", "AI Suite")],
            rules: vec![],
            egress: json!({}),
            source_id: None,
            rule_providers: Default::default(),
            icon: None,
        }
    }

    #[test]
    fn an_exit_through_a_group_the_plan_lost_goes_through_the_proxy_group() {
        let plan = plan();
        assert_eq!(via(&plan, "AI Suite"), "ai");
        assert_eq!(via(&plan, "ai"), "ai");
        assert_eq!(via(&plan, "region:JP"), "region:JP");
        assert_eq!(via(&plan, "🤖 AI Suite"), "proxy");
        assert_eq!(via(&plan, "region:*"), "proxy");
    }

    #[test]
    fn warp_goes_through_auto_unless_another_group_was_chosen() {
        let plan = plan();
        for (saved, expected) in [
            ("", "auto"),
            ("Proxy", "auto"),
            ("🚀 Proxy", "auto"),
            ("节点选择", "auto"),
            ("Auto", "auto"),
            ("proxy", "proxy"),
            ("AI Suite", "ai"),
            ("🤖 AI Suite", "auto"),
            ("region:JP", "region:JP"),
            ("region:*", "auto"),
        ] {
            assert_eq!(warp_via(&plan, saved), expected, "{saved}");
        }
        let mut named = plan;
        named.groups[1].name = "节点选择".into();
        assert_eq!(warp_via(&named, "节点选择"), "ai");
        for (id, name) in [("custom:proxy", "proxy"), ("custom:auto", "auto")] {
            named.groups[1].id = id.into();
            named.groups[1].name = name.into();
            assert_eq!(warp_via(&named, name), id);
        }
    }
}
