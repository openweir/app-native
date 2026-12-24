#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum RunState {
    Unspecified,
    Stopped,
    Starting,
    Running,
    Stopping,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum Ownership {
    Unspecified,
    Available,
    Caller,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum Mode {
    Rule,
    Global,
    Direct,
}

#[derive(Debug, Clone, PartialEq, Eq, Copy, Hash)]
pub enum DelayTest {
    Connect,
    Icmp,
    Tcp,
}

#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum LogLevel {
    Debug,
    Info,
    Warning,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum RecoveryState {
    None,
    Sleeping,
    WaitingNetwork,
    Connecting,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum TunStack {
    Profile,
    System,
    Mips,
    Gvisor,
    Mixed,
}

#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum Takeover {
    Settings,
    Tun,
    None,
}

#[derive(Debug, Clone, PartialEq, Eq, Copy)]
pub enum MeshState {
    Starting,
    NeedsLogin,
    Waiting,
    Online,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Copy)]
#[cfg_attr(
    feature = "composition-json",
    derive(serde::Deserialize, serde::Serialize)
)]
pub enum WarpProtocol {
    #[cfg_attr(
        feature = "composition-json",
        serde(rename = "WARP_PROTOCOL_MASQUE_H2")
    )]
    MasqueH2,
    #[cfg_attr(
        feature = "composition-json",
        serde(rename = "WARP_PROTOCOL_MASQUE_H3")
    )]
    MasqueH3,
    #[cfg_attr(
        feature = "composition-json",
        serde(rename = "WARP_PROTOCOL_WIREGUARD")
    )]
    Wireguard,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PerAppProxy {
    Include(Vec<String>),
    Exclude(Vec<String>),
}

#[derive(Clone)]
pub struct PlatformTunnelOptions {
    pub include_all_networks: bool,
    pub per_app: Option<PerAppProxy>,
}

#[derive(Clone)]
pub struct RunOptions {
    pub selections: std::collections::BTreeMap<String, String>,
    pub tun_enabled: bool,
    pub system_proxy_enabled: bool,
    pub mixed_port: u16,
    pub allow_lan: bool,
    pub tun_stack: TunStack,
    pub mode: Mode,
    pub platform: PlatformTunnelOptions,
}

pub fn taken_over(options: &RunOptions, takeover: Takeover) -> RunOptions {
    let mut effective = options.clone();
    if takeover != Takeover::Settings {
        effective.tun_enabled = takeover == Takeover::Tun;
        effective.system_proxy_enabled = false;
    }
    effective
}

#[derive(Clone)]
pub struct Capabilities {
    pub takeover: Takeover,
    pub claims_owner: bool,
    pub can_take_over: bool,
    pub can_manage_extension: bool,
    pub core_always_available: bool,
}

#[derive(Clone)]
pub enum ConfigSource {
    Yaml(String),
    Composition(Box<Composition>),
}
#[derive(Clone)]
pub struct TunnelConfig {
    pub source: ConfigSource,
    pub overrides: Vec<String>,
    pub options: RunOptions,
    pub preferences: TunnelPreferences,
}

/// What a kernel other than the Go core takes as values; the Go core gets the same as an override.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TunnelPreferences {
    pub sharing: Option<ProxySharing>,
    /// The login could not be read, so nothing is shared for now.
    pub withheld: bool,
    pub dns: DnsPreferences,
}

/// The local proxy, open to the network.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProxySharing {
    pub port: u16,
    pub login: Option<ProxyLogin>,
}

#[derive(Clone, PartialEq, Eq)]
pub struct ProxyLogin {
    pub username: String,
    pub password: String,
}
impl std::fmt::Debug for ProxyLogin {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("[REDACTED]")
    }
}

/// The DNS settings that differ from the kernel's own.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct DnsPreferences {
    pub real_ip: bool,
    pub overseas: Option<Vec<String>>,
    pub domestic: Option<Vec<String>>,
    pub nodes: Option<Vec<String>>,
    pub bootstrap: Option<Vec<String>>,
    pub filter: Option<Vec<String>>,
}

#[derive(Clone)]
pub enum MeshSettings {
    Tailscale(TailscaleSettings),
    ZeroTier(ZeroTierSettings),
    EasyTier(EasyTierSettings),
}
#[derive(Clone)]
#[cfg_attr(feature = "composition-json", derive(serde::Serialize))]
pub struct CompositionSource {
    pub id: String,
    pub name: String,
    pub yaml: String,
}

#[derive(Clone)]
#[cfg_attr(
    feature = "composition-json",
    derive(serde::Deserialize, serde::Serialize)
)]
pub struct WarpAccount {
    pub device_id: String,
    pub token: String,
    pub protocol: WarpProtocol,
    pub private_key: String,
    pub peer_public_key: String,
    pub endpoint: String,
    pub address_v4: String,
    pub address_v6: String,
    pub client_id: String,
    pub registered_at_unix_ms: i64,
}

#[derive(Clone, Default)]
pub struct OpenVpnOptions {
    pub server: String,
    pub port: u32,
    pub proto: String,
    pub cipher: String,
    pub data_ciphers: Vec<String>,
    pub auth: String,
    pub comp_lzo: String,
    pub ca: String,
    pub cert: String,
    pub key: String,
    pub tls_auth: String,
    pub key_direction: String,
}

#[derive(Clone, Default)]
pub struct VpnGateServer {
    pub host_name: String,
    pub ip: String,
    pub country: String,
    pub score: i64,
    pub ping_ms: u32,
    pub speed_bps: u64,
    pub sessions: u32,
    pub uptime_ms: u64,
    pub operator: String,
    pub openvpn: OpenVpnOptions,
}

#[derive(Clone)]
pub struct Egress {
    pub warp: Option<WarpAccount>,
    pub vpngate: Vec<VpnGateServer>,
}

#[derive(Clone)]
#[cfg_attr(feature = "composition-json", derive(serde::Serialize))]
pub struct TailscaleSettings {
    pub accept_routes: bool,
    pub exit_node: String,
    pub always_derp: bool,
    pub low_power: bool,
    pub auth_key: String,
    pub control_url: String,
    pub hostname: String,
}

#[derive(Clone)]
pub struct ZeroTierSettings {
    pub network: String,
    pub identity_secret: String,
}

#[derive(Clone)]
pub struct EasyTierSettings {
    pub network_name: String,
    pub network_secret: String,
    pub peers: Vec<String>,
    pub ipv4: String,
    pub hostname: String,
}

#[derive(Clone)]
pub struct MeshNetwork {
    pub id: String,
    pub name: String,
    pub settings: MeshSettings,
    pub via: String,
}

#[derive(Clone)]
pub struct UrlTestSettings {
    pub url: String,
    pub interval: u32,
    pub timeout_ms: u32,
    pub tolerance: u32,
}
#[derive(Clone)]
pub struct Composition {
    pub url_test: Option<UrlTestSettings>,
    pub sources: Vec<CompositionSource>,
    pub plan_json: String,
    pub info_filter: String,
    pub egress: Egress,
    pub mesh: Vec<MeshNetwork>,
}

#[derive(Clone)]
#[cfg_attr(feature = "composition-json", derive(serde::Deserialize))]
pub struct CompositionWarning {
    pub entry_id: String,
    pub reason: String,
    pub target: String,
}

#[derive(Clone)]
#[cfg_attr(feature = "composition-json", derive(serde::Deserialize))]
pub struct ComposedGroup {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub region: String,
    pub node_count: u32,
    pub warp: WarpMembership,
}

/// Whether a group offers the WARP exit as a choice.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
#[cfg_attr(feature = "composition-json", derive(serde::Deserialize))]
pub enum WarpMembership {
    #[default]
    #[cfg_attr(
        feature = "composition-json",
        serde(rename = "WARP_MEMBERSHIP_UNSPECIFIED")
    )]
    None,
    #[cfg_attr(feature = "composition-json", serde(rename = "WARP_MEMBERSHIP_MEMBER"))]
    Member,
    /// WARP connects through this group.
    #[cfg_attr(feature = "composition-json", serde(rename = "WARP_MEMBERSHIP_LOOP"))]
    Loop,
}

#[derive(Clone)]
#[cfg_attr(feature = "composition-json", derive(serde::Deserialize))]
pub struct Rule {
    #[cfg_attr(feature = "composition-json", serde(rename = "type"))]
    pub kind: String,
    pub payload: String,
    pub proxy: String,
    pub entry_id: String,
}

/// How many entries a rule set the kernel loaded holds.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RuleSetSize {
    pub name: String,
    pub count: u32,
}

#[derive(Clone)]
#[cfg_attr(feature = "composition-json", derive(serde::Deserialize))]
pub struct PoolNode {
    #[cfg_attr(feature = "composition-json", serde(default))]
    pub server: String,
    #[cfg_attr(feature = "composition-json", serde(default))]
    pub port: u16,
    pub name: String,
    pub original_name: String,
    pub source_id: String,
    #[cfg_attr(feature = "composition-json", serde(rename = "type"))]
    pub kind: String,
    pub region: String,
}

#[derive(Clone)]
#[cfg_attr(feature = "composition-json", derive(serde::Deserialize))]
pub struct MeshOutbound {
    pub id: String,
    pub name: String,
    #[cfg_attr(feature = "composition-json", serde(rename = "type"))]
    pub kind: String,
}

#[derive(Clone)]
#[cfg_attr(feature = "composition-json", derive(serde::Deserialize))]
pub struct CompositionReport {
    pub warnings: Vec<CompositionWarning>,
    pub groups: Vec<ComposedGroup>,
    pub rules: Vec<Rule>,
    pub nodes: Vec<PoolNode>,
    pub mesh: Vec<MeshOutbound>,
    /// The WARP exit's name, empty when there is none to choose.
    pub warp: String,
}

#[derive(Clone)]
pub struct RuleMatch {
    pub matched: bool,
    pub index: u32,
    pub rule: Option<Rule>,
    pub chain: Vec<String>,
    pub resolved_ip: String,
}

#[derive(Clone)]
pub struct SourceNode {
    pub server: String,
    pub port: u16,
    pub name: String,
    pub kind: String,
    pub region: String,
    pub info: bool,
}

/// An HTTP request to send through a node: no redirects followed, the body cut at `max_bytes`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Fetch {
    pub method: String,
    pub url: String,
    pub headers: std::collections::HashMap<String, String>,
    pub body: Vec<u8>,
    pub timeout_ms: u32,
    pub max_bytes: u32,
}

/// Header names lower-cased, the first value of each.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Fetched {
    pub status: u16,
    pub headers: std::collections::HashMap<String, String>,
    pub body: Vec<u8>,
}

/// What the core wrote when it crashed, cut when it is long.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct CrashReport {
    pub name: String,
    pub modified_unix_ms: i64,
    pub size: u64,
    pub text: String,
}

#[derive(Clone)]
pub struct SourceWarning {
    pub code: String,
    pub detail: String,
}

#[derive(Clone)]
pub struct SourceInspection {
    pub nodes: Vec<SourceNode>,
    pub has_rules: bool,
    pub routing_json: Option<String>,
    pub group_count: u32,
    pub rule_count: u32,
    pub warnings: Vec<SourceWarning>,
}

#[derive(Clone)]
pub struct HostInfo {
    pub protocol_version: u32,
    pub service_version: String,
    pub core_version: String,
    pub state: RunState,
    pub ownership: Ownership,
}

#[derive(Clone)]
pub struct HostStatus {
    pub state: RunState,
    pub mode: Mode,
    pub started_at_unix_ms: u64,
    pub memory_bytes: u64,
    pub connection_count: u32,
    pub tun_enabled: bool,
    pub system_proxy_enabled: bool,
    pub recovery_state: RecoveryState,
    pub recovery_error: String,
}

impl HostStatus {
    pub fn running_or_recovering(&self) -> bool {
        self.state == RunState::Running || self.recovery_state != RecoveryState::None
    }
}

pub fn adapter(kind: &str) -> &str {
    match kind {
        "ss" => "Shadowsocks",
        "vless" => "Vless",
        "vmess" => "Vmess",
        "trojan" => "Trojan",
        "hysteria2" | "hy2" => "Hysteria2",
        "http" => "Http",
        "socks5" => "Socks5",
        "direct" => "Direct",
        "tailscale" => "Tailscale",
        "zerotier" => "ZeroTier",
        "easytier" => "EasyTier",
        "masque" => "Masque",
        "wireguard" => "WireGuard",
        "select" => "Selector",
        "url-test" => "URLTest",
        "fallback" => "Fallback",
        "load-balance" => "LoadBalance",
        other => other,
    }
}

#[derive(Clone)]
pub struct Proxy {
    pub name: String,
    pub kind: String,
    pub delay_ms: Option<u32>,
    pub icmp_delay_ms: Option<u32>,
    pub tcp_delay_ms: Option<u32>,
}

#[derive(Clone)]
pub struct ProxyGroup {
    pub name: String,
    pub kind: String,
    pub now: String,
    pub proxies: Vec<Proxy>,
}

#[derive(Clone)]
pub struct Connection {
    pub id: String,
    pub host: String,
    pub network: String,
    pub rule: String,
    pub chains: Vec<String>,
    pub process: String,
    pub upload: u64,
    pub download: u64,
    pub started_at_unix_ms: u64,
    pub source: String,
    pub destination: String,
    pub rule_entry_id: String,
}

#[derive(Clone)]
pub struct MeshStatus {
    pub name: String,
    pub id: String,
    pub kind: String,
    pub state: MeshState,
    pub login_url: String,
    pub addresses: Vec<String>,
    pub peer_count: u32,
    pub node_id: String,
    pub network_name: String,
    pub error: String,
}

#[derive(Clone)]
pub struct LogEntry {
    pub level: LogLevel,
    pub message: String,
    pub time_unix_ms: u64,
}

#[derive(Clone)]
pub struct TrafficSample {
    pub up_bps: u64,
    pub down_bps: u64,
    pub up_total: u64,
    pub down_total: u64,
}
impl SourceInspection {
    pub fn node_count(&self) -> usize {
        self.nodes.iter().filter(|node| !node.info).count()
    }

    /// The Tailscale, ZeroTier and EasyTier nodes the source carried, which come in only
    /// through the app's own networks.
    pub fn mesh_skipped(&self) -> Vec<String> {
        self.warnings
            .iter()
            .filter(|warning| warning.code == "mesh_node_skipped")
            .map(|warning| warning.detail.clone())
            .collect()
    }

    pub fn template(&self) -> bool {
        self.warnings
            .iter()
            .any(|warning| warning.code == "template_applied")
    }

    pub fn nodes_left_out(&self) -> usize {
        self.warnings
            .iter()
            .filter(|warning| {
                matches!(
                    warning.code.as_str(),
                    "unsupported_proxy"
                        | "unsupported_option"
                        | "invalid_proxy"
                        | "invalid_credential"
                )
            })
            .count()
    }

    pub fn rules_left_out(&self) -> usize {
        if self.template() {
            return 0;
        }
        self.warnings
            .iter()
            .filter(|warning| warning.code == "unsupported_rule")
            .count()
    }
}
impl ProxyGroup {
    pub fn selectable(&self) -> bool {
        self.kind == "Selector"
    }
}
impl Proxy {
    pub fn delay(&self, test: DelayTest) -> Option<u32> {
        match test {
            DelayTest::Connect => self.delay_ms,
            DelayTest::Icmp => self.icmp_delay_ms,
            DelayTest::Tcp => self.tcp_delay_ms,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn taken_over() {
        let options = RunOptions {
            selections: Default::default(),
            tun_enabled: false,
            system_proxy_enabled: true,
            mixed_port: 7890,
            allow_lan: true,
            tun_stack: TunStack::Mixed,
            mode: Mode::Rule,
            platform: PlatformTunnelOptions {
                include_all_networks: true,
                per_app: Some(PerAppProxy::Exclude(vec!["app".into()])),
            },
        };
        for (policy, tun, proxy) in [
            (Takeover::Tun, true, false),
            (Takeover::None, false, false),
            (Takeover::Settings, false, true),
        ] {
            let effective = super::taken_over(&options, policy);
            assert_eq!(
                (effective.tun_enabled, effective.system_proxy_enabled),
                (tun, proxy)
            );
            assert_eq!(effective.mixed_port, 7890);
            assert!(effective.allow_lan && effective.platform.include_all_networks);
            assert_eq!(effective.tun_stack, TunStack::Mixed);
            assert_eq!(effective.platform.per_app, options.platform.per_app);
        }
    }

    #[test]
    fn nodes_are_counted_without_info_nodes() {
        let nodes = [false, true, false]
            .into_iter()
            .map(|info| SourceNode {
                server: String::new(),
                port: 0,
                name: String::new(),
                kind: String::new(),
                region: String::new(),
                info,
            })
            .collect();
        let mut inspection = SourceInspection {
            nodes,
            has_rules: false,
            routing_json: None,
            group_count: 0,
            rule_count: 0,
            warnings: vec![],
        };
        assert_eq!(inspection.node_count(), 2);
        assert!(!inspection.template());
        let warning = |code: &str| SourceWarning {
            code: code.into(),
            detail: code.into(),
        };
        inspection.warnings = [
            "unsupported_proxy",
            "unsupported_option",
            "invalid_proxy",
            "invalid_credential",
            "unsupported_rule",
            "mesh_node_skipped",
            "unknown",
        ]
        .map(warning)
        .into();
        assert_eq!(inspection.nodes_left_out(), 4);
        assert_eq!(inspection.mesh_skipped(), ["mesh_node_skipped"]);
        assert_eq!(inspection.rules_left_out(), 1);
        inspection.warnings.push(warning("template_applied"));
        assert!(inspection.template());
        assert_eq!(inspection.rules_left_out(), 0);
    }
}
