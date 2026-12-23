use super::*;
use client::{
    Capabilities, Connection, DelayTest, ErrorCode, HostInfo, HostStatus, LogEntry, LogLevel, Mode,
    ProxyGroup, Takeover, TrafficSample,
};
use std::sync::atomic::{AtomicBool, Ordering};
use store::SettingsPatch;

const REFUSED: &str = "Your subscription has expired\n";

struct Host {
    kernel: Arc<FakeKernel>,
    config: SyncMutex<Option<TunnelConfig>>,
    recovering: SyncMutex<bool>,
    development: bool,
    reject: SyncMutex<Option<ErrorCode>>,
    started: tokio::sync::Notify,
    maintenance: SyncMutex<Vec<Duration>>,
    sharing_current: SyncMutex<Option<bool>>,
}

fn failure(code: ErrorCode) -> KernelError {
    KernelError {
        code,
        message: "host refused".into(),
        retryable: false,
        args: Default::default(),
    }
}

impl Host {
    fn attach(scene: &mut Scene, development: bool) -> Arc<Self> {
        let host = Arc::new(Self {
            kernel: scene.kernel.clone(),
            config: Default::default(),
            recovering: Default::default(),
            development,
            reject: Default::default(),
            started: Default::default(),
            maintenance: Default::default(),
            sharing_current: Default::default(),
        });
        scene.reopen_with(host.clone());
        host
    }
    fn config(&self) -> TunnelConfig {
        self.config.lock().unwrap().clone().unwrap()
    }
    fn check(&self, config: &TunnelConfig) -> Result<(), KernelError> {
        let options = &config.options;
        if let Some(code) = self.reject.lock().unwrap().take() {
            return Err(failure(code));
        }
        if self.development && (options.tun_enabled || options.system_proxy_enabled) {
            return Err(failure(ErrorCode::UnsupportedMethod));
        }
        if options.mixed_port == 1081 {
            return Err(failure(ErrorCode::InboundFailed));
        }
        Ok(())
    }
}

#[async_trait::async_trait]
impl KernelBackend for Host {
    async fn deactivate_extension(&self, limit: Duration) -> Result<(), KernelError> {
        self.maintenance.lock().unwrap().push(limit);
        Ok(())
    }
    async fn set_sharing_current(&self, current: bool) -> Result<(), KernelError> {
        if let Some(note) = &mut *self.sharing_current.lock().unwrap() {
            *note = current;
        }
        Ok(())
    }
    async fn sharing_current(&self) -> Result<Option<bool>, KernelError> {
        Ok(*self.sharing_current.lock().unwrap())
    }
    async fn close(&self) {
        self.kernel.close().await;
    }
    fn capabilities(&self) -> Capabilities {
        self.kernel.capabilities()
    }
    fn core_available(&self) -> bool {
        self.kernel.core_available()
    }
    async fn get_info(&self) -> Result<HostInfo, KernelError> {
        self.kernel.get_info().await
    }
    async fn get_status(&self) -> Result<HostStatus, KernelError> {
        let mut status = self.kernel.get_status().await?;
        if *self.recovering.lock().unwrap() {
            status.state = RunState::Stopped;
            status.recovery_state = client::RecoveryState::WaitingNetwork;
            status.tun_enabled = false;
            status.system_proxy_enabled = false;
        }
        Ok(status)
    }
    async fn prepare_start(&self, options: &RunOptions) -> Result<(), KernelError> {
        self.kernel.prepare_start(options).await
    }
    async fn validate(
        &self,
        config: &TunnelConfig,
    ) -> Result<Option<CompositionReport>, KernelError> {
        self.kernel.validate(config).await
    }
    async fn inspect_source(
        &self,
        yaml: &str,
        filter: &str,
    ) -> Result<SourceInspection, KernelError> {
        self.kernel.inspect_source(yaml, filter).await
    }
    async fn start(&self, config: &TunnelConfig) -> Result<Option<CompositionReport>, KernelError> {
        self.check(config)?;
        self.started.notify_one();
        tokio::task::yield_now().await;
        let report = self.kernel.start(config).await?;
        *self.config.lock().unwrap() = Some(config.clone());
        Ok(report)
    }
    async fn reload(
        &self,
        config: &TunnelConfig,
    ) -> Result<Option<CompositionReport>, KernelError> {
        self.check(config)?;
        let report = self.kernel.reload(config).await?;
        *self.config.lock().unwrap() = Some(config.clone());
        Ok(report)
    }
    async fn stop(&self) -> Result<(), KernelError> {
        self.kernel.stop().await
    }
    async fn set_system_proxy(&self, on: bool) -> Result<(), KernelError> {
        if self.development && on {
            return Err(failure(ErrorCode::UnsupportedMethod));
        }
        self.kernel.set_system_proxy(on).await
    }
    async fn set_mode(&self, mode: Mode) -> Result<(), KernelError> {
        self.kernel.set_mode(mode).await
    }
    async fn list_groups(&self) -> Result<Vec<ProxyGroup>, KernelError> {
        self.kernel.list_groups().await
    }
    async fn select_proxy(&self, group: &str, proxy: &str) -> Result<(), KernelError> {
        self.kernel.select_proxy(group, proxy).await
    }
    async fn test_delay(
        &self,
        name: &str,
        test: client::DelayTest,
        url: &str,
        timeout_ms: u32,
    ) -> Result<u32, KernelError> {
        self.kernel.test_delay(name, test, url, timeout_ms).await
    }
    async fn health_check(&self, group: &str, test: DelayTest) -> Result<(), KernelError> {
        self.kernel.health_check(group, test).await
    }
    async fn poll_traffic(&self) -> Result<Vec<TrafficSample>, KernelError> {
        self.kernel.poll_traffic().await
    }
    async fn poll_connections(&self) -> Result<Vec<Connection>, KernelError> {
        self.kernel.poll_connections().await
    }
    async fn close_connection(&self, id: &str) -> Result<(), KernelError> {
        self.kernel.close_connection(id).await
    }
    async fn close_all_connections(&self) -> Result<(), KernelError> {
        self.kernel.close_all_connections().await
    }
    async fn poll_logs(&self, level: LogLevel) -> Result<Vec<LogEntry>, KernelError> {
        self.kernel.poll_logs(level).await
    }
}

async fn setup(body: &str, available: bool, development: bool) -> (Scene, Arc<Host>) {
    let mut scene = Scene::new(body, "en-US");
    scene.kernel.set_core_available(available);
    let host = Host::attach(&mut scene, development);
    scene.import().await;
    (scene, host)
}

async fn add(scene: &Scene, body: &str) {
    scene.fetch.response.lock().unwrap().as_mut().unwrap().body = body.as_bytes().to_vec();
    scene
        .library
        .profiles
        .import_url(request("https://other.example/b"))
        .await
        .unwrap();
}

#[tokio::test]
async fn an_import_without_a_core_is_stored_unread_and_read_at_connect() {
    let (mut scene, host) = setup(RULES, false, false).await;
    let before = scene.state();
    assert!(before.list.profiles[0].unread);
    assert_eq!(before.list.profiles[0].proxy_count, None);
    assert!(before.list.active.is_none() && before.routing.mode.is_none());
    assert!(scene.kernel.recorder().calls().is_empty());
    scene.library.tunnel.start().await.unwrap();
    assert_eq!(
        scene.kernel.recorder().calls(),
        ["prepare_start", "inspect_source", "validate", "start"]
    );
    assert!(
        matches!(host.config().source, ConfigSource::Composition(plan) if plan.sources[0].yaml == RULES)
    );
    scene.reopen();
    let state = scene.state();
    let profile = &state.list.profiles[0];
    assert!(!profile.unread);
    assert_eq!(profile.proxy_count, Some(1));
    assert_eq!(state.list.active.as_ref(), Some(&profile.id));
    assert_eq!(state.routing.mode.as_deref(), Some("plan"));
}

#[tokio::test]
async fn a_profile_in_use_the_core_refuses_takes_the_tunnel_down() {
    let (scene, host) = setup(REFUSED, false, false).await;
    assert_eq!(
        scene.library.tunnel.start().await.unwrap_err().code,
        ProfileCode::InvalidConfig
    );
    assert!(!host.core_available());
    assert!(host.config.lock().unwrap().is_none());
    let list = scene.state().list;
    assert!(list.profiles[0].unread && list.update_failed.contains(&list.profiles[0].id));
}

#[tokio::test]
async fn another_refused_profile_is_marked_and_left_out() {
    let (scene, host) = setup(NODES, false, false).await;
    add(&scene, REFUSED).await;
    scene.library.tunnel.start().await.unwrap();
    let state = scene.state();
    assert_eq!(state.routing.mode.as_deref(), Some("plan"));
    let nodes = &state.list.profiles[0];
    let broken = &state.list.profiles[1];
    assert!(!nodes.unread && broken.unread);
    assert_eq!(nodes.proxy_count, Some(2));
    assert!(state.list.update_failed.contains(&broken.id));
    let ConfigSource::Composition(plan) = host.config().source else {
        panic!()
    };
    assert_eq!(plan.sources.len(), 1);
    assert_eq!(plan.sources[0].id, nodes.id.as_str());
}

#[tokio::test]
async fn without_a_core_changes_are_stored_and_start_checks_them() {
    let (scene, host) = setup(NODES, false, false).await;
    let tunnel = &scene.library.tunnel;
    tunnel.start().await.unwrap();
    tunnel.stop().await.unwrap();
    assert!(!scene.state().report.unwrap().nodes.is_empty());
    let routing = Routing(&scene.core().deps.db);
    let mut plan = routing.plans().unwrap().remove(0);
    plan.rules[0].enabled = false;
    routing.put_plan(&plan).unwrap();
    scene.core().state.send_modify(|state| state.report = None);
    let calls = scene.kernel.recorder().calls().len();
    tunnel.start().await.unwrap();
    assert_eq!(&scene.kernel.recorder().calls()[calls..], ["start"]);
    let ConfigSource::Composition(plan) = host.config().source else {
        panic!()
    };
    let json: serde_json::Value = serde_json::from_str(&plan.plan_json).unwrap();
    assert_eq!(json["rules"][0]["enabled"], false);
    assert!(scene.state().report.is_some());
}

#[tokio::test]
async fn after_a_restart_a_nodes_only_profile_never_takes_over_the_rules() {
    let (mut scene, host) = setup(RULES, true, false).await;
    add(&scene, NODES).await;
    scene.kernel.set_core_available(false);
    scene.reopen_with(host.clone());
    let mut state = scene.state();
    assert_eq!(state.list.profiles[0].has_rules, Some(true));
    assert_eq!(state.list.profiles[1].has_rules, Some(false));
    state.list.profiles.remove(0);
    state.list.active = None;
    state.routing.mode = Some("plan".into());
    scene.core().save(state).unwrap();
    scene.library.tunnel.start().await.unwrap();
    assert!(matches!(host.config().source, ConfigSource::Composition(_)));
    assert!(scene.state().list.active.is_none());
}

#[tokio::test]
async fn an_update_the_core_refuses_at_connect_falls_back() {
    let (mut scene, host) = setup(RULES, true, false).await;
    scene.kernel.set_core_available(false);
    scene.reopen_with(host.clone());
    let mut state = scene.state();
    let id = state.list.active.clone().unwrap();
    for text in [REFUSED, "Your subscription has expired\n# again\n"] {
        scene.core().store().write_config(&id, text, true).unwrap();
        state.list.profiles[0].unread = true;
        state.list.profiles[0].has_rules = None;
        scene.core().save(state.clone()).unwrap();
    }
    scene.library.tunnel.start().await.unwrap();
    assert!(
        matches!(host.config().source, ConfigSource::Composition(plan) if plan.sources[0].yaml == RULES)
    );
    let list = scene.state().list;
    assert!(!list.profiles[0].unread && list.update_failed.contains(&id));
    assert_eq!(list.profiles[0].has_rules, Some(true));
    assert_eq!(scene.core().store().read_config(&id).unwrap(), RULES);
}

#[tokio::test]
async fn start_tunnel_uses_the_active_profile() {
    let (scene, host) = setup(RULES, true, false).await;
    let tunnel = &scene.library.tunnel;
    tunnel.start().await.unwrap();
    assert_eq!(
        tunnel.start().await.unwrap_err().code,
        ProfileCode::AlreadyRunning
    );
    tunnel.stop().await.unwrap();
    scene
        .core()
        .deps
        .settings
        .update(SettingsPatch {
            tun: Some(false),
            mixed_port: Some(7897),
            allow_lan: Some(true),
            ..Default::default()
        })
        .unwrap();
    tunnel.start().await.unwrap();
    let config = host.config();
    assert!(
        matches!(config.source, ConfigSource::Composition(plan) if plan.sources[0].yaml == RULES)
    );
    let options = config.options;
    assert!(!options.tun_enabled && options.system_proxy_enabled && options.allow_lan);
    assert_eq!(
        (options.mixed_port, options.tun_stack),
        (7897, TunStack::Mips)
    );
    let empty = Scene::new(RULES, "en-US");
    assert_eq!(
        empty.library.tunnel.start().await.unwrap_err().code,
        ProfileCode::NoProfile
    );
}

#[tokio::test]
async fn ip_stack_follows_start_and_pending_settings() {
    let (scene, host) = setup(RULES, true, false).await;
    let tunnel = &scene.library.tunnel;
    tunnel.start().await.unwrap();
    let check = |version: &str| {
        let config = host.config();
        let patch: serde_yaml_ng::Value =
            serde_yaml_ng::from_str(config.overrides.last().unwrap()).unwrap();
        assert_eq!(patch["ipv6"].as_bool(), Some(true));
        assert_eq!(patch["dns"]["ipv6"].as_bool(), Some(version != "ipv4"));
        assert_eq!(patch["openweir-ip-version"], version);
        let rules = patch["prepend-rules"]
            .as_sequence()
            .cloned()
            .unwrap_or_default();
        let reject_ipv6 = serde_yaml_ng::Value::from("IP-CIDR6,::/0,REJECT,no-resolve");
        assert_eq!(rules.first() == Some(&reject_ipv6), version == "ipv4");
    };
    check("ipv4-prefer");
    for (document, expected) in [
        ("{}", "ipv4-prefer"),
        (r#"{"ipStack":"auto","ipv6":false}"#, "ipv4-prefer"),
        (r#"{"ipStack":"ipv4","ipv6":true}"#, "ipv4"),
        (r#"{"ipStack":"prefer-ipv6"}"#, "ipv6-prefer"),
        (r#"{"ipStack":"unknown","ipv6":false}"#, "ipv4"),
        (r#"{"ipv6":false}"#, "ipv4"),
        (r#"{"ipv6":true}"#, "ipv4-prefer"),
        (r#"{"ipv6":"true"}"#, "ipv4-prefer"),
        ("{", "ipv4-prefer"),
    ] {
        tunnel
            .apply_settings(&Settings {
                tunnel_settings: document.into(),
                ..Default::default()
            })
            .await
            .unwrap();
        check(expected);
    }
}

#[tokio::test]
async fn each_start_and_reload_of_the_core_is_announced() {
    let (scene, _host) = setup(RULES, true, false).await;
    let tunnel = &scene.library.tunnel;
    let settings = scene.core().deps.settings.current();
    let mut loads = tunnel.watch_loads();
    tunnel.apply_settings(&settings).await.unwrap();
    assert!(!loads.has_changed().unwrap());
    tunnel.start().await.unwrap();
    assert!(loads.has_changed().unwrap());
    loads.mark_unchanged();
    tunnel.apply_settings(&settings).await.unwrap();
    assert!(loads.has_changed().unwrap());
    loads.mark_unchanged();
    tunnel.stop().await.unwrap();
    tunnel.apply_settings(&settings).await.unwrap();
    assert!(!loads.has_changed().unwrap());
}

#[tokio::test]
async fn recovery_reloads_keep_the_users_switches_and_choices() {
    let (scene, host) = setup(RULES, true, false).await;
    let tunnel = &scene.library.tunnel;
    tunnel.start().await.unwrap();
    *host.recovering.lock().unwrap() = true;
    switches(&scene, true, true);
    tunnel.set_tun(true).await.unwrap();
    assert!(host.config().options.system_proxy_enabled);
    let group = host
        .kernel
        .list_groups()
        .await
        .unwrap()
        .into_iter()
        .find(|g| g.selectable())
        .unwrap();
    let member = &group.proxies[0].name;
    tunnel
        .choose(&tunnel.choice_key().unwrap(), &group, member)
        .unwrap();
    tunnel
        .apply_settings(&Settings {
            mixed_port: 9431,
            ..scene.core().deps.settings.current()
        })
        .await
        .unwrap();
    let options = host.config().options;
    let keys = tunnel.group_keys();
    assert_eq!(options.selections[keys.key(&group.name)], keys.key(member));
    assert!(options.tun_enabled && options.system_proxy_enabled);
    assert_eq!(options.mixed_port, 9431);
}

#[tokio::test]
async fn a_choice_is_saved_while_the_tunnel_is_busy() {
    let (scene, host) = setup(RULES, true, false).await;
    let tunnel = &scene.library.tunnel;
    tunnel.start().await.unwrap();
    let group = host
        .kernel
        .list_groups()
        .await
        .unwrap()
        .into_iter()
        .find(|g| g.name == "GLOBAL")
        .unwrap();
    let key = tunnel.choice_key().unwrap();
    let busy = scene.core().lock.lock().await;
    tunnel.choose(&key, &group, "Tokyo").unwrap();
    tokio::task::yield_now().await;
    assert_eq!(
        tunnel.preview_config().unwrap().options.selections["GLOBAL"],
        "Tokyo"
    );
    assert_eq!(tunnel.pending_choices(&key)["GLOBAL"], "Tokyo");
    assert!(
        !host
            .kernel
            .recorder()
            .calls()
            .iter()
            .any(|call| call == "select_proxy")
    );
    drop(busy);
    tokio::time::timeout(Duration::from_secs(2), async {
        while !tunnel.pending_choices(&key).is_empty() {
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
    assert!(
        host.kernel
            .list_groups()
            .await
            .unwrap()
            .iter()
            .any(|g| g.name == "GLOBAL" && g.now == "Tokyo")
    );
}

#[tokio::test]
async fn the_latest_choice_wins_while_a_load_is_pending() {
    let (scene, host) = setup(RULES, true, false).await;
    let tunnel = &scene.library.tunnel;
    tunnel.start().await.unwrap();
    let key = tunnel.choice_key().unwrap();
    let global = || async {
        host.kernel
            .list_groups()
            .await
            .unwrap()
            .into_iter()
            .find(|group| group.name == "GLOBAL")
            .unwrap()
    };
    let group = global().await;
    let busy = scene.core().lock.lock().await;
    tunnel.choose(&key, &group, "Tokyo").unwrap();
    tokio::task::yield_now().await;
    tunnel.choose(&key, &group, "DIRECT").unwrap();
    drop(busy);
    tokio::time::timeout(Duration::from_secs(2), async {
        while !tunnel.pending_choices(&key).is_empty() {
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
    assert_eq!(global().await.now, "DIRECT");
    assert_eq!(
        tunnel.preview_config().unwrap().options.selections["GLOBAL"],
        "DIRECT"
    );
}

#[tokio::test]
async fn saved_choices_travel_with_start_and_reload() {
    let (scene, host) = setup(RULES, true, false).await;
    let tunnel = &scene.library.tunnel;
    let key = tunnel.choice_key().unwrap();
    tunnel.start().await.unwrap();
    let group = host
        .kernel
        .list_groups()
        .await
        .unwrap()
        .into_iter()
        .find(|g| g.name == "GLOBAL")
        .unwrap();
    tunnel.stop().await.unwrap();
    assert!(tunnel.choose(&key, &group, "removed").is_err());
    tunnel.choose(&key, &group, "Tokyo").unwrap();
    tunnel.start().await.unwrap();
    assert_eq!(host.config().options.selections["GLOBAL"], "Tokyo");
    tunnel.set_tun(true).await.unwrap();
    assert_eq!(host.config().options.selections["GLOBAL"], "Tokyo");
}

#[tokio::test]
async fn the_kernel_starts_and_reloads_in_the_chosen_mode() {
    let (scene, host) = setup(RULES, true, false).await;
    let settings = &scene.core().deps.settings;
    let mode = || host.config().options.mode;
    settings
        .update(SettingsPatch {
            mode: Some("global".into()),
            ..Default::default()
        })
        .unwrap();
    scene.library.tunnel.start().await.unwrap();
    assert_eq!(mode(), Mode::Global);
    scene
        .library
        .tunnel
        .apply_settings(&Settings {
            mode: "direct".into(),
            mixed_port: 7897,
            ..settings.current()
        })
        .await
        .unwrap();
    assert_eq!(mode(), Mode::Direct);
}

#[tokio::test]
async fn the_rule_tester_without_the_kernel_follows_the_ip_stack() {
    let (scene, _host) = setup(RULES, false, false).await;
    let tunnel = &scene.library.tunnel;
    let count = tunnel.rules().await.unwrap().len();
    let outcome = async |host: &str| {
        let found = tunnel.match_rule(host, 443, "tcp").await.unwrap();
        (
            found.matched,
            found.index,
            found.rule.map(|rule| rule.kind),
            found.chain,
        )
    };
    let domain = outcome("example.org").await;
    let ipv6 = outcome("2001:db8::1").await;
    assert_ne!(ipv6.3, ["REJECT"]);
    for (document, rejected) in [
        (r#"{"ipStack":"prefer-ipv6"}"#, false),
        (r#"{"ipStack":"ipv4"}"#, true),
        (r#"{"ipv6":false}"#, true),
        (r#"{"ipStack":"auto"}"#, false),
    ] {
        scene
            .core()
            .deps
            .settings
            .update(SettingsPatch {
                tunnel_settings: Some(document.into()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(tunnel.rules().await.unwrap().len(), count, "{document}");
        assert_eq!(outcome("example.org").await, domain, "{document}");
        let found = outcome("2001:db8::1").await;
        if rejected {
            assert_eq!(found, (false, 0, None, vec!["REJECT".into()]), "{document}");
        } else {
            assert_eq!(found, ipv6, "{document}");
        }
    }
}

#[tokio::test]
async fn switches_reload_or_wait_for_the_next_start() {
    let (scene, host) = setup(RULES, true, false).await;
    let tunnel = &scene.library.tunnel;
    tunnel.start().await.unwrap();
    tunnel.set_tun(false).await.unwrap();
    assert_eq!(scene.reloads(), 1);
    assert!(!host.get_status().await.unwrap().tun_enabled);
    tunnel.set_system_proxy(false).await.unwrap();
    assert!(!host.get_status().await.unwrap().system_proxy_enabled);
    tunnel.set_system_proxy(true).await.unwrap();
    tunnel
        .apply_settings(&Settings {
            mixed_port: 1080,
            allow_lan: true,
            ..Default::default()
        })
        .await
        .unwrap();
    let options = host.config().options;
    assert!(!options.tun_enabled && options.system_proxy_enabled && options.allow_lan);
    assert_eq!(options.mixed_port, 1080);
    tunnel.stop().await.unwrap();
    tunnel.set_tun(true).await.unwrap();
    tunnel.set_system_proxy(false).await.unwrap();
    tunnel.apply_settings(&Settings::default()).await.unwrap();
    assert_eq!(scene.reloads(), 2);
    assert!(scene.kernel.recorder().calls().ends_with(&[
        "get_status".into(),
        "get_status".into(),
        "get_status".into()
    ]));
}

fn switches(scene: &Scene, tun: bool, proxy: bool) {
    scene
        .core()
        .deps
        .settings
        .update(SettingsPatch {
            tun: Some(tun),
            system_proxy: Some(proxy),
            ..Default::default()
        })
        .unwrap();
}

#[tokio::test]
async fn development_service_refuses_the_switches() {
    let (scene, _) = setup(RULES, true, true).await;
    for (tun, proxy, code) in [
        (true, false, ProfileCode::TunUnsupported),
        (false, true, ProfileCode::SystemProxyUnsupported),
        (true, true, ProfileCode::TunAndSystemProxyUnsupported),
    ] {
        switches(&scene, tun, proxy);
        assert_eq!(scene.library.tunnel.start().await.unwrap_err().code, code);
    }
}

#[tokio::test]
async fn connecting_takes_over_what_the_host_does() {
    for (policy, tun, expected) in [
        (Takeover::None, true, false),
        (Takeover::Tun, false, true),
        (Takeover::Tun, true, true),
    ] {
        let (scene, host) = setup(RULES, true, false).await;
        scene.kernel.set_takeover(policy);
        switches(&scene, tun, true);
        scene.library.tunnel.start().await.unwrap();
        scene
            .library
            .tunnel
            .apply_settings(&Settings {
                mixed_port: 1080,
                ..Default::default()
            })
            .await
            .unwrap();
        let options = host.config().options;
        assert_eq!(
            (
                options.tun_enabled,
                options.system_proxy_enabled,
                options.mixed_port
            ),
            (expected, false, 1080)
        );
    }
}

#[tokio::test]
async fn development_service_refuses_switching_on() {
    let (scene, _) = setup(RULES, true, true).await;
    switches(&scene, false, false);
    let tunnel = &scene.library.tunnel;
    tunnel.start().await.unwrap();
    assert_eq!(
        tunnel.set_tun(true).await.unwrap_err().code,
        ProfileCode::TunUnsupported
    );
    assert_eq!(
        tunnel.set_system_proxy(true).await.unwrap_err().code,
        ProfileCode::SystemProxyUnsupported
    );
    tunnel.set_system_proxy(false).await.unwrap();
    assert_eq!(
        tunnel
            .apply_settings(&Settings {
                mixed_port: 1081,
                ..Default::default()
            })
            .await
            .unwrap_err()
            .code,
        ProfileCode::InboundFailed
    );
}

async fn apply(scene: &Scene, port: u16, lan: bool) -> Result<(), ProfileError> {
    let settings = &scene.core().deps.settings;
    scene
        .library
        .tunnel
        .apply_settings(&Settings {
            mixed_port: port,
            allow_lan: lan,
            ..settings.current()
        })
        .await?;
    settings.update(SettingsPatch {
        mixed_port: Some(port),
        allow_lan: Some(lan),
        ..Default::default()
    })?;
    Ok(())
}

#[tokio::test]
async fn port_and_lan_reload_the_running_tunnel() {
    let (scene, host) = setup(RULES, true, false).await;
    scene.library.tunnel.start().await.unwrap();
    apply(&scene, 7897, false).await.unwrap();
    assert_eq!(scene.reloads(), 1);
    assert_eq!(host.config().options.mixed_port, 7897);
    apply(&scene, 7897, true).await.unwrap();
    let options = host.config().options;
    assert!(options.tun_enabled && options.system_proxy_enabled && options.allow_lan);
    assert_eq!(scene.core().deps.settings.current().mixed_port, 7897);
    assert_eq!(scene.reloads(), 2);
}

#[tokio::test]
async fn a_port_the_core_cannot_open_is_not_kept() {
    let (scene, host) = setup(RULES, true, false).await;
    scene.library.tunnel.start().await.unwrap();
    assert_eq!(
        apply(&scene, 1081, false).await.unwrap_err().code,
        ProfileCode::InboundFailed
    );
    assert_eq!(host.config().options.mixed_port, 9347);
    assert_eq!(scene.core().deps.settings.current().mixed_port, 9347);
}

#[tokio::test]
async fn failed_start_preserves_plan_across_restart() {
    let (mut scene, host) = setup(RULES, false, false).await;
    let mut state = scene.state();
    state.routing.mode = Some("plan".into());
    scene.core().save(state).unwrap();
    *host.reject.lock().unwrap() = Some(ErrorCode::ApplyFailed);
    assert_eq!(
        scene.library.tunnel.start().await.unwrap_err().code,
        ProfileCode::ApplyFailed
    );
    assert!(!host.core_available());
    scene.reopen_with(host.clone());
    assert!(!scene.state().list.profiles[0].unread);
    scene.library.tunnel.start().await.unwrap();
    assert_eq!(scene.state().routing.mode.as_deref(), Some("plan"));
    assert!(
        matches!(host.config().source, ConfigSource::Composition(plan) if plan.sources[0].yaml == RULES)
    );
}

#[tokio::test]
async fn cancelling_a_prepared_start_stops_before_the_next_operation() {
    let (scene, host) = setup(RULES, false, false).await;
    tokio::select! {
        biased;
        () = host.started.notified() => (),
        result = scene.library.tunnel.start() => panic!("unexpected start: {result:?}"),
    }
    let _guard = scene.core().lock.lock().await;
    assert!(!host.core_available());
    assert_eq!(scene.kernel.recorder().calls().last().unwrap(), "stop");
}

#[tokio::test(start_paused = true)]
async fn extension_maintenance_includes_queue_time_and_retains_profiles() {
    let (scene, host) = setup(RULES, true, false).await;
    let tunnel = &scene.library.tunnel;
    tunnel.deactivate_extension().await.unwrap();
    let guard = scene.core().lock.lock().await;
    let (result, ()) = tokio::join!(tunnel.deactivate_extension(), async {
        tokio::time::advance(Duration::from_secs(50)).await;
        drop(guard);
    });
    result.unwrap();
    let _guard = scene.core().lock.lock().await;
    assert_eq!(
        tunnel.deactivate_extension().await.unwrap_err().code,
        ProfileCode::Timeout
    );
    assert_eq!(
        *host.maintenance.lock().unwrap(),
        [Duration::from_secs(60), Duration::from_secs(38)]
    );
    assert_eq!(scene.stored().profiles.len(), 1);
}

#[tokio::test]
async fn permanent_proxy_failure_notifies_observers() {
    let (scene, host) = setup(RULES, true, false).await;
    let tunnel = &scene.library.tunnel;
    let unavailable = tunnel.system_proxy_unavailable();
    assert!(!*unavailable.borrow());
    *host.reject.lock().unwrap() = Some(ErrorCode::SystemProxyUnavailable);
    assert_eq!(
        tunnel.start().await.unwrap_err().code,
        ProfileCode::SystemProxyUnavailable
    );
    assert!(*unavailable.borrow() && *tunnel.system_proxy_unavailable().borrow());
}

#[cfg(not(target_os = "ios"))]
#[tokio::test]
async fn tunnel_preferences_follow_user_overrides_and_read_front_credentials_at_reload() {
    let (scene, host) = setup(RULES, true, false).await;
    let core = scene.core();
    let tunnel = &scene.library.tunnel;
    core.store()
        .write_override(None, "prepend-rules: ['MATCH,REJECT']")
        .unwrap();
    let document = serde_json::json!({
        "udp":{"blockQuic":true},
        "proxy":{"front":{"enabled":true,"server":"front.example","type":"socks5",
                          "port":1081,"user":"alice","password":"ignored"}}
    });
    core.deps
        .settings
        .update(SettingsPatch {
            tunnel_settings: Some(document.to_string()),
            ..Default::default()
        })
        .unwrap();
    let key = "settings.tunnel.front.password";
    core.deps.credentials.write(key, "first").unwrap();
    tunnel.start().await.unwrap();
    let patch = || {
        let config = host.config();
        assert!(config.overrides[0].contains("MATCH,REJECT"));
        serde_yaml_ng::from_str::<serde_json::Value>(config.overrides.last().unwrap()).unwrap()
    };
    let initial = patch();
    assert_eq!(
        initial["prepend-rules"][0],
        "AND,((NETWORK,UDP),(DST-PORT,443)),REJECT"
    );
    assert_eq!(initial["openweir-front-proxy"], "OpenWeir Front");
    assert_eq!(
        initial["append-proxies"],
        serde_json::json!([{
            "name":"OpenWeir Front", "type":"socks5", "server":"front.example",
            "port":1081, "username":"alice", "password":"first", "udp":true
        }])
    );
    tunnel.set_front_password("second").await.unwrap();
    assert_eq!(patch()["append-proxies"][0]["password"], "second");
    *host.reject.lock().unwrap() = Some(ErrorCode::ApplyFailed);
    assert!(tunnel.set_front_password("third").await.is_err());
    let kept = core.deps.credentials.read(key).unwrap().unwrap();
    assert_eq!(kept.expose(), "second");
    core.deps.credentials.delete(key).unwrap();
    let document = serde_json::json!({
        "udp":{"blockQuic":false},
        "proxy":{"front":{"enabled":true,"type":"http","server":"other","port":8080}}
    });
    tunnel
        .apply_preferences(&Settings {
            tunnel_settings: document.to_string(),
            ..core.deps.settings.current()
        })
        .await
        .unwrap();
    let pending = patch();
    assert_eq!(pending["append-proxies"][0]["type"], "http");
    assert_eq!(pending["append-proxies"][0]["udp"], false);
    assert!(pending["append-proxies"][0].get("password").is_none());
    assert!(pending.get("prepend-rules").is_none());
}

#[cfg(not(any(target_os = "ios", target_os = "android")))]
#[tokio::test]
async fn sharing_follows_the_login_and_never_leaves_it_out() {
    let (scene, host) = setup(RULES, true, false).await;
    let deps = &scene.core().deps;
    let tunnel = &scene.library.tunnel;
    let save = |user: &str| {
        let document = serde_json::json!({"proxy":{"user":user}}).to_string();
        deps.settings
            .update(SettingsPatch {
                allow_lan: Some(true),
                tunnel_settings: Some(document),
                ..Default::default()
            })
            .unwrap();
    };
    let shared = || {
        let config = host.config();
        let patch: serde_json::Value =
            serde_json::from_str(config.overrides.last().unwrap()).unwrap();
        (config.options.allow_lan, patch["authentication"].clone())
    };
    save("");
    tunnel.start().await.unwrap();
    assert_eq!(shared(), (true, serde_json::Value::Null));
    save("ann");
    tunnel.refresh_networks().await.unwrap();
    assert_eq!(shared(), (false, serde_json::Value::Null));
    tunnel.set_sharing_password("first").await.unwrap();
    assert_eq!(shared(), (true, serde_json::json!(["ann:first"])));
    *host.reject.lock().unwrap() = Some(ErrorCode::ApplyFailed);
    assert_eq!(
        tunnel
            .set_sharing_password("second")
            .await
            .unwrap_err()
            .code,
        ProfileCode::ApplyFailed
    );
    let kept = deps.credentials.read(crate::SHARING_PASSWORD).unwrap();
    assert_eq!(kept.unwrap().expose(), "first");
    assert_eq!(shared(), (true, serde_json::json!(["ann:first"])));
    tunnel
        .apply_preferences(&Settings {
            allow_lan: false,
            ..deps.settings.current()
        })
        .await
        .unwrap();
    assert_eq!(shared(), (false, serde_json::Value::Null));
}

/// A credential store that a locked phone, or a lost key, keeps from being read.
#[derive(Default)]
struct Vault {
    kept: store::secrets::MemoryCredentials,
    locked: AtomicBool,
    may_be_missing: AtomicBool,
}
impl store::secrets::CredentialStore for Vault {
    fn read(
        &self,
        key: &str,
    ) -> Result<Option<store::secrets::Secret>, store::secrets::CredentialError> {
        if self.locked.load(Ordering::Acquire) {
            return Err(store::secrets::CredentialError::Unavailable);
        }
        self.kept.read(key)
    }
    fn write(&self, key: &str, text: &str) -> Result<(), store::secrets::CredentialError> {
        self.kept.write(key, text)
    }
    fn delete(&self, key: &str) -> Result<(), store::secrets::CredentialError> {
        if self.locked.load(Ordering::Acquire) {
            return Err(store::secrets::CredentialError::Unavailable);
        }
        self.kept.delete(key)
    }
    fn may_be_missing(&self) -> bool {
        self.may_be_missing.load(Ordering::Acquire)
    }
}

#[cfg(not(any(target_os = "ios", target_os = "android")))]
async fn shared_scene() -> (Scene, Arc<Host>, Arc<Vault>) {
    let (mut scene, host) = setup(RULES, true, false).await;
    let vault = Arc::new(Vault::default());
    scene.reopen_as(host.clone(), vault.clone());
    let tunnel_settings = r#"{"proxy":{"user":"ann"}}"#.to_owned();
    let deps = &scene.core().deps;
    deps.settings
        .update(SettingsPatch {
            allow_lan: Some(true),
            tunnel_settings: Some(tunnel_settings),
            ..Default::default()
        })
        .unwrap();
    deps.credentials
        .write(crate::SHARING_PASSWORD, "first")
        .unwrap();
    (scene, host, vault)
}

#[cfg(not(any(target_os = "ios", target_os = "android")))]
#[tokio::test]
async fn an_app_opened_onto_a_running_tunnel_gives_it_the_login_once() {
    let (mut scene, host, vault) = shared_scene().await;
    scene.library.tunnel.start().await.unwrap();
    scene.library.tunnel.catch_up().await.unwrap();
    assert_eq!(scene.reloads(), 0);
    scene.reopen_as(host.clone(), vault.clone());
    for _ in 0..2 {
        scene.library.tunnel.catch_up().await.unwrap();
        assert_eq!(scene.reloads(), 1);
    }
    let open = r#"{"proxy":{"user":""}}"#.to_owned();
    let deps = &scene.core().deps;
    deps.settings
        .update(SettingsPatch {
            tunnel_settings: Some(open),
            ..Default::default()
        })
        .unwrap();
    deps.credentials.delete(crate::SHARING_PASSWORD).unwrap();
    scene.reopen_as(host, vault);
    scene.library.tunnel.catch_up().await.unwrap();
    assert_eq!(scene.reloads(), 1);
}

#[cfg(not(any(target_os = "ios", target_os = "android")))]
#[tokio::test]
async fn a_tunnel_the_system_starts_does_not_keep_the_earlier_sharing() {
    let (scene, host, vault) = shared_scene().await;
    let tunnel = &scene.library.tunnel;
    let current = || host.sharing_current.lock().unwrap().unwrap();
    *host.sharing_current.lock().unwrap() = Some(false);
    tunnel.start().await.unwrap();
    assert!(current());
    let earlier = host.config();
    let system_start = async || {
        host.kernel.start(&earlier).await.unwrap();
    };

    tunnel.stop().await.unwrap();
    let off = Settings {
        allow_lan: false,
        ..scene.core().deps.settings.current()
    };
    tunnel.apply_preferences(&off).await.unwrap();
    assert!(!current());
    tunnel.catch_up().await.unwrap();
    assert_eq!((scene.reloads(), current()), (0, false));
    scene
        .core()
        .deps
        .settings
        .update(SettingsPatch {
            allow_lan: Some(false),
            ..Default::default()
        })
        .unwrap();
    system_start().await;
    *host.reject.lock().unwrap() = Some(ErrorCode::ApplyFailed);
    assert!(tunnel.catch_up().await.is_err());
    assert!(!current());
    for _ in 0..2 {
        tunnel.catch_up().await.unwrap();
        assert_eq!((scene.reloads(), current()), (1, true));
    }
    assert!(!host.config().options.allow_lan);

    let on = Settings {
        allow_lan: true,
        ..scene.core().deps.settings.current()
    };
    *host.reject.lock().unwrap() = Some(ErrorCode::InboundFailed);
    assert!(tunnel.apply_preferences(&on).await.is_err());
    assert!(!current());
    tunnel.catch_up().await.unwrap();
    assert_eq!((scene.reloads(), current()), (2, true));
    assert!(!host.config().options.allow_lan);

    scene
        .core()
        .deps
        .settings
        .update(SettingsPatch {
            allow_lan: Some(true),
            ..Default::default()
        })
        .unwrap();
    tunnel.stop().await.unwrap();
    tunnel.set_sharing_password("second").await.unwrap();
    assert!(!current());

    vault.locked.store(true, Ordering::Release);
    tunnel.start().await.unwrap();
    assert!(!current() && !host.config().options.allow_lan);
    vault.locked.store(false, Ordering::Release);
    tunnel.catch_up().await.unwrap();
    assert!(current());
    let login = host.config().preferences.sharing.unwrap().login.unwrap();
    assert_eq!(login.password, "second");
}

#[cfg(not(any(target_os = "ios", target_os = "android")))]
#[tokio::test]
async fn a_password_that_cannot_be_read_can_be_replaced() {
    let (scene, host, vault) = shared_scene().await;
    let tunnel = &scene.library.tunnel;
    vault.locked.store(true, Ordering::Release);
    tunnel.start().await.unwrap();
    assert!(!host.config().options.allow_lan);
    *host.reject.lock().unwrap() = Some(ErrorCode::ApplyFailed);
    assert!(tunnel.set_sharing_password("second").await.is_err());
    tunnel.set_sharing_password("third").await.unwrap();
    vault.locked.store(false, Ordering::Release);
    let kept = vault.read(crate::SHARING_PASSWORD).unwrap().unwrap();
    assert_eq!(kept.expose(), "third");
}

#[cfg(not(any(target_os = "ios", target_os = "android")))]
#[tokio::test]
async fn sharing_opens_once_the_password_can_be_read_again() {
    let (scene, host, vault) = shared_scene().await;
    let tunnel = &scene.library.tunnel;
    vault.locked.store(true, Ordering::Release);
    tunnel.start().await.unwrap();
    tunnel.catch_up().await.unwrap();
    assert_eq!(scene.reloads(), 0);
    assert!(!host.config().options.allow_lan);
    vault.locked.store(false, Ordering::Release);
    for _ in 0..2 {
        tunnel.catch_up().await.unwrap();
        assert_eq!(scene.reloads(), 1);
    }
    let login = host.config().preferences.sharing.unwrap().login.unwrap();
    assert_eq!(login.password, "first");
}

#[cfg(not(any(target_os = "ios", target_os = "android")))]
#[tokio::test]
async fn a_kept_password_is_missed_where_the_keyring_may_be_missing() {
    let (scene, host, vault) = shared_scene().await;
    let tunnel = &scene.library.tunnel;
    let deps = &scene.core().deps;
    vault.may_be_missing.store(true, Ordering::Release);
    deps.settings
        .update(SettingsPatch {
            tunnel_settings: Some("{}".into()),
            ..Default::default()
        })
        .unwrap();
    let open = async || {
        tunnel.stop().await.unwrap();
        tunnel.start().await.unwrap();
        host.config().options.allow_lan
    };

    // One password without a user, as an earlier version kept it.
    assert!(!open().await);
    vault.locked.store(true, Ordering::Release);
    assert!(!open().await);
    assert!(tunnel.sharing_password().is_err());
    vault.locked.store(false, Ordering::Release);
    vault.kept.delete(crate::SHARING_PASSWORD).unwrap();
    assert!(!open().await);
    assert!(tunnel.sharing_password().is_err());
    for (password, locked) in [("second", false), ("", false), ("", true)] {
        vault.kept.delete(crate::SHARING_PASSWORD).unwrap();
        vault.locked.store(locked, Ordering::Release);
        *host.reject.lock().unwrap() = Some(ErrorCode::ApplyFailed);
        assert!(tunnel.set_sharing_password(password).await.is_err());
        assert!(!open().await, "{password:?} {locked}");
    }
    tunnel.set_sharing_password("").await.unwrap();
    assert!(tunnel.sharing_password().unwrap().is_none());
    assert!(open().await);

    vault.locked.store(false, Ordering::Release);
    tunnel.set_sharing_password("second").await.unwrap();
    vault.locked.store(true, Ordering::Release);
    assert!(!open().await);

    vault.may_be_missing.store(false, Ordering::Release);
    assert!(tunnel.set_sharing_password("").await.is_err());
    assert!(tunnel.sharing_password().is_err());
}

#[cfg(not(target_os = "ios"))]
#[tokio::test]
async fn dns_settings_reach_the_core_at_start_and_reload() {
    let (scene, host) = setup(RULES, true, false).await;
    let deps = &scene.core().deps;
    let dns = || {
        let config = host.config();
        let patch: serde_json::Value =
            serde_json::from_str(config.overrides.last().unwrap()).unwrap();
        (config.preferences.dns, patch["dns"].clone())
    };
    scene.library.tunnel.start().await.unwrap();
    assert_eq!(
        dns(),
        (Default::default(), serde_json::json!({"ipv6":true}))
    );
    scene
        .library
        .tunnel
        .apply_preferences(&Settings {
            dns_settings: r#"{"mode":"redir-host","overseas":["1.1.1.1","bad entry"]}"#.into(),
            ..deps.settings.current()
        })
        .await
        .unwrap();
    let (typed, patch) = dns();
    assert!(typed.real_ip);
    assert_eq!(typed.overseas, Some(vec!["1.1.1.1".into()]));
    assert_eq!(
        patch,
        serde_json::json!({
            "ipv6":true, "enhanced-mode":"redir-host", "nameserver":["1.1.1.1"]
        })
    );
}
