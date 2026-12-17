use super::*;
use crate::{
    App,
    tests::TempDir,
    tunnel::tests::{Host, config},
};
use client::Fetched;
use profiles::regions::OTHER;
use std::time::Duration;

const POOL: &str = "proxies:
  - {name: Tokyo, type: ss, server: jp.example, port: 443}
  - {name: IEPL 01, type: ss, server: relay.example, port: 20001}
  - {name: IEPL 02, type: ss, server: relay.example, port: 20002}
";

fn region_of(panel: &HomePanel, name: &str) -> Option<String> {
    panel
        .groups
        .iter()
        .flat_map(|group| &group.regions)
        .find(|region| region.nodes.iter().any(|node| node.name == name))
        .map(|region| region.code.clone())
}

async fn panel_where(app: &App, test: impl Fn(&HomePanel) -> bool) -> HomePanel {
    let mut panel = app.home.panel();
    tokio::time::timeout(Duration::from_secs(5), panel.wait_for(|value| test(value)))
        .await
        .unwrap()
        .unwrap()
        .clone()
}

fn fetches(host: &Host) -> usize {
    host.inner
        .recorder()
        .calls()
        .iter()
        .filter(|call| *call == "fetch")
        .count()
}

fn answer(body: &str) -> Fetched {
    Fetched {
        status: 200,
        body: body.as_bytes().to_vec(),
        ..Default::default()
    }
}

/// A connected app with the pool imported, and the exit each node's trace gives.
async fn connected(exits: &[(&str, &str)]) -> (TempDir, Arc<Host>, Arc<App>) {
    let dir = TempDir::new();
    let host = Arc::new(Host::default());
    let app = App::open(config(&dir, host.clone())).unwrap();
    let path = dir.file("pool.yaml", POOL);
    app.shared
        ._library
        .profiles
        .import_file(&path)
        .await
        .unwrap();
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    for (name, body) in exits {
        host.inner
            .set_fetch(name, trace::THROUGH_NODE[0], answer(body));
    }
    panel_where(&app, |panel| panel.source == PanelSource::Kernel).await;
    (dir, host, app)
}

#[tokio::test]
async fn latency_tests_learn_where_unnamed_nodes_leave_and_move_them() {
    let (_dir, host, app) = connected(&[
        ("IEPL 01", "ip=203.0.113.7\nloc=JP\n"),
        ("Tokyo", "ip=203.0.113.8\nloc=US\n"),
    ])
    .await;
    let placing = app.home.placing.clone();
    host.inner.set_fetch(
        "IEPL 01",
        &ipapi::batch_url(placing.lang()),
        answer(
            r#"[{"status":"success","countryCode":"JP","city":"Tokyo","lat":35.69,"lon":139.69,"query":"203.0.113.7"}]"#,
        ),
    );
    let names = ["Tokyo", "IEPL 01", "IEPL 02"].map(String::from).to_vec();
    app.home.test_nodes(names).await.unwrap();
    let panel = panel_where(&app, |panel| {
        region_of(panel, "IEPL 01").as_deref() == Some("JP")
    })
    .await;
    assert_eq!(region_of(&panel, "Tokyo").as_deref(), Some("JP"));
    assert_eq!(region_of(&panel, "IEPL 02").as_deref(), Some(OTHER));
    let mut exits = app.shared._library.profiles.watch_node_exits();
    let exits = tokio::time::timeout(
        Duration::from_secs(5),
        exits.wait_for(|exits| !exits.cities.is_empty()),
    )
    .await
    .unwrap()
    .unwrap()
    .clone();
    let relay = key("ss", "relay.example", 20001);
    assert_eq!(exits.nodes.keys().collect::<Vec<_>>(), [&relay]);
    assert_eq!(exits.nodes[&relay].country, "JP");
    let mut places = app.home.watch_exit_places();
    let places = tokio::time::timeout(
        Duration::from_secs(5),
        places.wait_for(|places| places.iter().any(|place| place.city.is_some())),
    )
    .await
    .unwrap()
    .unwrap()
    .clone();
    assert_eq!(
        places,
        [NodeExit {
            name: "IEPL 01".into(),
            country: "JP".into(),
            city: Some("Tokyo".into()),
            latitude: Some(35.69),
            longitude: Some(139.69),
        }]
    );
    let asked = fetches(&host);
    app.home
        .test_nodes(vec!["IEPL 01".into(), "Tokyo".into()])
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(fetches(&host), asked);
}

#[tokio::test]
async fn the_nodes_in_use_take_their_exit_over_their_name() {
    let (_dir, host, app) = connected(&[("Tokyo", "ip=203.0.113.8\nloc=US\n")]).await;
    let placing = app.home.placing.clone();
    host.inner.set_fetch(
        "Tokyo",
        &ipapi::single_url(Some("203.0.113.8".parse().unwrap()), placing.lang()),
        answer(
            r#"{"status":"success","countryCode":"US","city":"Ashburn","lat":39.03,"lon":-77.5,"query":"203.0.113.8"}"#,
        ),
    );
    placing.follow(vec!["Tokyo".into(), "DIRECT".into()]).await;
    let panel = panel_where(&app, |panel| {
        region_of(panel, "Tokyo").as_deref() == Some("US")
    })
    .await;
    assert_eq!(region_of(&panel, "IEPL 01").as_deref(), Some(OTHER));
    let exits = app.shared._library.profiles.node_exits();
    let city = &exits.cities[&"203.0.113.8".parse::<IpAddr>().unwrap()];
    assert_eq!(
        (city.city.as_str(), city.country.as_str()),
        ("Ashburn", "US")
    );
    let asked = fetches(&host);
    placing.follow(vec!["Tokyo".into()]).await;
    assert_eq!(fetches(&host), asked);
}

#[tokio::test]
async fn a_subscription_update_probes_the_unnamed_nodes() {
    let (_dir, host, app) = connected(&[
        ("IEPL 01", "ip=203.0.113.7\nloc=SG\n"),
        ("IEPL 02", "ip=203.0.113.9\nloc=TW\n"),
        ("Tokyo", "ip=203.0.113.8\nloc=US\n"),
    ])
    .await;
    let placing = app.home.placing.clone();
    placing.after_update().await;
    let panel = panel_where(&app, |panel| {
        region_of(panel, "IEPL 01").as_deref() == Some("SG")
            && region_of(panel, "IEPL 02").as_deref() == Some("TW")
    })
    .await;
    assert_eq!(region_of(&panel, "Tokyo").as_deref(), Some("JP"));
    let asked = fetches(&host);
    placing.after_update().await;
    assert_eq!(fetches(&host), asked);
}

#[tokio::test]
async fn concurrent_asks_for_one_node_share_one_probe() {
    let (_dir, host, app) = connected(&[("IEPL 02", "ip=203.0.113.9\nloc=TW\n")]).await;
    let placing = app.home.placing.clone();
    let node = placing.pool().remove("IEPL 02").unwrap();
    let held = placing
        .slots
        .acquire_many(placing.slots.available_permits() as u32)
        .await
        .unwrap();
    let asked = fetches(&host);
    let release = async {
        tokio::task::yield_now().await;
        drop(held);
    };
    let (first, second, ()) = tokio::join!(placing.probe(&node), placing.probe(&node), release);
    assert_eq!(first, second);
    assert_eq!(first.unwrap().country, "TW");
    assert_eq!(fetches(&host), asked + 1);
}

#[test]
fn platforms_probe_as_many_nodes_at_once_as_agreed() {
    use product::ClientPlatform::{Android, Ios, Linux, MacOs, Windows};
    assert_eq!(
        [MacOs, Windows, Linux, Android, Ios].map(concurrency),
        [8, 8, 8, 4, 2]
    );
}
