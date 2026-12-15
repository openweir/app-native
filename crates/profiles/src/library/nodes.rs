use super::*;
use serde_json::Value;
use std::{borrow::Cow, collections::BTreeSet};
use store::NodeEdits;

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

pub(super) fn apply<'a>(text: &'a str, edits: &NodeEdits) -> Result<Cow<'a, str>, ProfileError> {
    if edits.proxies.is_empty() {
        return Ok(Cow::Borrowed(text));
    }
    let mut config = parse(text)?;
    let mut replaced = BTreeSet::new();
    if let Some(nodes) = config["proxies"].as_array_mut() {
        for node in nodes {
            if let Some(name) = node["name"].as_str()
                && let Some((key, document)) = edits.proxies.get_key_value(name)
                && replaced.insert(key)
            {
                *node = document.clone();
            }
        }
    }
    Ok(Cow::Owned(config.to_string()))
}

pub(super) fn prune(edits: &mut NodeEdits, text: &str) -> Result<(), ProfileError> {
    let before = edits.proxies.len();
    if before > 0 {
        let config = parse(text)?;
        let names: BTreeSet<_> = proxies(&config).map(|(name, _)| name).collect();
        edits
            .proxies
            .retain(|name, _| names.contains(name.as_str()));
    }
    let dropped = before - edits.proxies.len();
    edits.dropped = (dropped > 0).then_some(dropped as u32);
    Ok(())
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
            edited: false,
        });
    }
    Ok(result)
}

impl Core {
    pub(super) fn effective_text(&self, id: &ProfileId) -> Result<String, ProfileError> {
        let text = self.store().read_config(id)?;
        let edits = self.store().node_edits(id)?;
        if edits.proxies.is_empty() {
            return Ok(text);
        }
        Ok(apply(&text, &edits)?.into_owned())
    }
}

impl Profiles {
    pub async fn nodes(&self, id: &ProfileId) -> Result<Vec<ProfileNode>, ProfileError> {
        let core = &self.core;
        let _guard = core.lock.lock().await;
        let state = core.state.borrow();
        updates::position(&state.list, id)?;
        let edits = core.store().node_edits(id)?;
        let mut nodes = if let Some(inspection) = state.inspections.get(id) {
            inspection
                .nodes
                .iter()
                .filter(|node| !node.info && !node.mesh)
                .map(|node| ProfileNode {
                    name: node.name.clone(),
                    protocol: protocol(&node.kind),
                    region: region(&node.region),
                    edited: false,
                })
                .collect()
        } else {
            let text = core.store().read_config(id)?;
            fallback(&apply(&text, &edits)?, Core::info_filter(&state.routing))?
        };
        for node in &mut nodes {
            if let Some(document) = edits.proxies.get(&node.name) {
                node.edited = true;
                node.protocol = document["type"].as_str().unwrap_or_default().into();
            }
        }
        Ok(nodes)
    }

    pub async fn node(&self, id: &ProfileId, name: &str) -> Result<String, ProfileError> {
        let core = &self.core;
        let _guard = core.lock.lock().await;
        updates::position(&core.state.borrow().list, id)?;
        let config = parse(&core.store().read_config(id)?)?;
        let original = proxy(&config, name)?;
        let edits = core.store().node_edits(id)?;
        Ok(edits.proxies.get(name).unwrap_or(original).to_string())
    }

    pub async fn edit_node(
        &self,
        id: &ProfileId,
        name: &str,
        document: &str,
    ) -> Result<(), ProfileError> {
        let node: Value = serde_json::from_str(document).map_err(|_| invalid())?;
        manual::validate(&node)?;
        if node["name"] != name {
            return Err(invalid());
        }
        self.change_node(id, name, Some(node)).await
    }

    pub async fn restore_node(&self, id: &ProfileId, name: &str) -> Result<(), ProfileError> {
        self.change_node(id, name, None).await
    }

    async fn change_node(
        &self,
        id: &ProfileId,
        name: &str,
        document: Option<Value>,
    ) -> Result<(), ProfileError> {
        let core = &self.core;
        let _guard = core.lock.lock().await;
        let mut state = core.state.borrow().clone();
        let index = updates::position(&state.list, id)?;
        let profile = &mut state.list.profiles[index];
        if profile.is_manual() && document.is_some() {
            return Err(invalid());
        }
        let text = core.store().read_config(id)?;
        proxy(&parse(&text)?, name)?;
        let mut edits = core.store().node_edits(id)?;
        if let Some(document) = document {
            edits.proxies.insert(name.into(), document);
        } else if edits.proxies.remove(name).is_none() {
            return Ok(());
        }
        let text = apply(&text, &edits)?;
        let inspection = core.read(&state.routing, profile, &text).await?;
        profile.proxy_count = Some(match &inspection {
            Some(read) => read.node_count(),
            None => fallback(&text, Core::info_filter(&state.routing))?.len(),
        } as u32);
        let pooled = profile.in_pool && !profile.unread && inspection.is_some();
        if let Some(inspection) = inspection {
            state.inspections.insert(id.clone(), inspection);
        } else {
            state.inspections.remove(id);
        }
        if pooled {
            let plan = core.current_plan(&state.routing)?;
            let mut config = core.plan_config(&state, &plan, Some((id, &text)))?;
            state.report = core.check(&config).await?;
            if core.reload_if_running(&mut config).await? {
                state.report = core.state.borrow().report.clone();
            }
        }
        core.store().write_node_edits(id, &edits)?;
        state.list.profiles[index].has_override = !edits.proxies.is_empty()
            || edits.dropped.is_some()
            || !core.store().read_override(Some(id))?.is_empty();
        core.save(state)?;
        Ok(())
    }
}

pub(super) fn dropped(
    store: &store::Profiles<'_>,
    list: &ProfileList,
) -> Result<BTreeMap<ProfileId, u32>, StoreError> {
    let mut counts = BTreeMap::new();
    for profile in &list.profiles {
        if profile.has_override
            && let Some(count) = store.node_edits(&profile.id)?.dropped
        {
            counts.insert(profile.id.clone(), count);
        }
    }
    Ok(counts)
}

pub(super) fn count(text: &str, routing: &RoutingState) -> Option<u32> {
    fallback(text, Core::info_filter(routing))
        .ok()?
        .len()
        .try_into()
        .ok()
}
