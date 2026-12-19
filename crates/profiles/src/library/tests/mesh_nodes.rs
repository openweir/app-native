use super::*;
use serde_json::{Value, json};
use store::{PlanRule, State};

const TOKYO: &str =
    r#"{"name":"Tokyo","type":"trojan","server":"example.org","port":443,"password":"secret"}"#;

fn manual() -> ProfileId {
    ProfileId::new("manual".into()).unwrap()
}

fn networks(scene: &Scene) -> Value {
    serde_json::from_str(&scene.core().deps.settings.current().network_settings).unwrap()
}

fn secret(scene: &Scene, key: &str) -> Option<String> {
    scene
        .core()
        .deps
        .credentials
        .read(key)
        .unwrap()
        .map(|value| value.expose().to_owned())
}

fn plan(scene: &Scene) -> Plan {
    Routing(&scene.core().deps.db)
        .plans()
        .unwrap()
        .into_iter()
        .next()
        .unwrap()
}

/// Manual nodes as an earlier version kept them, with rules pointing at them.
async fn earlier_manual_nodes(scene: &Scene, nodes: Value) {
    scene
        .library
        .profiles
        .change_manual_node(None, Some(TOKYO))
        .await
        .unwrap();
    scene
        .core()
        .store()
        .write_config(&manual(), &json!({ "proxies": nodes }).to_string(), false)
        .unwrap();
    let mut plan = plan(scene);
    for (id, target) in [("home", "mesh:manual/家里"), ("lab", "mesh:manual/实验室")] {
        plan.rules.push(PlanRule {
            id: id.into(),
            kind: "domain".into(),
            content: json!({"items": [format!("{id}.internal")]}),
            target: target.into(),
            enabled: true,
        });
    }
    plan.fallback = "mesh:manual/公司".into();
    let db = &scene.core().deps.db;
    Routing(db).put_plan(&plan).unwrap();
    State(db)
        .set(&format!("plan-edited:{}", plan.id), &db.now())
        .unwrap();
}

#[tokio::test]
async fn manual_mesh_nodes_move_into_networks_on_upgrade() {
    let mut scene = Scene::new(NODES, "en-US");
    scene
        .core()
        .deps
        .settings
        .update(store::SettingsPatch {
            network_settings: Some(
                json!({"future": true, "networks": [
                    {"id": "network-1", "kind": "easytier", "name": "Lab", "network": "lab", "enabled": false}]})
                .to_string(),
            ),
            ..Default::default()
        })
        .unwrap();
    earlier_manual_nodes(
        &scene,
        json!([
            serde_json::from_str::<Value>(TOKYO).unwrap(),
            {"name": "家里", "type": "tailscale", "auth-key": "tskey-auth-x", "hostname": "mac",
             "accept-routes": false, "exit-node": "100.64.0.9"},
            {"name": "公司", "type": "zerotier", "network": "8056C2E21C000001"},
            {"name": "实验室", "type": "easytier", "network-name": "lab", "network-secret": "s",
             "peers": ["tcp://198.51.100.1:11010"]},
            {"name": "备用", "type": "tailscale", "auth-key": "tskey-auth-y"},
        ]),
    )
    .await;
    scene.reopen();

    let doc = networks(&scene);
    assert_eq!(doc["future"], true);
    assert_eq!(
        doc["networks"],
        json!([
            {"id": "network-1", "kind": "easytier", "name": "Lab", "network": "lab", "enabled": false},
            {"id": "network-2", "kind": "tailscale", "name": "家里", "device": "mac", "login": "key",
             "control": "", "network": "", "peers": "", "via": "DIRECT", "enabled": true,
             "tailscale": {"lowPower": true, "exitNode": "100.64.0.9", "alwaysDerp": false, "acceptRoutes": false}},
            {"id": "network-3", "kind": "zerotier", "name": "公司", "device": "", "login": "key",
             "control": "", "network": "8056c2e21c000001", "peers": "", "via": "DIRECT", "enabled": true,
             "tailscale": {"lowPower": true, "exitNode": "", "alwaysDerp": false, "acceptRoutes": true}},
        ])
    );
    assert_eq!(
        doc["dropped"],
        json!([{"kind": "easytier", "name": "实验室"}, {"kind": "tailscale", "name": "备用"}])
    );
    assert_eq!(
        secret(&scene, "settings.network.network-2.secret").as_deref(),
        Some("tskey-auth-x")
    );
    assert_eq!(secret(&scene, "settings.network.network-3.secret"), None);

    let plan = plan(&scene);
    let target = |id: &str| {
        plan.rules
            .iter()
            .find(|rule| rule.id == id)
            .unwrap()
            .target
            .clone()
    };
    assert_eq!(target("home"), "mesh:network-2");
    assert_eq!(target("lab"), "mesh:manual/实验室");
    assert_eq!(plan.fallback, "mesh:network-3");

    let stored = scene.core().store().read_config(&manual()).unwrap();
    assert_eq!(
        manual::parse(&stored).unwrap(),
        [serde_json::from_str::<Value>(TOKYO).unwrap()]
    );
    assert_eq!(scene.stored().profiles[0].proxy_count, Some(1));

    scene.reopen();
    assert_eq!(networks(&scene), doc);
}

#[tokio::test]
async fn a_manual_profile_of_only_mesh_nodes_goes_on_restore() {
    let scene = Scene::new(NODES, "en-US");
    let subscription = scene.import().await;
    scene
        .library
        .profiles
        .change_manual_node(None, Some(TOKYO))
        .await
        .unwrap();
    let mut list = scene.stored();
    list.active = Some(manual());
    scene.core().store().save(&list).unwrap();
    let db = scene.core().deps.db.clone();
    scene
        .library
        .profiles
        .restore(Box::new(move || {
            store::Profiles(&db).write_config(
                &ProfileId::new("manual".into()).unwrap(),
                &json!({"proxies": [{"name": "家里", "type": "tailscale", "auth-key": "tskey-auth-x"}]})
                    .to_string(),
                false,
            )
        }))
        .await
        .unwrap();
    let stored = scene.stored();
    assert_eq!(
        stored
            .profiles
            .iter()
            .map(|profile| &profile.id)
            .collect::<Vec<_>>(),
        [&subscription]
    );
    assert_eq!(stored.active, Some(subscription));
    assert!(scene.core().store().read_config(&manual()).is_err());
    let doc = networks(&scene);
    assert_eq!(doc["networks"][0]["name"], "家里");
    assert_eq!(doc["networks"][0]["device"], "");
    assert!(doc.get("dropped").is_none());
}

#[tokio::test]
async fn mesh_nodes_come_only_through_the_networks_page() {
    let scene = Scene::new(
        &format!("{NODES}  - {{name: Home, type: tailscale}}\n"),
        "en-US",
    );
    let id = scene.import().await;
    assert_eq!(scene.state().inspections[&id].mesh_skipped(), ["Home"]);
    assert_eq!(scene.stored().profiles[0].proxy_count, Some(2));

    let error = scene
        .library
        .profiles
        .change_manual_node(
            None,
            Some(r#"{"name":"Lab","type":"easytier","network-name":"lab","peers":["tcp://a:1"]}"#),
        )
        .await
        .unwrap_err();
    assert_eq!(error.code(), "mesh_node_skipped");
    assert_eq!(error.args["source"], "manual");

    scene.fetch.response.lock().unwrap().as_mut().unwrap().body =
        b"proxies:\n  - {name: Home, type: tailscale}\n  - {name: Lab, type: zerotier}\n".to_vec();
    let error = scene.library.profiles.update(&id).await.err().unwrap();
    assert_eq!(error.code(), "mesh_node_skipped");
    assert_eq!(error.message, "Home, Lab");
    assert!(error.args.is_empty());
    assert_eq!(scene.stored().profiles[0].proxy_count, Some(2));
}

#[tokio::test]
async fn manual_text_mixing_mesh_and_other_nodes_is_refused_as_added_by_hand() {
    let scene = Scene::new(NODES, "en-US");
    let nodes = json!([
        serde_json::from_str::<Value>(TOKYO).unwrap(),
        {"name": "家里", "type": "tailscale", "auth-key": "tskey-auth-1"},
    ]);
    earlier_manual_nodes(&scene, nodes.clone()).await;
    let error = scene
        .library
        .profiles
        .change_manual_node(
            None,
            Some(r#"{"name":"Osaka","type":"trojan","server":"example.net","port":443,"password":"secret"}"#),
        )
        .await
        .unwrap_err();
    assert_eq!(error.code(), "mesh_node_skipped");
    assert_eq!(error.message, "家里");
    assert_eq!(error.args["source"], "manual");
    let stored: Value =
        serde_json::from_str(&scene.core().store().read_config(&manual()).unwrap()).unwrap();
    assert_eq!(stored["proxies"], nodes);
}

#[tokio::test]
async fn manual_text_of_only_mesh_nodes_is_refused_as_added_by_hand() {
    let scene = Scene::new(NODES, "en-US");
    earlier_manual_nodes(
        &scene,
        json!([
            serde_json::from_str::<Value>(TOKYO).unwrap(),
            {"name": "家里", "type": "tailscale", "auth-key": "tskey-auth-1"},
            {"name": "公司", "type": "zerotier", "network": "8056c2e21c000001"},
        ]),
    )
    .await;
    let error = scene
        .library
        .profiles
        .change_manual_node(Some("Tokyo"), None)
        .await
        .unwrap_err();
    assert_eq!(error.code(), "mesh_node_skipped");
    assert_eq!(error.message, "家里, 公司");
    assert_eq!(error.args["source"], "manual");
}
