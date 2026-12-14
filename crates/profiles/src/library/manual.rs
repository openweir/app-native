use super::*;
use serde_json::{Value, json};

fn invalid() -> ProfileError {
    ProfileError::new(ProfileCode::InvalidConfig, "invalid manual node")
}

pub(super) fn parse(text: &str) -> Result<Vec<Value>, ProfileError> {
    let mut config: Value = serde_json::from_str(text).map_err(|_| invalid())?;
    config
        .get_mut("proxies")
        .and_then(Value::as_array_mut)
        .map(std::mem::take)
        .ok_or_else(invalid)
}

fn validate(node: &Value) -> Result<(), ProfileError> {
    let field = |key: &str| node[key].as_str().unwrap_or_default().trim();
    let kind = field("type");
    if field("name").is_empty() {
        return Err(invalid());
    }
    if !matches!(kind, "tailscale" | "zerotier" | "easytier")
        && (field("server").is_empty() || !matches!(node["port"].as_u64(), Some(1..=65535)))
    {
        return Err(invalid());
    }
    let required: &[&str] = match kind {
        "ss" if field("cipher") == "none" => &[],
        "ss" => &["cipher", "password"],
        "ssr" => &["cipher", "password", "obfs", "protocol"],
        "vmess" | "vless" => &["uuid"],
        "trojan" | "anytls" | "nowhere" | "hysteria2" => &["password"],
        "mieru" | "naive" | "shadowquic" | "trusttunnel" => &["username", "password"],
        "ssh" if field("private-key").is_empty() => &["username", "password"],
        "ssh" => &["username"],
        "wireguard" if field("ipv6").is_empty() => &["private-key", "public-key", "ip"],
        "wireguard" | "masque" => &["private-key", "public-key"],
        "openvpn" => &["ca"],
        "tailscale" => &["auth-key"],
        "zerotier" => &["network"],
        "easytier" if node["dhcp"] != true => &["network-name", "ipv4"],
        "easytier" => &["network-name"],
        "sudoku" => &["key"],
        "snell" => &["psk"],
        "tuic" if field("token").is_empty() => &["uuid", "password"],
        "tuic" | "http" | "socks5" | "gost-relay" | "hysteria" => &[],
        _ => return Err(invalid()),
    };
    let missing = |section: &str, key: &str| {
        node[section][key]
            .as_str()
            .is_none_or(|text| text.trim().is_empty())
    };
    if required.iter().any(|key| field(key).is_empty())
        || (matches!(field("plugin"), "obfs" | "shadow-tls" | "restls")
            && missing("plugin-opts", "host"))
        || (matches!(field("plugin"), "shadow-tls" | "restls")
            && missing("plugin-opts", "password"))
        || (node["ss-opts"]["enabled"] == true && missing("ss-opts", "password"))
        || (node["shadow-tls-opts"].is_object() && missing("shadow-tls-opts", "password"))
        || (kind == "easytier" && node["peers"].as_array().is_none_or(Vec::is_empty))
        || (kind == "hysteria"
            && ["up", "down"]
                .iter()
                .any(|key| node[key].as_u64().unwrap_or_default() == 0))
        || (kind == "hysteria2" && !field("obfs").is_empty() && field("obfs-password").is_empty())
        || (node["reality-opts"].is_object()
            && (field("client-fingerprint").is_empty()
                || node["reality-opts"]["public-key"]
                    .as_str()
                    .is_none_or(str::is_empty)))
    {
        return Err(invalid());
    }
    Ok(())
}

impl Profiles {
    /// Only display metadata leaves the library; credentials stay in the config.
    pub async fn manual_nodes(&self) -> Result<String, ProfileError> {
        let core = &self.core;
        let _guard = core.lock.lock().await;
        let state = core.state.borrow();
        let Some(profile) = state
            .list
            .profiles
            .iter()
            .find(|profile| profile.is_manual())
        else {
            return Ok("[]".into());
        };
        let nodes = parse(&core.store().read_config(&profile.id)?)?;
        Ok(Value::Array(nodes.iter().map(|node| json!({"name":node["name"],"protocol":node["type"],"code":crate::regions::region_of(node["name"].as_str().unwrap_or_default())})).collect()).to_string())
    }

    /// Insert, replace by original name, or remove a manual proxy.
    pub async fn change_manual_node(
        &self,
        original: Option<&str>,
        document: Option<&str>,
    ) -> Result<(), ProfileError> {
        let core = &self.core;
        let mut guard = core.lock.lock().await;
        let mut state = core.state.borrow().clone();
        let id = ProfileId::new("manual".into())?;
        let index = state
            .list
            .profiles
            .iter()
            .position(|profile| profile.id == id);
        let mut nodes = match index {
            Some(at) if state.list.profiles[at].is_manual() => {
                parse(&core.store().read_config(&id)?)?
            }
            Some(_) => return Err(invalid()),
            None => vec![],
        };
        let at = if let Some(name) = original {
            let at = nodes
                .iter()
                .position(|node| node["name"] == name)
                .ok_or_else(invalid)?;
            nodes.remove(at);
            at
        } else {
            nodes.len()
        };
        if let Some(document) = document {
            let node: Value = serde_json::from_str(document).map_err(|_| invalid())?;
            validate(&node)?;
            if nodes.iter().any(|other| other["name"] == node["name"]) {
                return Err(invalid());
            }
            nodes.insert(at, node);
        } else if original.is_none() {
            return Err(invalid());
        }
        let count = nodes.len();
        let text = json!({"proxies":nodes}).to_string();
        let Some(index) = index else {
            let mut profile = self.profile("我的节点".into(), ProfileKind::File { path: None })?;
            profile.id = id;
            profile.has_rules = Some(false);
            profile.proxy_count = Some(1);
            self.add_locked(profile, text, None).await?;
            return Ok(());
        };
        if count == 0 {
            let removed = state.list.profiles.remove(index);
            core.discard(state, &[removed], &mut guard).await?;
            return Ok(());
        }
        let profile = &mut state.list.profiles[index];
        let inspection = core.read(&state.routing, profile, &text).await?;
        profile.updated_at = core.deps.clock.now();
        profile.proxy_count = Some(count.try_into().map_err(|_| invalid())?);
        profile.unread = inspection.is_none();
        if let Some(inspection) = inspection {
            state.inspections.insert(id.clone(), inspection);
        }
        if profile.in_pool && state.routing.mode.as_deref() == Some("plan") && !profile.unread {
            let plan = core.current_plan(&state.routing)?;
            let mut config = core.plan_config(&state, &plan, Some((&id, &text)))?;
            state.report = core.check(&config).await?;
            core.reload_if_running(&mut config).await?;
        }
        core.store().write_config(&id, &text, false)?;
        core.save(state)?;
        Ok(())
    }
}
