use super::*;
use crate::tunnel::tests::fixture;
use crate::{
    tests::TempDir,
    tunnel::tests::{Host, config},
};
use client::{DelayTest, Proxy};

async fn offline(app: &App) -> HomePanel {
    offline_group(app, |_| true).await
}

async fn offline_group(app: &App, matches: impl Fn(&str) -> bool) -> HomePanel {
    let mut panel = app.home.panel();
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        panel
            .wait_for(|value| {
                value.source == PanelSource::Configuration
                    && value
                        .groups
                        .first()
                        .is_some_and(|group| matches(&group.name))
            })
            .await
            .unwrap()
            .clone()
    })
    .await
    .unwrap()
}

#[tokio::test]
async fn stopped_composition_matches_the_started_plan() {
    let dir = TempDir::new();
    let host = Arc::new(Host::default());
    let app = App::open(config(&dir, host.clone())).unwrap();
    let path = dir.file(
        "pool.yaml",
        "proxies: [{name: Tokyo, type: ss}, {name: Hong Kong, type: vmess}]\n",
    );
    app.shared
        ._library
        .profiles
        .import_file(&path)
        .await
        .unwrap();
    let mut preview = offline(&app).await;
    assert_eq!(host.count("start"), 0);
    assert_eq!(host.count("list_groups"), 0);
    assert!(preview.groups[0].selectable);
    assert_eq!(preview.groups.last().unwrap().kind, "URLTest");
    assert_eq!(preview.groups.last().unwrap().regions.len(), 2);
    assert!(preview.groups[0].others.iter().any(|name| name == "DIRECT"));
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    preview.source = PanelSource::Kernel;
    assert_eq!(preview, *app.home.panel().borrow());
    app.tunnel.disconnect().await.unwrap();
    let routing = store::Routing(&app.shared._library.dependencies().db);
    let mut plan = routing.plans().unwrap().remove(0);
    plan.groups
        .iter_mut()
        .find(|group| group.id == "auto")
        .unwrap()
        .group_type = "fallback".into();
    routing.put_plan(&plan).unwrap();
    let mut panel = app.home.panel();
    let updated = tokio::time::timeout(
        std::time::Duration::from_secs(5),
        panel.wait_for(|value| {
            value.source == PanelSource::Configuration
                && value
                    .groups
                    .last()
                    .is_some_and(|group| group.kind == "Fallback")
        }),
    )
    .await
    .unwrap()
    .unwrap();
    assert!(!updated.groups.last().unwrap().selectable);
}

#[tokio::test]
async fn switching_plans_while_connected_applies_each_plans_saved_member() {
    let (_dir, host, app) = fixture().await;
    let library = &app.shared._library;
    let original = library.state().borrow().routing.plan_id.clone().unwrap();
    let copy = library
        .profiles
        .create_plan("Copy", &original, "")
        .await
        .unwrap();
    let tunnel = &library.tunnel;
    let pick = &configuration::read(library).await.unwrap().groups[0];
    tunnel
        .choose(&tunnel.choice_key().unwrap(), pick, "Hong Kong")
        .unwrap();
    library.profiles.use_plan(&copy, &[]).await.unwrap();
    tunnel
        .choose(&tunnel.choice_key().unwrap(), pick, "Tokyo")
        .unwrap();
    app.tunnel.connect().await.unwrap();
    for (id, expected) in [(&original, "Hong Kong"), (&copy, "Tokyo")] {
        library.profiles.use_plan(id, &[]).await.unwrap();
        assert_eq!(host.list_groups().await.unwrap()[0].now, expected);
    }
    assert_eq!(host.count("select_proxy"), 0);
}

#[tokio::test]
async fn choices_travel_with_start_after_reopening() {
    let (dir, host, app) = fixture().await;
    let preview = offline_group(&app, |name| name == "Pick").await;
    assert_eq!(preview.groups[0].now, "Auto");
    app.home
        .select_proxy("Pick".into(), "Hong Kong".into())
        .await
        .unwrap();
    app.home
        .select_proxy("Auto".into(), "Tokyo".into())
        .await
        .unwrap_err();
    assert_eq!(app.home.panel().borrow().groups[0].now, "Hong Kong");
    assert_eq!(host.count("select_proxy"), 0);
    drop(app);
    let app = App::open(config(&dir, host.clone())).unwrap();
    assert_eq!(offline(&app).await.groups[0].now, "Hong Kong");
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    assert_eq!(host.count("select_proxy"), 0);
    assert_eq!(host.list_groups().await.unwrap()[0].now, "Hong Kong");
    app.home
        .select_proxy("Pick".into(), "Auto".into())
        .await
        .unwrap();
    app.tunnel.disconnect().await.unwrap();
    assert_eq!(offline(&app).await.groups[0].now, "Auto");
    app.tunnel.connect().await.unwrap();
    assert_eq!(host.list_groups().await.unwrap()[0].now, "Auto");
}

#[tokio::test]
async fn offline_choices_follow_the_plan_and_overrides_refresh_the_watch() {
    let (dir, _, app) = fixture().await;
    let library = &app.shared._library;
    let first = library.state().borrow().list.active.clone().unwrap();
    offline_group(&app, |name| name == "Pick").await;
    app.home
        .select_proxy("Pick".into(), "Hong Kong".into())
        .await
        .unwrap();
    let path = dir.file(
        "other.yaml",
        "proxies: [{name: Tokyo, type: ss}, {name: Hong Kong, type: ss}]
proxy-groups: [{name: Pick, type: select, proxies: [Tokyo, Hong Kong]}]
rules: ['MATCH,Pick']\n",
    );
    let list = library.profiles.import_file(&path).await.unwrap();
    let second = &list
        .profiles
        .iter()
        .find(|item| item.id != first)
        .unwrap()
        .id;
    let mut panel = app.home.panel();
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        library.profiles.activate(second).await.unwrap();
        panel
            .wait_for(|view| view.resolved_name("Pick") == Some("Hong Kong"))
            .await
            .unwrap();
        library.profiles.activate(&first).await.unwrap();
        panel
            .wait_for(|view| view.resolved_name("Pick") == Some("Hong Kong"))
            .await
            .unwrap();
        store::Profiles(&library.dependencies().db)
            .write_override(
                None,
                "proxy-groups: [{name: New, type: fallback, proxies: [DIRECT, REJECT]}]",
            )
            .unwrap();
        let view = panel
            .wait_for(|view| view.groups.first().is_some_and(|item| item.name == "New"))
            .await
            .unwrap();
        assert!(!view.groups[0].selectable);
        assert_eq!(view.groups[0].others, ["DIRECT", "REJECT"]);
    })
    .await
    .unwrap();
}

#[tokio::test]
async fn an_unread_profile_can_be_previewed_without_a_core() {
    let dir = TempDir::new();
    let host = Arc::new(Host::default());
    host.inner.set_core_available(false);
    let app = App::open(config(&dir, host.clone())).unwrap();
    let path = dir.file(
        "unread.yaml",
        "proxies: [{name: Tokyo, type: ss}]
proxy-groups: [{name: Pick, type: select, proxies: [Tokyo, DIRECT]}]
rules: ['MATCH,Pick']\n",
    );
    app.shared
        ._library
        .profiles
        .import_file(&path)
        .await
        .unwrap();
    assert_eq!(
        offline(&app).await.groups[0].regions[0].nodes[0].kind,
        "Shadowsocks"
    );
    let group = offline(&app).await.groups[0].name.clone();
    app.home.select_proxy(group, "DIRECT".into()).await.unwrap();
    assert_eq!(app.home.panel().borrow().groups[0].now, "DIRECT");
    assert_eq!(host.count("select_proxy"), 0);
}

#[tokio::test]
async fn disconnected_tcp_distinguishes_a_listener_from_a_closed_port() {
    let dir = TempDir::new();
    let host = Arc::new(Host::default());
    let app = App::open(config(&dir, host.clone())).unwrap();
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let open = listener.local_addr().unwrap().port();
    let closed = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    let path = dir.file(
        "ports.yaml",
        &format!(
            "proxies:
  - {{name: Tokyo A, type: ss, server: 127.0.0.1, port: {open}}}
  - {{name: Tokyo B, type: ss, server: 127.0.0.1, port: {closed}}}
proxy-groups: [{{name: Pick, type: select, proxies: [Tokyo A, Tokyo B]}}]
rules: ['MATCH,Pick']\n"
        ),
    );
    app.shared
        ._library
        .profiles
        .import_file(&path)
        .await
        .unwrap();
    offline(&app).await;
    assert_eq!(
        *app.home.delay_progress().borrow(),
        DelayProgress::default()
    );
    let result = app.home.test_delays(None).await.unwrap();
    assert_eq!(result.method, "tcp");
    assert!(result.fallback);
    assert_eq!(
        *app.home.delay_progress().borrow(),
        DelayProgress { done: 2, total: 2 }
    );
    let view = offline(&app).await;
    let nodes = &view.groups[0].regions[0].nodes;
    assert!(nodes[0].delay_ms.unwrap() > 0);
    assert_eq!(nodes[1].delay_ms, Some(0));
    assert_eq!(host.count("health_check"), 0);
    app.tunnel.set_mode(Mode::Global).await.unwrap();
    assert_eq!(app.home.panel().borrow().groups[0].name, "GLOBAL");
    app.tunnel.set_mode(Mode::Rule).await.unwrap();
    assert_eq!(view, *app.home.panel().borrow());
}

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
                icmp_delay_ms: None,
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
    panel(Mode::Rule, &groups(), DelayTest::Connect)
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
    wait_for_member(&host, "Hong Kong").await;
}
#[test]
fn regions_keep_the_subscription_order_with_other_last() {
    let pick = group(
        "Pick",
        "Selector",
        "Tokyo",
        &[
            ("Somewhere", "ss"),
            ("Tokyo", "ss"),
            ("香港 01", "ss"),
            ("Tokyo 2", "ss"),
        ],
    );
    let view = panel(Mode::Rule, &[pick], DelayTest::Connect);
    let regions = &view.groups[0].regions;
    assert_eq!(
        regions
            .iter()
            .map(|region| region.code.as_str())
            .collect::<Vec<_>>(),
        ["JP", "HK", "ZZ"]
    );
    assert_eq!(regions[0].nodes.len(), 2);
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
    assert_eq!(panel.borrow().groups[0].now, "Auto");
    app.home
        .select_proxy("Pick".into(), "Hong Kong".into())
        .await
        .unwrap();
    assert_eq!(panel.borrow().groups[0].now, "Hong Kong");
    let auto = panel.borrow().groups[0].auto_member.clone().unwrap();
    app.home.select_proxy("Pick".into(), auto).await.unwrap();
    assert_eq!(panel.borrow().groups[0].now, "Auto");
    let target = panel.borrow().resolved_name("Pick").unwrap().to_owned();
    assert_eq!(target, "Tokyo");
    app.home.select_proxy("Pick".into(), target).await.unwrap();
    assert_eq!(panel.borrow().groups[0].now, "Tokyo");
    wait_for_member(&host, "Tokyo").await;
}
#[test]
fn the_panel_follows_the_mode() {
    assert!(
        panel(Mode::Direct, &groups(), DelayTest::Connect)
            .groups
            .is_empty()
    );
    let names = |panel: &HomePanel| {
        panel
            .groups
            .iter()
            .map(|group| group.name.clone())
            .collect::<Vec<_>>()
    };
    let global = panel(Mode::Global, &groups(), DelayTest::Connect);
    assert_eq!(names(&global), ["GLOBAL", "Pick", "Auto"]);
    assert_eq!(global.resolved_name("GLOBAL"), Some("香港 01"));
    let mut held = groups();
    held[3].now = "DIRECT".into();
    held[3].proxies.extend(
        [("DIRECT", "Direct"), ("Auto", "URLTest")].map(|(name, kind)| Proxy {
            name: name.into(),
            kind: kind.into(),
            delay_ms: None,
            icmp_delay_ms: None,
            tcp_delay_ms: None,
        }),
    );
    let global = panel(Mode::Global, &held, DelayTest::Connect);
    assert_eq!(names(&global), ["GLOBAL", "Auto"]);
    assert_eq!(smart().groups.len(), 3);
}
#[test]
fn global_reaches_the_node_of_an_unmeasured_or_nested_automatic_group() {
    let global = |auto: ProxyGroup| {
        let groups = [
            group(
                "GLOBAL",
                "Selector",
                "Auto",
                &[
                    ("DIRECT", "Direct"),
                    ("Auto", "URLTest"),
                    ("Pick", "Selector"),
                    ("Video", "Selector"),
                    ("香港 01", "ss"),
                    ("Tokyo", "ss"),
                ],
            ),
            auto,
            group(
                "Pick",
                "Selector",
                "Tokyo",
                &[("香港 01", "ss"), ("Tokyo", "ss")],
            ),
            group("Video", "Selector", "Tokyo", &[("Tokyo", "ss")]),
        ];
        panel(Mode::Global, &groups, DelayTest::Connect)
    };
    let mut unmeasured = group("Auto", "URLTest", "", &[("香港 01", "ss"), ("Tokyo", "ss")]);
    for proxy in &mut unmeasured.proxies {
        proxy.delay_ms = None;
    }
    let view = global(unmeasured);
    assert_eq!(view.groups[1].now, "香港 01");
    assert!(view.groups[1].regions[0].nodes[0].selected);
    assert_eq!(view.resolved_name("GLOBAL"), Some("香港 01"));
    let view = global(group(
        "Auto",
        "URLTest",
        "Pick",
        &[("Pick", "Selector"), ("Tokyo", "ss")],
    ));
    assert_eq!(
        view.groups
            .iter()
            .map(|group| group.name.as_str())
            .collect::<Vec<_>>(),
        ["GLOBAL", "Auto", "Pick"]
    );
    assert_eq!(view.resolved_name("GLOBAL"), Some("Tokyo"));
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
    assert!(host.count("test_delay") > 0);
    let raw = host.list_groups().await.unwrap();
    let pick = raw.iter().find(|group| group.name == "Pick").unwrap();
    assert!(pick.proxies.iter().any(|p| p.tcp_delay_ms.is_some()));
    assert_eq!(
        *app.home.panel().borrow(),
        panel(Mode::Rule, &raw, DelayTest::Tcp)
    );
    assert_eq!(
        panel(Mode::Rule, &groups(), DelayTest::Tcp).groups[0].regions[0].nodes[0].delay_ms,
        None
    );
}

#[tokio::test(start_paused = true)]
async fn local_place_retries_failures_and_refreshes_on_return_to_idle() {
    use tokio::time::{Duration, Instant};
    let (_dir, _, app) = fixture().await;
    let (state, receiver) = watch::channel(app.tunnel.state().borrow().clone());
    let (_network, changes) = watch::channel(());
    let (attempts, mut calls) = tokio::sync::mpsc::unbounded_channel();
    let mut count = 0;
    tokio::spawn(local::monitor_idle(receiver, changes, move |_| {
        count += 1;
        attempts.send(Instant::now()).unwrap();
        async move {
            if count < 3 {
                Err(AppError::new("network", "offline", true))
            } else {
                Ok(Place {
                    ip: std::net::IpAddr::from([198, 51, 100, 23]),
                    country: "CN".into(),
                    city: None,
                    latitude: None,
                    longitude: None,
                })
            }
        }
    }));
    let first = calls.recv().await.unwrap();
    assert_eq!(calls.recv().await.unwrap() - first, Duration::from_secs(30));
    assert_eq!(calls.recv().await.unwrap() - first, Duration::from_secs(90));
    state.send_modify(|s| s.phase = Phase::Connected);
    tokio::time::advance(Duration::from_secs(3600)).await;
    tokio::task::yield_now().await;
    assert!(calls.try_recv().is_err());
    state.send_modify(|s| s.phase = Phase::Idle);
    let now = Instant::now();
    assert_eq!(calls.recv().await.unwrap(), now);
}

async fn wait_for_member(host: &Host, member: &str) {
    tokio::time::timeout(std::time::Duration::from_secs(4), async {
        while host.list_groups().await.unwrap()[0].now != member {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
}

async fn pending_pick(app: &App, host: &Host) {
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    host.inner.fail_next(
        testkit::Op::SelectProxy,
        client::KernelError {
            code: client::ErrorCode::Timeout,
            message: "timeout".into(),
            retryable: true,
            args: Default::default(),
        },
    );
    app.home
        .select_proxy("Pick".into(), "Hong Kong".into())
        .await
        .unwrap();
    assert_eq!(app.home.panel().borrow().groups[0].now, "Hong Kong");
    assert_eq!(
        app.shared
            ._library
            .tunnel
            .preview_config()
            .unwrap()
            .options
            .selections["Pick"],
        "Hong Kong"
    );
    tokio::time::timeout(std::time::Duration::from_secs(2), async {
        while host.count("select_proxy") == 0 {
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
    assert_eq!(host.list_groups().await.unwrap()[0].now, "Auto");
}

#[tokio::test]
async fn a_saved_choice_survives_a_stale_refresh_and_retries() {
    let (_dir, host, app) = fixture().await;
    pending_pick(&app, &host).await;
    app.tunnel.refresh().await.unwrap();
    assert_eq!(app.home.panel().borrow().groups[0].now, "Hong Kong");
    assert!(app.home.panel().borrow().groups[0].applying);
    let mut updates = app.home.panel();
    tokio::time::timeout(
        std::time::Duration::from_secs(4),
        updates.wait_for(|p| !p.groups[0].applying),
    )
    .await
    .unwrap()
    .unwrap();
    app.tunnel.refresh().await.unwrap();
    assert_eq!(app.home.panel().borrow().groups[0].now, "Hong Kong");
    wait_for_member(&host, "Hong Kong").await;
    assert_eq!(host.count("select_proxy"), 2);
}

#[tokio::test]
async fn a_new_choice_supersedes_the_retry() {
    let (_dir, host, app) = fixture().await;
    pending_pick(&app, &host).await;
    app.home
        .select_proxy("Pick".into(), "Tokyo".into())
        .await
        .unwrap();
    wait_for_member(&host, "Tokyo").await;
    let calls = host.count("select_proxy");
    tokio::time::sleep(std::time::Duration::from_millis(400)).await;
    assert_eq!(host.list_groups().await.unwrap()[0].now, "Tokyo");
    assert_eq!(host.count("select_proxy"), calls);
}

#[tokio::test]
async fn stopping_abandons_the_retry_but_keeps_the_choice() {
    let (_dir, host, app) = fixture().await;
    pending_pick(&app, &host).await;
    app.tunnel.disconnect().await.unwrap();
    let tunnel = &app.shared._library.tunnel;
    assert!(
        tunnel
            .pending_choices(&tunnel.choice_key().unwrap())
            .is_empty()
    );
    let calls = host.count("select_proxy");
    app.tunnel.connect().await.unwrap();
    assert_eq!(host.count("select_proxy"), calls);
    assert_eq!(host.list_groups().await.unwrap()[0].now, "Hong Kong");
}

#[tokio::test]
async fn unknown_groups_and_members_are_not_saved() {
    let (_dir, host, app) = fixture().await;
    offline_group(&app, |name| name == "Pick").await;
    for (group, member) in [("Pick", "missing"), ("missing", "Tokyo")] {
        assert!(
            app.home
                .select_proxy(group.into(), member.into())
                .await
                .is_err()
        );
    }
    assert!(
        app.shared
            ._library
            .tunnel
            .preview_config()
            .unwrap()
            .options
            .selections
            .is_empty()
    );
    assert_eq!(host.count("select_proxy"), 0);
}

#[tokio::test]
async fn global_accepts_a_member_group() {
    let (_dir, host, app) = fixture().await;
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    app.tunnel.set_mode(Mode::Global).await.unwrap();
    app.home
        .select_proxy("GLOBAL".into(), "Pick".into())
        .await
        .unwrap();
    assert_eq!(app.home.panel().borrow().groups[0].now, "Pick");
    tokio::time::timeout(std::time::Duration::from_secs(2), async {
        while host.list_groups().await.unwrap().last().unwrap().now != "Pick" {
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
}

#[tokio::test]
async fn a_kernel_report_retires_the_overlay_before_the_next_retry() {
    let (_dir, host, app) = fixture().await;
    pending_pick(&app, &host).await;
    host.select_proxy("Pick", "Hong Kong").await.unwrap();
    app.tunnel.refresh().await.unwrap();
    host.select_proxy("Pick", "Tokyo").await.unwrap();
    app.tunnel.refresh().await.unwrap();
    assert_eq!(app.home.panel().borrow().groups[0].now, "Tokyo");
}

#[tokio::test]
async fn region_follow_reopens_and_manual_selection_clears_it() {
    let (dir, host, app) = fixture().await;
    offline_group(&app, |n| n == "Pick").await;
    app.home
        .choose_region("Pick".into(), "HK".into())
        .await
        .unwrap();
    assert_eq!(app.home.panel().borrow().groups[0].now, "Hong Kong");
    drop(app);
    let app = App::open(config(&dir, host.clone())).unwrap();
    assert_eq!(offline(&app).await.groups[0].follow.as_deref(), Some("HK"));
    app.home
        .select_proxy("Pick".into(), "Tokyo".into())
        .await
        .unwrap();
    assert_eq!(app.home.panel().borrow().groups[0].follow, None);
    app.home
        .choose_region("Pick".into(), "HK".into())
        .await
        .unwrap();
    let mut view = app.home.panel();
    store::Profiles(&app.shared._library.dependencies().db)
        .write_override(
            None,
            "proxy-groups: [{name: Pick, type: select, proxies: [Tokyo]}]",
        )
        .unwrap();
    tokio::time::timeout(
        std::time::Duration::from_secs(5),
        view.wait_for(|p| {
            p.groups
                .first()
                .is_some_and(|g| g.follow.is_none() && g.now == "Tokyo")
        }),
    )
    .await
    .unwrap()
    .unwrap();
}

#[tokio::test]
async fn targeted_kernel_probes_do_not_report_progress() {
    let (_dir, host, app) = fixture().await;
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    app.shared
        ._settings
        .update(store::SettingsPatch {
            delay_test: Some("icmp".into()),
            ..Default::default()
        })
        .unwrap();
    let progress = app.home.delay_progress();
    app.home.test_nodes(vec!["Tokyo".into()]).await.unwrap();
    assert!(!progress.has_changed().unwrap());
    assert_eq!(host.count("test_delay"), 1);
    let view = app.home.panel().borrow().clone();
    for node in view.groups[0].regions.iter().flat_map(|r| &r.nodes) {
        assert_eq!(node.delay_ms.is_some(), node.name == "Tokyo");
    }
}

#[tokio::test]
async fn follow_switches_to_the_only_measured_node() {
    let dir = TempDir::new();
    let host = Arc::new(Host::default());
    let app = App::open(config(&dir, host.clone())).unwrap();
    let path = dir.file(
        "region.yaml",
        "proxies: [{name: Tokyo A, type: ss}, {name: Tokyo B, type: ss}]
proxy-groups: [{name: Pick, type: select, proxies: [Tokyo A, Tokyo B]}]
rules: ['MATCH,Pick']\n",
    );
    app.shared
        ._library
        .profiles
        .import_file(&path)
        .await
        .unwrap();
    app.shared
        ._library
        .profiles
        .use_plan("subscription", &[])
        .await
        .unwrap();
    app.shared
        ._settings
        .update(store::SettingsPatch {
            delay_test: Some("tcp".into()),
            ..Default::default()
        })
        .unwrap();
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    app.home
        .choose_region("Pick".into(), "JP".into())
        .await
        .unwrap();
    assert_eq!(app.home.panel().borrow().groups[0].now, "Tokyo A");
    app.home.test_nodes(vec!["Tokyo B".into()]).await.unwrap();
    let view = app.home.panel().borrow().clone();
    assert_eq!(view.groups[0].now, "Tokyo B");
    assert_eq!(view.groups[0].follow.as_deref(), Some("JP"));
    wait_for_member(&host, "Tokyo B").await;
}

#[tokio::test]
async fn offline_targeted_icmp_uses_the_saved_method_or_tcp_fallback() {
    let dir = TempDir::new();
    let app = App::open(config(&dir, Arc::new(Host::default()))).unwrap();
    let path = dir.file(
        "offline.yaml",
        "proxies:
  - {name: Tokyo A, type: ss, server: 127.0.0.1, port: 1}
  - {name: Tokyo B, type: ss, server: 127.0.0.1, port: 2}
",
    );
    app.shared
        ._library
        .profiles
        .import_file(&path)
        .await
        .unwrap();
    offline(&app).await;
    let id = app.shared._library.state().borrow().list.profiles[0]
        .id
        .clone();
    latency_revision(&app, &id, 1).await;
    app.shared
        ._settings
        .update(store::SettingsPatch {
            delay_test: Some("icmp".into()),
            url_test_timeout: Some(1),
            ..Default::default()
        })
        .unwrap();
    let progress = app.home.delay_progress();
    let result = app.home.test_nodes(vec!["Tokyo A".into()]).await.unwrap();
    assert_eq!(result.method, if result.fallback { "tcp" } else { "icmp" });
    assert!(!progress.has_changed().unwrap());
    let panel = app.home.panel().borrow().clone();
    let nodes = &panel.groups[0].regions[0].nodes;
    assert!(nodes[0].delay_ms.is_some() && nodes[0].tested_at.is_some());
    assert!(nodes[1].delay_ms.is_none() && nodes[1].tested_at.is_none());
}

#[test]
fn a_region_lists_its_fastest_nodes_first_and_unmeasured_ones_last() {
    let delays = [
        ("香港 01", None),
        ("香港 02", Some(90)),
        ("香港 03", Some(0)),
        ("香港 04", Some(40)),
    ];
    let pick = ProxyGroup {
        name: "Pick".into(),
        kind: "Selector".into(),
        now: "香港 01".into(),
        proxies: delays
            .iter()
            .map(|&(name, delay_ms)| Proxy {
                name: name.into(),
                kind: "ss".into(),
                delay_ms,
                tcp_delay_ms: None,
                icmp_delay_ms: None,
            })
            .collect(),
    };
    let order = |panel: &HomePanel| {
        panel.groups[0].regions[0]
            .nodes
            .iter()
            .map(|node| node.name.clone())
            .collect::<Vec<_>>()
    };
    let view = panel(Mode::Rule, std::slice::from_ref(&pick), DelayTest::Connect);
    assert_eq!(order(&view), ["香港 04", "香港 02", "香港 01", "香港 03"]);
    let listed = project(
        Mode::Rule,
        &[pick],
        DelayTest::Connect,
        PanelSource::Kernel,
        &Members::default(),
    );
    assert_eq!(order(&listed), ["香港 01", "香港 02", "香港 03", "香港 04"]);
}

#[tokio::test]
async fn turning_latency_sorting_off_lists_nodes_in_subscription_order() {
    let dir = TempDir::new();
    let app = App::open(config(&dir, Arc::new(Host::default()))).unwrap();
    let path = dir.file(
        "tokyo.yaml",
        "proxies: [{name: Tokyo A, type: ss}, {name: Tokyo B, type: ss}, {name: Tokyo C, type: ss}, {name: Tokyo D, type: ss}]\n",
    );
    app.shared
        ._library
        .profiles
        .import_file(&path)
        .await
        .unwrap();
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    app.home.test_delays(None).await.unwrap();
    let tokyo = |panel: &HomePanel| {
        panel
            .groups
            .iter()
            .flat_map(|group| &group.regions)
            .find(|region| region.nodes.len() == 4)
            .map(|region| region.nodes.clone())
            .unwrap_or_default()
    };
    let measured = tokyo(&app.home.panel().borrow());
    assert_eq!(measured.len(), 4);
    assert!(
        measured
            .windows(2)
            .all(|pair| pair[0].delay_ms <= pair[1].delay_ms)
    );
    app.settings
        .update(SettingsPatch {
            sort_by_latency: Some(false),
            ..Default::default()
        })
        .await
        .unwrap();
    assert!(!app.settings.settings().borrow().sort_by_latency);
    let mut panel = app.home.panel();
    tokio::time::timeout(
        std::time::Duration::from_secs(5),
        panel.wait_for(|value| {
            tokyo(value)
                .iter()
                .map(|node| node.name.as_str())
                .eq(["Tokyo A", "Tokyo B", "Tokyo C", "Tokyo D"])
        }),
    )
    .await
    .unwrap()
    .unwrap();
}

pub(super) async fn latency_revision(app: &App, id: &store::ProfileId, expected: u64) {
    let mut view = app.profiles.view();
    let updated = tokio::time::timeout(
        std::time::Duration::from_secs(5),
        view.wait_for(|view| {
            view.rows
                .iter()
                .any(|row| row.id == id.as_str() && row.latency_revision >= expected)
        }),
    )
    .await
    .unwrap()
    .unwrap();
    assert_eq!(
        updated
            .rows
            .iter()
            .find(|row| row.id == id.as_str())
            .unwrap()
            .latency_revision,
        expected
    );
}

#[tokio::test]
async fn stored_delay_follows_the_endpoint_across_plans_pool_changes_and_restart() {
    let dir = TempDir::new();
    let host = Arc::new(Host::default());
    let app = App::open(config(&dir, host.clone())).unwrap();
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let path = dir.file(
        "first.yaml",
        &format!(
            "proxies: [{{name: Tokyo, type: ss, server: 127.0.0.1, port: {port}}}]
proxy-groups: [{{name: Pick, type: select, proxies: [Tokyo]}}]
rules: ['MATCH,Pick']\n"
        ),
    );
    let library = &app.shared._library;
    let first = library.profiles.import_file(&path).await.unwrap().profiles[0]
        .id
        .clone();
    latency_revision(&app, &first, 1).await;
    let measured = library.profiles.nodes(&first).await.unwrap().remove(0);
    let (delay, tested_at) = (measured.delay_ms.unwrap(), measured.tested_at);
    assert!(delay > 0 && tested_at.is_some());
    drop(listener);
    let check = |panel: &HomePanel| {
        assert!(
            panel
                .groups
                .iter()
                .flat_map(|g| &g.regions)
                .flat_map(|r| &r.nodes)
                .any(|node| node.name == "Tokyo"
                    && node.delay_ms == Some(delay)
                    && node.tested_at == tested_at)
        );
    };
    let key = library.tunnel.choice_key();
    library
        .profiles
        .use_plan("subscription", &[])
        .await
        .unwrap();
    assert_ne!(key, library.tunnel.choice_key());
    check(&offline_group(&app, |name| name == "Pick").await);
    library.profiles.use_plan("default", &[]).await.unwrap();
    let path = dir.file(
        "second.yaml",
        "proxies: [{name: London, type: ss, server: 127.0.0.1, port: 1}]\n",
    );
    let second = library
        .profiles
        .import_file(&path)
        .await
        .unwrap()
        .profiles
        .into_iter()
        .find(|p| p.id != first)
        .unwrap()
        .id;
    latency_revision(&app, &second, 1).await;
    library.profiles.set_in_pool(&second, false).await.unwrap();
    app.tunnel.session.panel.refresh(false, true).await.unwrap();
    check(&app.home.panel().borrow());
    let result = app.profiles.test(second.as_str().into()).await.unwrap();
    assert!(result.fallback);
    assert_eq!(result.method, "tcp");
    latency_revision(&app, &second, 2).await;
    assert_eq!(
        library.profiles.nodes(&second).await.unwrap()[0].delay_ms,
        Some(0)
    );
    library.profiles.set_in_pool(&second, true).await.unwrap();
    latency_revision(&app, &second, 3).await;
    app.tunnel.session.panel.refresh(false, true).await.unwrap();
    check(&app.home.panel().borrow());
    drop(app);
    let app = App::open(config(&dir, host)).unwrap();
    check(&offline(&app).await);
    let kept = app.shared._library.profiles.nodes(&first).await.unwrap();
    assert_eq!(
        (kept[0].delay_ms, kept[0].tested_at),
        (Some(delay), tested_at)
    );
}

#[tokio::test]
async fn live_import_update_and_enable_each_probe_once() {
    let (dir, host, app) = fixture().await;
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    let profiles = &app.shared._library.profiles;
    profiles.use_plan("default", &[]).await.unwrap();
    let path = dir.file(
        "extra.yaml",
        "proxies: [{name: Tokyo, type: ss, server: 127.0.0.1, port: 1234}]\n",
    );
    let before = host.count("test_delay");
    let list = profiles.import_file(&path).await.unwrap();
    let id = &list.profiles.iter().find(|p| p.name == "extra").unwrap().id;
    latency_revision(&app, id, 1).await;
    assert_eq!(host.count("test_delay"), before + 1);
    std::fs::write(
        &path,
        "proxies: [{name: Tokyo, type: ss, server: 127.0.0.1, port: 4321}]\n",
    )
    .unwrap();
    profiles.update(id).await.unwrap();
    latency_revision(&app, id, 2).await;
    assert_eq!(host.count("test_delay"), before + 2);
    assert!(
        store::Latencies::read(&app.shared.db)
            .unwrap()
            .delay(&regions::key("ss", "127.0.0.1", 1234), "connect")
            .is_none()
    );
    profiles.set_enabled(id, false).await.unwrap();
    profiles.set_enabled(id, true).await.unwrap();
    latency_revision(&app, id, 3).await;
    assert_eq!(host.count("test_delay"), before + 3);
    assert!(profiles.nodes(id).await.unwrap()[0].delay_ms.unwrap() > 0);

    app.tunnel.session.panel.quiet().await;
    let composed = app
        .shared
        ._library
        .state()
        .borrow()
        .report
        .as_ref()
        .unwrap()
        .nodes
        .iter()
        .find(|node| node.source_id == id.as_str())
        .unwrap()
        .name
        .clone();
    assert_ne!(composed, "Tokyo");
    let tcp = host
        .test_delay(&composed, DelayTest::Tcp, "", 1000)
        .await
        .unwrap();
    app.tunnel.session.panel.refresh(true, true).await.unwrap();
    app.shared
        ._settings
        .update(store::SettingsPatch {
            delay_test: Some("tcp".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(profiles.nodes(id).await.unwrap()[0].delay_ms, Some(tcp));
    app.tunnel.disconnect().await.unwrap();
    assert!(
        offline(&app)
            .await
            .groups
            .iter()
            .flat_map(|group| &group.regions)
            .flat_map(|region| &region.nodes)
            .any(|node| node.name == composed && node.delay_ms == Some(tcp))
    );
}

/// An app with a pool whose WARP exit is registered and on, going through the group `via`.
async fn with_warp(via: &str) -> (TempDir, Arc<Host>, Arc<App>) {
    let dir = TempDir::new();
    let host = Arc::new(Host::default());
    let app = App::open(config(&dir, host.clone())).unwrap();
    let path = dir.file(
        "pool.yaml",
        "proxies: [{name: Tokyo, type: ss}, {name: Hong Kong, type: vmess}]\n",
    );
    let library = &app.shared._library;
    library.profiles.import_file(&path).await.unwrap();
    app.set_foreground(true);
    app.tunnel.connect().await.unwrap();
    library
        .tunnel
        .register_warp(via, "masque-h2", false)
        .await
        .unwrap();
    app.tunnel.disconnect().await.unwrap();
    warp(&app, via, true).await;
    (dir, host, app)
}

async fn warp(app: &App, via: &str, enabled: bool) {
    let document = serde_json::json!({"warp":{"enabled":enabled,"via":via,"protocol":"masque-h2"}});
    app.settings
        .update(crate::SettingsPatch {
            network_settings: Some(document.to_string()),
            ..Default::default()
        })
        .await
        .unwrap();
}

async fn main_group(app: &App, test: impl Fn(&Group) -> bool) -> HomePanel {
    let mut panel = app.home.panel();
    tokio::time::timeout(
        std::time::Duration::from_secs(5),
        panel.wait_for(|panel| {
            panel
                .groups
                .iter()
                .find(|group| group.kind == "Selector")
                .is_some_and(&test)
        }),
    )
    .await
    .unwrap()
    .unwrap()
    .clone()
}

fn nodes(group: &Group) -> Vec<&str> {
    group
        .regions
        .iter()
        .flat_map(|region| &region.nodes)
        .map(|node| node.name.as_str())
        .collect()
}

#[tokio::test]
async fn warp_stands_beside_the_nodes_of_the_groups_chosen_by_hand() {
    let (_dir, _host, app) = with_warp("Auto").await;
    let mut preview = main_group(&app, |group| group.warp.is_some()).await;
    assert_eq!(preview.source, PanelSource::Configuration);
    for group in &preview.groups {
        let member = group.warp.as_ref().map(|warp| warp.available);
        assert_eq!(member, group.selectable.then_some(true), "{}", group.name);
        let warp = &preview.groups[0].warp.as_ref().unwrap().name;
        assert!(!nodes(group).contains(&warp.as_str()));
        assert!(!group.others.contains(warp));
        assert_ne!(group.auto_member.as_ref(), Some(warp));
        assert_ne!(&group.now, warp);
    }
    app.tunnel.connect().await.unwrap();
    preview.source = PanelSource::Kernel;
    assert_eq!(preview, *app.home.panel().borrow());
}

#[tokio::test]
async fn the_group_warp_goes_through_shows_it_as_unavailable() {
    let (_dir, _host, app) = with_warp("proxy").await;
    let panel = main_group(&app, |group| group.warp.is_some()).await;
    let group = &panel.groups[0];
    let warp = group.warp.clone().unwrap();
    assert!(!warp.available);
    assert!(
        app.home
            .select_proxy(group.name.clone(), warp.name)
            .await
            .is_err()
    );
}

#[tokio::test]
async fn a_choice_of_warp_gives_way_while_warp_is_off() {
    let (_dir, _host, app) = with_warp("Auto").await;
    let panel = main_group(&app, |group| group.warp.is_some()).await;
    let (group, before) = (panel.groups[0].name.clone(), panel.groups[0].now.clone());
    let name = panel.groups[0].warp.clone().unwrap().name;
    app.tunnel.connect().await.unwrap();
    app.home
        .select_proxy(group.clone(), name.clone())
        .await
        .unwrap();
    main_group(&app, |group| group.now == name).await;
    warp(&app, "Auto", false).await;
    let panel = main_group(&app, |group| group.warp.is_none()).await;
    assert_eq!(panel.groups[0].now, before);
    warp(&app, "Auto", true).await;
    main_group(&app, |group| group.now == name).await;
}

#[tokio::test]
async fn checking_warp_tells_where_it_leaves() {
    let (_dir, host, app) = with_warp("Auto").await;
    let panel = main_group(&app, |group| group.warp.is_some()).await;
    let name = panel.groups[0].warp.clone().unwrap().name;
    app.tunnel.connect().await.unwrap();
    assert_eq!(
        app.home.check_warp().await.unwrap_err().code,
        "warp_unreachable"
    );
    host.inner.set_fetch(
        &name,
        net::trace::THROUGH_NODE[0],
        client::Fetched {
            status: 200,
            body: b"ip=203.0.113.9\nloc=JP\nwarp=on\n".to_vec(),
            ..Default::default()
        },
    );
    let check = app.home.check_warp().await.unwrap();
    assert_eq!(
        (check.ip.as_str(), check.country.as_str()),
        ("203.0.113.9", "JP")
    );
    let mut places = app.home.watch_exit_places();
    let places = tokio::time::timeout(
        std::time::Duration::from_secs(5),
        places.wait_for(|places| places.iter().any(|place| place.name == name)),
    )
    .await
    .unwrap()
    .unwrap();
    assert_eq!(places.len(), 1);
}

#[tokio::test]
async fn where_warp_leaves_is_asked_again_when_what_it_goes_through_changes() {
    let (_dir, host, app) = with_warp("Auto").await;
    let panel = main_group(&app, |group| group.warp.is_some()).await;
    let (group, name) = (
        panel.groups[0].name.clone(),
        panel.groups[0].warp.clone().unwrap().name,
    );
    let leaves = |country: &str| {
        host.inner.set_fetch(
            &name,
            net::trace::THROUGH_NODE[0],
            client::Fetched {
                status: 200,
                body: format!("ip=203.0.113.9\nloc={country}\nwarp=on\n").into_bytes(),
                ..Default::default()
            },
        );
    };
    let placed = async |country: &str| {
        let mut places = app.home.watch_exit_places();
        tokio::time::timeout(
            std::time::Duration::from_secs(5),
            places.wait_for(|places| {
                places
                    .iter()
                    .any(|place| place.name == name && place.country == country)
            }),
        )
        .await
        .unwrap_or_else(|_| panic!("WARP is not shown in {country}"))
        .unwrap();
    };
    let following = tokio::spawn(app.home.placing.clone().run());
    leaves("JP");
    app.tunnel.connect().await.unwrap();
    app.home.select_proxy(group, name.clone()).await.unwrap();
    placed("JP").await;
    leaves("US");
    warp(&app, "region:JP", true).await;
    placed("US").await;
    leaves("SG");
    tokio::time::pause();
    tokio::time::advance(std::time::Duration::from_secs(31 * 60)).await;
    tokio::time::resume();
    placed("SG").await;
    following.abort();
}
