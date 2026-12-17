use super::*;
use crate::regions::{City, Exit, key};
use serde_json::{Value, json};
use std::net::IpAddr;

const UNNAMED: &str = "proxies:
  - {name: 香港 01, type: ss, server: hk.example, port: 443}
  - {name: IEPL 01, type: ss, server: relay.example, port: 20001}
  - {name: IEPL 02, type: ss, server: relay.example, port: 20002}
  - {name: Spare, type: ss, server: 198.51.100.7, port: 443}
";

fn exit(ip: [u8; 4], country: &str) -> Exit {
    Exit {
        ip: IpAddr::from(ip),
        country: country.into(),
        at: 1,
    }
}

fn regions(nodes: Vec<ProfileNode>) -> Vec<(String, String)> {
    nodes
        .into_iter()
        .map(|node| (node.name, node.region))
        .collect()
}

#[tokio::test]
async fn exits_place_nodes_in_the_core_and_the_lists() {
    let mut scene = Scene::new(UNNAMED, "zh-CN");
    let id = scene.import().await;
    let profiles = &scene.library.profiles;
    let listed =
        |pairs: [(&str, &str); 4]| pairs.map(|(name, code)| (name.to_owned(), code.to_owned()));
    assert_eq!(
        regions(profiles.nodes(&id).await.unwrap()),
        listed([
            ("香港 01", "HK"),
            ("IEPL 01", ""),
            ("IEPL 02", ""),
            ("Spare", "")
        ])
    );
    let addresses = profiles.node_addresses().unwrap();
    assert!(addresses.contains(&NodeAddress {
        name: "IEPL 02".into(),
        protocol: "ss".into(),
        server: "relay.example".into(),
        port: 20002,
    }));
    let mut changes = profiles.watch_node_exits();
    let moved = profiles
        .record_exits(|exits| {
            exits.nodes.insert(
                key("ss", "relay.example", 20001),
                exit([203, 0, 113, 7], "JP"),
            );
            exits
                .nodes
                .insert(key("ss", "hk.example", 443), exit([203, 0, 113, 8], "US"));
            exits
                .nodes
                .insert(key("ss", "gone.example", 1), exit([203, 0, 113, 9], "SG"));
        })
        .await
        .unwrap();
    assert!(moved);
    assert!(changes.has_changed().unwrap());
    assert_eq!(
        regions(profiles.nodes(&id).await.unwrap()),
        listed([
            ("香港 01", "US"),
            ("IEPL 01", "JP"),
            ("IEPL 02", ""),
            ("Spare", "")
        ])
    );
    let ConfigSource::Composition(source) = scene.plan_config().source else {
        panic!()
    };
    let plan: Value = serde_json::from_str(&source.plan_json).unwrap();
    assert_eq!(
        plan["node_regions"],
        json!({"ss://relay.example:20001": "JP", "ss://hk.example:443": "US"})
    );
    let report = scene.state().report.unwrap();
    let placed = |name: &str| {
        report
            .nodes
            .iter()
            .find(|node| node.name == name)
            .map(|node| node.region.clone())
    };
    assert_eq!(placed("IEPL 01").as_deref(), Some("JP"));
    assert_eq!(placed("香港 01").as_deref(), Some("US"));
    assert_eq!(placed("Spare").as_deref(), Some("ZZ"));
    assert!(
        !profiles
            .node_exits()
            .nodes
            .contains_key(&key("ss", "gone.example", 1))
    );
    let city = City {
        country: "JP".into(),
        city: "東京".into(),
        lat: 35.69,
        lon: 139.69,
        lang: "ja".into(),
        at: 2,
    };
    assert!(
        !profiles
            .record_exits(|exits| {
                exits
                    .cities
                    .insert(IpAddr::from([203, 0, 113, 7]), city.clone());
            })
            .await
            .unwrap()
    );
    scene.reopen();
    let exits = scene.library.profiles.node_exits();
    assert_eq!(
        exits.nodes[&key("ss", "relay.example", 20001)],
        exit([203, 0, 113, 7], "JP")
    );
    assert_eq!(exits.cities[&IpAddr::from([203, 0, 113, 7])], city);
}

#[tokio::test]
async fn region_table_is_asked_for_on_every_refresh() {
    let mut manifest: Value = serde_json::from_str(include_str!(
        "../../../../../resources/routing/version.json"
    ))
    .unwrap();
    let mut entry = manifest["template"].take();
    entry["path"] = json!("template.yaml");
    entry["kind"] = json!("template");
    let manifest = json!({"version":1800000001,"generated":"2027-01-15T08:00:01Z","files":[entry]});
    let scene = Scene::new(&manifest.to_string(), "zh-CN");
    let profiles = &scene.library.profiles;
    let asked = || scene.fetch.requests.lock().unwrap().len();
    assert!(!profiles.refresh_region_table().await.unwrap());
    let once = asked();
    assert!(once > 0);
    assert!(!profiles.refresh_region_table().await.unwrap());
    assert_eq!(asked(), once * 2);
}

#[tokio::test]
async fn every_subscription_fetch_is_signalled_changed_or_not() {
    let scene = Scene::new(UNNAMED, "zh-CN");
    let profiles = &scene.library.profiles;
    let mut fetches = profiles.watch_fetches();
    let id = scene.import().await;
    assert!(fetches.has_changed().unwrap());
    assert_eq!(*fetches.borrow_and_update(), 1);
    profiles.update(&id).await.unwrap();
    assert_eq!(*fetches.borrow_and_update(), 2);
    profiles.update(&id).await.unwrap();
    assert_eq!(*fetches.borrow_and_update(), 3);
}
