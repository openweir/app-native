//! Tailscale, ZeroTier and EasyTier come in only through the networks page. Manual nodes of
//! those kinds, from before that, move into a network of their kind when there is none yet;
//! otherwise they go, and the networks page says so once.

use super::*;
use serde_json::{Map, Value, json};

const KINDS: [(&str, &str); 3] = [
    ("tailscale", "Tailscale"),
    ("zerotier", "ZeroTier"),
    ("easytier", "EasyTier"),
];

fn text<'a>(node: &'a Value, key: &str) -> &'a str {
    node[key].as_str().unwrap_or_default().trim()
}

fn label(kind: &str) -> &'static str {
    KINDS
        .iter()
        .find(|(id, _)| *id == kind)
        .map_or("", |(_, label)| label)
}

/// The network a manual node becomes, and the secret kept apart from it.
fn network(node: &Value, kind: &str) -> (Map<String, Value>, String) {
    let mut network = json!({
        "kind": kind, "device": "", "login": "key", "control": "", "network": "", "peers": "",
        "via": "DIRECT",
        "tailscale": {"lowPower": true, "exitNode": "", "alwaysDerp": false, "acceptRoutes": true},
    });
    let secret = match kind {
        "tailscale" => {
            network["device"] = json!(text(node, "hostname"));
            network["control"] = json!(text(node, "control-url"));
            network["tailscale"]["exitNode"] = json!(text(node, "exit-node"));
            network["tailscale"]["acceptRoutes"] = json!(node["accept-routes"] != false);
            text(node, "auth-key")
        }
        "zerotier" => {
            network["network"] = json!(text(node, "network").to_lowercase());
            ""
        }
        _ => {
            network["device"] = json!(text(node, "hostname"));
            network["network"] = json!(text(node, "network-name"));
            let peers: Vec<_> = node["peers"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .collect();
            network["peers"] = json!(peers.join(", "));
            text(node, "network-secret")
        }
    };
    let Value::Object(network) = network else {
        unreachable!()
    };
    (network, secret.to_owned())
}

/// Whether the networks page would join it as it is, the device aside, which it fills in.
fn complete(network: &Map<String, Value>, secret: &str) -> bool {
    let field = |key: &str| network[key].as_str().unwrap_or_default();
    match field("kind") {
        "tailscale" => {
            !secret.is_empty()
                && (field("control").is_empty() || field("control").starts_with("https://"))
        }
        "zerotier" => {
            field("network").len() == 16 && field("network").chars().all(|c| c.is_ascii_hexdigit())
        }
        _ => {
            !field("network").is_empty()
                && !secret.is_empty()
                && field("peers").split(',').any(|peer| {
                    let peer = peer.trim();
                    ["tcp", "udp", "ws", "wss", "quic"]
                        .iter()
                        .any(|scheme| peer.starts_with(&format!("{scheme}://")))
                        && peer
                            .rsplit_once(':')
                            .is_some_and(|(_, port)| port.parse::<u16>().is_ok())
                })
        }
    }
}

fn free_name(networks: &[Value], wanted: &[&str]) -> String {
    let taken = |name: &str| networks.iter().any(|item| item["name"] == name);
    for name in wanted.iter().filter(|name| !name.is_empty()) {
        if !taken(name) {
            return (*name).to_owned();
        }
    }
    let base = wanted.last().copied().unwrap_or_default();
    (2..)
        .map(|n| format!("{base} {n}"))
        .find(|name| !taken(name))
        .unwrap()
}

fn free_id(networks: &[Value]) -> String {
    (1..)
        .map(|n| format!("network-{n}"))
        .find(|id| !networks.iter().any(|item| item["id"] == id.as_str()))
        .unwrap()
}

fn retarget(target: &mut String, moved: &BTreeMap<String, String>) -> bool {
    match target
        .strip_prefix("mesh:manual/")
        .and_then(|name| moved.get(name))
    {
        Some(id) => {
            *target = format!("mesh:{id}");
            true
        }
        None => false,
    }
}

pub(super) fn migrate(deps: &LibraryDeps) -> Result<(), ProfileError> {
    let store = store::Profiles(&deps.db);
    let mut list = store.load()?;
    let Some(at) = list.profiles.iter().position(Profile::is_manual) else {
        return Ok(());
    };
    let id = list.profiles[at].id.clone();
    let Ok(mut nodes) = manual::parse(&store.read_config(&id)?) else {
        return Ok(());
    };
    let mesh: Vec<Value> = nodes
        .extract_if(.., |node| !label(text(node, "type")).is_empty())
        .collect();
    if mesh.is_empty() {
        return Ok(());
    }
    let mut doc: Value = serde_json::from_str(&deps.settings.current().network_settings)
        .ok()
        .filter(Value::is_object)
        .unwrap_or_else(|| json!({}));
    if !doc["networks"].is_array() {
        doc["networks"] = json!([]);
    }
    let mut networks = doc["networks"].as_array().cloned().unwrap_or_default();
    let mut dropped = doc["dropped"].as_array().cloned().unwrap_or_default();
    let mut moved = BTreeMap::new();
    let mut secrets = vec![];
    for node in &mesh {
        let kind = text(node, "type");
        let name = text(node, "name");
        if let Some(same) = networks
            .iter()
            .find(|item| item["kind"] == kind && item["name"] == name)
        {
            moved.insert(
                name.to_owned(),
                same["id"].as_str().unwrap_or_default().to_owned(),
            );
            continue;
        }
        if networks.iter().any(|item| item["kind"] == kind) {
            let entry = json!({"kind": kind, "name": name});
            if !dropped.contains(&entry) {
                dropped.push(entry);
            }
            continue;
        }
        let (mut network, secret) = network(node, kind);
        let id = free_id(&networks);
        network.insert("id".into(), json!(id));
        network.insert(
            "name".into(),
            json!(free_name(&networks, &[name, label(kind)])),
        );
        network.insert("enabled".into(), json!(complete(&network, &secret)));
        if !secret.is_empty() {
            secrets.push((format!("settings.network.{id}.secret"), secret));
        }
        moved.insert(name.to_owned(), id);
        networks.push(Value::Object(network));
    }
    for (key, secret) in &secrets {
        deps.credentials.write(key, secret).map_err(|error| {
            ProfileError::new(ProfileCode::CredentialsUnavailable, error.code())
        })?;
    }
    doc["networks"] = Value::Array(networks);
    if !dropped.is_empty() {
        doc["dropped"] = Value::Array(dropped);
    }
    deps.settings.update(store::SettingsPatch {
        network_settings: Some(doc.to_string()),
        ..Default::default()
    })?;
    let routing = Routing(&deps.db);
    for mut plan in routing.plans()? {
        let mut changed = retarget(&mut plan.fallback, &moved);
        for rule in &mut plan.rules {
            changed |= retarget(&mut rule.target, &moved);
        }
        if changed {
            routing.put_plan(&plan)?;
        }
    }
    if nodes.is_empty() {
        list.profiles.remove(at);
        if list.active.as_ref() == Some(&id) {
            list.active = list
                .profiles
                .iter()
                .min_by_key(|profile| (!profile.in_pool, profile.unread))
                .map(|profile| profile.id.clone());
        }
        store.save(&list)?;
        store.delete_config(&id)?;
    } else {
        list.profiles[at].proxy_count = u32::try_from(nodes.len()).ok();
        store.write_config(&id, &json!({"proxies": nodes}).to_string(), false)?;
        store.save(&list)?;
    }
    Ok(())
}
