use super::*;
use crate::tunnel::tests::fixture;
use client::{DelayTest, Proxy};

#[tokio::test]
async fn local_place_rejects_an_active_tunnel() {
    let (_dir, _host, app) = fixture().await;
    app.tunnel.connect().await.unwrap();
    let changes = app.home.watch_local_place();
    assert_eq!(
        app.home.refresh_local_place().await.unwrap_err().code,
        "place_not_direct"
    );
    assert!(app.home.local_place().is_none());
    assert!(app.home.local_place_updated_at().is_none());
    assert!(!changes.has_changed().unwrap());
}

fn group(name: &str, kind: &str, now: &str, members: &[(&str, &str)]) -> ProxyGroup {
    ProxyGroup {
        name: name.into(),
        kind: kind.into(),
        now: now.into(),
        proxies: members
            .iter()
            .map(|&(name, kind)| Proxy {
                name: name.into(),
                kind: kind.into(),
                delay_ms: Some(68),
                tcp_delay_ms: None,
            })
            .collect(),
    }
}
fn groups() -> Vec<ProxyGroup> {
    vec![
        group(
            "Pick",
            "Selector",
            "Auto",
            &[
                ("Auto", "URLTest"),
                ("Tokyo", "ss"),
                ("香港 01", "ss"),
                ("DIRECT", "Direct"),
            ],
        ),
        group(
            "Auto",
            "URLTest",
            "香港 01",
            &[("香港 01", "ss"), ("Tokyo", "ss")],
        ),
        group("Video", "Selector", "Tokyo", &[("Tokyo", "ss")]),
        group("GLOBAL", "Selector", "Pick", &[("Pick", "Selector")]),
    ]
}
fn smart() -> HomePanel {
    panel(Mode::Rule, &groups(), DelayTest::Http)
}
#[test]
fn nested_groups_resolve_to_the_final_proxy() {
    let mut view = smart();
    assert_eq!(view.resolved_name("Pick"), Some("香港 01"));
    view.groups[1].now = "Pick".into();
    assert_eq!(view.resolved_name("Pick"), None);
    assert_eq!(view.resolved_name("unknown"), None);
}
#[test]
fn smart_lists_the_groups_with_the_node_each_uses() {
    let view = smart();
    assert_eq!(
        view.groups
            .iter()
            .map(|group| group.name.as_str())
            .collect::<Vec<_>>(),
        ["Pick", "Auto", "Video"]
    );
    assert_eq!(view.resolved_name("Video"), Some("Tokyo"));
    assert!(!view.groups[1].selectable);
    assert!(view.groups[1].regions[0].nodes[0].selected);
    assert_eq!(view.groups[0].others, ["DIRECT"]);
}
#[tokio::test]
async fn a_node_is_chosen_in_its_group() {
    let (_dir, host, app) = fixture().await;
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    app.home
        .select_proxy("Pick".into(), "Hong Kong".into())
        .await
        .unwrap();
    assert_eq!(
        app.home.panel().borrow().resolved_name("Pick"),
        Some("Hong Kong")
    );
    assert_eq!(host.count("select_proxy"), 1);
}
#[test]
fn search_and_region_chips_filter_across_groups() {
    let view = smart();
    assert_eq!(view.filtered("TOKYO", "").groups.len(), 3);
    let filtered = view.filtered("", "HK");
    assert_eq!(filtered.groups.len(), 2);
    assert!(
        filtered
            .groups
            .iter()
            .all(|group| group.regions.len() == 1 && group.regions[0].code == "HK")
    );
    assert!(view.filtered("Tokyo", "HK").groups.is_empty());
    assert_eq!(view.filtered("pick", "").groups[0].regions.len(), 2);
}
#[tokio::test]
async fn the_automatic_member_is_a_switch_in_its_group() {
    let (_dir, host, app) = fixture().await;
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    let panel = app.home.panel();
    let auto = panel.borrow().groups[0].auto_member.clone().unwrap();
    app.home.select_proxy("Pick".into(), auto).await.unwrap();
    assert_eq!(panel.borrow().groups[0].now, "Auto");
    let target = panel.borrow().resolved_name("Pick").unwrap().to_owned();
    assert_eq!(target, "Hong Kong");
    app.home.select_proxy("Pick".into(), target).await.unwrap();
    assert_eq!(panel.borrow().groups[0].now, "Hong Kong");
    assert_eq!(host.count("select_proxy"), 2);
}
#[test]
fn the_panel_follows_the_mode() {
    assert!(
        panel(Mode::Direct, &groups(), DelayTest::Http)
            .groups
            .is_empty()
    );
    let global = panel(Mode::Global, &groups(), DelayTest::Http);
    assert_eq!(global.groups.len(), 1);
    assert_eq!(global.groups[0].name, "GLOBAL");
    assert_eq!(smart().groups.len(), 3);
}
#[tokio::test]
async fn selecting_a_node_updates_both_screens() {
    let (_dir, _, app) = fixture().await;
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    let overview = app.home.panel();
    let choices = app.home.panel();
    app.home
        .select_proxy("Pick".into(), "Hong Kong".into())
        .await
        .unwrap();
    assert_eq!(overview.borrow().resolved_name("Pick"), Some("Hong Kong"));
    assert!(
        choices
            .borrow()
            .groups
            .iter()
            .find(|group| group.name == "Pick")
            .unwrap()
            .regions
            .iter()
            .flat_map(|region| &region.nodes)
            .any(|node| node.name == "Hong Kong" && node.selected)
    );
}
#[tokio::test]
async fn tcp_delay_tests() {
    let (_dir, host, app) = fixture().await;
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    app.shared
        ._settings
        .update(store::SettingsPatch {
            delay_test: Some("tcp".into()),
            ..Default::default()
        })
        .unwrap();
    app.home.test_delays(Some("Pick".into())).await.unwrap();
    assert_eq!(host.count("health_check"), 1);
    let raw = host.list_groups().await.unwrap();
    let pick = raw.iter().find(|group| group.name == "Pick").unwrap();
    assert!(pick.proxies[0].tcp_delay_ms.is_some());
    assert_eq!(
        *app.home.panel().borrow(),
        panel(Mode::Rule, &raw, DelayTest::Tcp)
    );
    assert_eq!(
        panel(Mode::Rule, &groups(), DelayTest::Tcp).groups[0].regions[0].nodes[0].delay_ms,
        None
    );
}
