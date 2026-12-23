use super::*;
use client::{Composition, ConfigSource, Proxy, TunnelConfig};
use serde_json::{Value, json};
use std::collections::HashSet;

#[derive(Default)]
pub(super) struct Configuration {
    pub groups: Vec<ProxyGroup>,
    pub endpoints: HashMap<String, profiles::NodeAddress>,
    pub members: Members,
    pub keys: profiles::GroupKeys,
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

fn list(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

fn yaml(input: &str) -> Value {
    serde_yaml_ng::from_str(input).unwrap_or_default()
}

fn placed(exits: &regions::Exits, node: &Value) -> String {
    let port = node["port"]
        .as_u64()
        .and_then(|port| u16::try_from(port).ok())
        .or_else(|| text(&node["port"]).parse().ok())
        .unwrap_or_default();
    let key = regions::key(text(&node["type"]), text(&node["server"]), port);
    exits.region(text(&node["name"]), &key)
}

fn members(exits: &regions::Exits, plan: &Value, entry: &Value, nodes: &[Value]) -> Vec<String> {
    let conditions = &entry["members"];
    let mut names: Vec<_> = list(&conditions["others"])
        .iter()
        .map(|id| {
            list(&plan["groups"])
                .iter()
                .find(|g| g["id"] == *id)
                .and_then(|g| g["name"].as_str())
                .unwrap_or_else(|| text(id))
                .to_owned()
        })
        .collect();
    for node in nodes {
        let name = text(&node["name"]);
        let region = node["region"]
            .as_str()
            .map_or_else(|| placed(exits, node), str::to_owned);
        let region = region.as_str();
        if conditions["all"] == true
            || list(&conditions["regions"]).iter().any(|r| r == region)
            || list(&conditions["nodes"])
                .iter()
                .any(|n| n["source"] == node["source"] && n["name"] == node["original"])
        {
            names.push(name.to_owned());
        }
    }
    if names.is_empty() {
        names.push("DIRECT".into());
    }
    names
}

const AUTOMATIC: [&str; 3] = ["url-test", "fallback", "load-balance"];

/// Gives each select group, after its own members, the nodes of its members that pick by
/// themselves among the nodes of one region and nothing else, as the core composes them.
fn spread_regions(groups: &mut [Value], nodes: &[Value]) {
    let regions: HashMap<&str, String> = nodes
        .iter()
        .map(|node| {
            let name = text(&node["name"]);
            let region = node["region"]
                .as_str()
                .map_or_else(|| region_of(name), str::to_owned);
            (name, region)
        })
        .collect();
    let picks: HashMap<String, Vec<String>> = groups
        .iter()
        .filter(|group| AUTOMATIC.contains(&text(&group["type"])))
        .filter_map(|group| {
            let members: Vec<_> = list(&group["proxies"]).iter().map(text).collect();
            let first = regions.get(members.first()?)?;
            members
                .iter()
                .all(|member| regions.get(member) == Some(first))
                .then(|| {
                    let nodes = members.iter().map(|member| (*member).to_owned()).collect();
                    (text(&group["name"]).to_owned(), nodes)
                })
        })
        .collect();
    for group in groups.iter_mut().filter(|group| group["type"] == "select") {
        let mut members: Vec<String> = list(&group["proxies"])
            .iter()
            .map(|member| text(member).to_owned())
            .collect();
        let added: Vec<_> = members
            .iter()
            .filter_map(|member| picks.get(member))
            .flatten()
            .cloned()
            .collect();
        for node in added {
            if !members.contains(&node) {
                members.push(node);
            }
        }
        group["proxies"] = json!(members);
    }
}

async fn composed(
    backend: &dyn KernelBackend,
    config: &TunnelConfig,
    source: &Composition,
    exits: &regions::Exits,
) -> (Value, profiles::GroupKeys, Members) {
    let mut nodes = Vec::new();
    let plan: Value = serde_json::from_str(&source.plan_json).unwrap_or_default();
    let mut groups = Vec::new();
    let mut originals = HashMap::new();
    for input in &source.sources {
        let document = yaml(&input.yaml);
        for node in list(&document["proxies"])
            .iter()
            .filter(|node| node.is_object())
        {
            originals.insert(
                (input.id.as_str(), text(&node["name"]).to_owned()),
                nodes.len(),
            );
            let mut node = node.clone();
            node["source"] = json!(input.id);
            node["original"] = node["name"].clone();
            nodes.push(node);
        }
        if !document["proxies"].is_array()
            && backend.core_available()
            && let Ok(read) = backend
                .inspect_source(&input.yaml, &source.info_filter)
                .await
        {
            nodes.extend(
                read.nodes
                    .into_iter()
                    .filter(|item| !item.info)
                    .map(|node| json!({"name":node.name,"type":node.kind,"region":node.region,"server":node.server,"port":node.port})),
            );
        }
    }
    let keys;
    let mut placed = Members::default();
    if backend.core_available()
        && let Ok(Some(report)) = backend.validate(config).await
        && !report.groups.is_empty()
    {
        keys = profiles::GroupKeys::of(Some(&report));
        placed = Members::new(HashMap::new(), Some(&report));
        let raw_nodes = std::mem::take(&mut nodes);
        let mut known = HashSet::new();
        let mut pool_node = |node: &client::PoolNode| {
            if !known.insert(node.name.clone()) {
                return None;
            }
            let original = originals
                .get(&(node.source_id.as_str(), node.original_name.clone()))
                .map_or(&Value::Null, |index| &raw_nodes[*index]);
            let (server, port) = if node.server.is_empty() {
                (original["server"].clone(), original["port"].clone())
            } else {
                (json!(node.server), json!(node.port))
            };
            Some(
                json!({"name":node.name, "type":node.kind, "region":node.region,
                "source":node.source_id, "original":node.original_name,
                "server":server, "port":port}),
            )
        };
        nodes.extend(report.nodes.iter().filter_map(&mut pool_node));
        let mut previews = vec![];
        for group in &report.groups {
            let kind = list(&plan["groups"])
                .iter()
                .find(|entry| entry["id"] == group.id)
                .and_then(|entry| entry["type"].as_str())
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| match group.kind.as_str() {
                    "select" | "url-test" | "fallback" | "load-balance" => &group.kind,
                    _ if group.id == "proxy" || group.kind == "custom" => "select",
                    _ => "url-test",
                });
            let mut members: Vec<String> =
                if let Some(entry) = list(&plan["groups"]).iter().find(|g| g["id"] == group.id) {
                    members(exits, &plan, entry, &nodes)
                } else if group.id == "proxy" {
                    report
                        .groups
                        .iter()
                        .filter(|item| item.id != "proxy")
                        .map(|item| item.name.clone())
                        .chain(["DIRECT".into()])
                        .collect()
                } else {
                    report
                        .nodes
                        .iter()
                        .filter(|node| group.region.is_empty() || node.region == group.region)
                        .map(|node| node.name.clone())
                        .collect()
                };
            if members.is_empty() {
                members.push("DIRECT".into());
            }
            if group.warp == client::WarpMembership::Member {
                members.push(report.warp.clone());
            }
            previews.push(json!({"name":group.name,"type":kind,"proxies":members}));
        }
        groups = previews;
        // Of the groups only GLOBAL holds the networks, whatever nodes a group takes.
        nodes.extend(
            report
                .mesh
                .iter()
                .map(|mesh| json!({"name":mesh.name,"type":mesh.kind})),
        );
        if !report.warp.is_empty() {
            nodes.push(json!({"name":report.warp,"type":"masque"}));
        }
    } else {
        keys = profiles::GroupKeys::new(
            list(&plan["groups"])
                .iter()
                .map(|entry| (text(&entry["id"]), text(&entry["name"]))),
        );
        for entry in list(&plan["groups"]) {
            groups.push(json!({"name":entry["name"],"type":entry["type"],"proxies":members(exits,&plan,entry,&nodes)}));
        }
    }
    spread_regions(&mut groups, &nodes);
    (json!({"proxies":nodes,"proxy-groups":groups}), keys, placed)
}

pub(super) async fn read(library: &profiles::Library) -> Result<Configuration, AppError> {
    let config = library.tunnel.preview_config()?;
    let backend = library.dependencies().backend.as_ref();
    let exits = library.profiles.node_exits();
    let (document, keys, members) = match &config.source {
        ConfigSource::Yaml(input) => (
            yaml(input),
            profiles::GroupKeys::default(),
            Members::default(),
        ),
        ConfigSource::Composition(source) => composed(backend, &config, source, &exits).await,
    };
    let mut nodes = list(&document["proxies"]).to_vec();
    let mut groups = list(&document["proxy-groups"]).to_vec();
    for patch in config.overrides {
        let patch = yaml(&patch);
        for (key, items) in [("proxies", &mut nodes), ("proxy-groups", &mut groups)] {
            if let Some(replacement) = patch[key].as_array() {
                items.clone_from(replacement);
            }
            items.splice(..0, list(&patch[format!("prepend-{key}")]).iter().cloned());
            items.extend_from_slice(list(&patch[format!("append-{key}")]));
        }
    }
    if groups.is_empty()
        && !nodes.is_empty()
        && matches!(config.source, ConfigSource::Composition(_))
    {
        groups.push(json!({"name":"Proxy","type":"select","include-all":true}));
    }
    let mut result = Configuration {
        keys,
        members,
        ..Default::default()
    };
    for node in &nodes {
        let name = text(&node["name"]);
        let region = match text(&node["region"]) {
            "" => placed(&exits, node),
            region => region.into(),
        };
        if regions::known(&region) {
            result.members.regions.insert(name.into(), region);
        }
        if let Some(server) = node["server"].as_str()
            && let Some(port) = node["port"]
                .as_u64()
                .and_then(|port| u16::try_from(port).ok())
                .or_else(|| text(&node["port"]).parse().ok())
        {
            result.endpoints.insert(
                name.into(),
                profiles::NodeAddress {
                    name: name.into(),
                    server: server.into(),
                    port,
                    protocol: text(&node["type"]).into(),
                },
            );
        }
    }
    let global: Vec<_> = std::iter::once("DIRECT")
        .chain(groups.iter().chain(&nodes).map(|item| text(&item["name"])))
        .collect();
    if !global.contains(&"GLOBAL") {
        let auto = result.keys.name("auto");
        groups.push(
            json!({"name":"GLOBAL","type":"select","proxies":global,"default-selected":auto}),
        );
    }
    let mut kinds: HashMap<_, _> = nodes
        .iter()
        .chain(&groups)
        .map(|item| (text(&item["name"]), client::adapter(text(&item["type"]))))
        .collect();
    kinds.extend([("DIRECT", "Direct"), ("REJECT", "Reject")]);
    for group in &groups {
        let mut members: Vec<_> = list(&group["proxies"])
            .iter()
            .filter_map(Value::as_str)
            .collect();
        if group["include-all"] == true || group["include-all-proxies"] == true {
            members.extend(nodes.iter().map(|node| text(&node["name"])));
        }
        let proxies: Vec<_> = members
            .into_iter()
            .filter_map(|name| {
                Some(Proxy {
                    name: name.into(),
                    kind: (*kinds.get(name)?).into(),
                    delay_ms: None,
                    tcp_delay_ms: None,
                    icmp_delay_ms: None,
                })
            })
            .collect();
        result.groups.push(ProxyGroup {
            name: text(&group["name"]).into(),
            kind: client::adapter(text(&group["type"])).into(),
            now: proxies
                .iter()
                .find(|proxy| group["default-selected"] == proxy.name.as_str())
                .or(proxies.first())
                .map(|proxy| proxy.name.clone())
                .unwrap_or_default(),
            proxies,
        });
    }
    Ok(result)
}
