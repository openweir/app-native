use super::*;
use serde_json::Value;
use std::collections::BTreeSet;

fn invalid() -> ProfileError {
    ProfileError::new(ProfileCode::InvalidConfig, "invalid proxy document")
}

fn parse(text: &str) -> Result<Value, ProfileError> {
    let mut document: serde_yaml_ng::Value =
        serde_yaml_ng::from_str(text).map_err(|_| invalid())?;
    document.apply_merge().map_err(|_| invalid())?;
    serde_json::to_value(document).map_err(|_| invalid())
}

fn proxies(config: &Value) -> impl Iterator<Item = (&str, &Value)> {
    let mut seen = BTreeSet::new();
    config["proxies"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(move |proxy| {
            let name = proxy["name"].as_str()?;
            (!name.is_empty() && seen.insert(name)).then_some((name, proxy))
        })
}

fn proxy<'a>(config: &'a Value, name: &str) -> Result<&'a Value, ProfileError> {
    proxies(config)
        .find(|(key, _)| *key == name)
        .map(|(_, value)| value)
        .ok_or_else(|| StoreError::UnknownProfile.into())
}

fn region(code: &str) -> String {
    if code == "ZZ" {
        String::new()
    } else {
        code.into()
    }
}

fn protocol(kind: &str) -> String {
    match kind {
        "Shadowsocks" => "ss".into(),
        "ShadowsocksR" => "ssr".into(),
        "GostRelay" => "gost-relay".into(),
        other => other.to_ascii_lowercase(),
    }
}

fn fallback(text: &str, pattern: &str) -> Result<Vec<ProfileNode>, ProfileError> {
    let filter = if pattern.is_empty() {
        None
    } else {
        Some(fancy_regex::Regex::new(pattern).map_err(|_| invalid())?)
    };
    let config = parse(text)?;
    let mut result = Vec::new();
    for (name, node) in proxies(&config) {
        let kind = node["type"].as_str().unwrap_or_default();
        if matches!(kind, "tailscale" | "zerotier" | "easytier")
            || filter
                .as_ref()
                .is_some_and(|f| f.is_match(name).unwrap_or(false))
        {
            continue;
        }
        result.push(ProfileNode {
            name: name.into(),
            protocol: kind.into(),
            region: region(crate::regions::region_of(name)),
        });
    }
    Ok(result)
}

impl Profiles {
    pub async fn nodes(&self, id: &ProfileId) -> Result<Vec<ProfileNode>, ProfileError> {
        let core = &self.core;
        let _guard = core.lock.lock().await;
        let state = core.state.borrow();
        updates::position(&state.list, id)?;
        let nodes = if let Some(inspection) = state.inspections.get(id) {
            inspection
                .nodes
                .iter()
                .filter(|node| !node.info && !node.mesh)
                .map(|node| ProfileNode {
                    name: node.name.clone(),
                    protocol: protocol(&node.kind),
                    region: region(&node.region),
                })
                .collect()
        } else {
            let text = core.store().read_config(id)?;
            fallback(&text, Core::info_filter(&state.routing))?
        };
        Ok(nodes)
    }

    pub async fn node(&self, id: &ProfileId, name: &str) -> Result<String, ProfileError> {
        let core = &self.core;
        let _guard = core.lock.lock().await;
        updates::position(&core.state.borrow().list, id)?;
        let config = parse(&core.store().read_config(id)?)?;
        Ok(proxy(&config, name)?.to_string())
    }
}

pub(super) fn count(text: &str, routing: &RoutingState) -> Option<u32> {
    fallback(text, Core::info_filter(routing))
        .ok()?
        .len()
        .try_into()
        .ok()
}
