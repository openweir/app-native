use super::*;
use client::TunnelPreferences;
use serde_json::{Value, json};

pub const FRONT_PASSWORD: &str = "settings.tunnel.front.password";

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum IpStack {
    Auto,
    Ipv4,
    PreferIpv6,
}

fn stack(value: &Value) -> IpStack {
    match value["ipStack"].as_str() {
        Some("auto") => IpStack::Auto,
        Some("ipv4") => IpStack::Ipv4,
        Some("prefer-ipv6") => IpStack::PreferIpv6,
        _ if value["ipv6"] == false => IpStack::Ipv4,
        _ => IpStack::Auto,
    }
}

pub fn ip_stack(document: &str) -> IpStack {
    stack(&serde_json::from_str(document).unwrap_or_default())
}

pub fn tunnel_preferences_changed(before: &Settings, after: &Settings) -> bool {
    patch(&before.tunnel_settings) != patch(&after.tunnel_settings)
        || dns::preferences(&before.dns_settings) != dns::preferences(&after.dns_settings)
        || sharing::changed(before, after)
}

pub(super) fn front_enabled(document: &str) -> bool {
    let value: Value = serde_json::from_str(document).unwrap_or_default();
    !cfg!(target_os = "ios") && front_proxy(&value["proxy"]["front"]).is_some()
}

fn port_ranges(text: &str) -> Option<Vec<String>> {
    let mut ranges = Vec::new();
    for part in text.split(',') {
        let (low, high) = part.split_once('-').unwrap_or((part, part));
        let low = low.trim().parse::<u16>().ok()?;
        let high = high.trim().parse::<u16>().ok()?;
        if low > high {
            return None;
        }
        if high != 0 {
            let low = low.max(1);
            ranges.push(if low == high {
                low.to_string()
            } else {
                format!("{low}-{high}")
            });
        }
    }
    Some(ranges)
}

fn udp_rules(udp: &Value) -> Vec<String> {
    let mut rules = Vec::new();
    let ports = udp["ports"].as_str().unwrap_or_default().trim();
    let allowed = port_ranges(ports);
    if allowed.as_ref().is_some_and(Vec::is_empty) {
        return vec!["NETWORK,UDP,REJECT".into()];
    }
    // On unless turned off, as in the app's defaults: browsers fall back to TCP through the proxy.
    if udp["blockQuic"] != false {
        rules.push("AND,((NETWORK,UDP),(DST-PORT,443)),REJECT".into());
    }
    if udp["blockStun"] == true {
        rules.push("AND,((NETWORK,UDP),(DST-PORT,3478/5349/19302-19309)),REJECT".into());
    }
    if let Some(allowed) = allowed {
        let mut rule = String::from("AND,((NETWORK,UDP)");
        // Mihomo accepts at most 28 ranges per DST-PORT.
        for group in allowed.chunks(28) {
            rule.push_str(&format!(",(NOT,((DST-PORT,{})))", group.join("/")));
        }
        rule.push_str("),REJECT");
        rules.push(rule);
    }
    if udp["forward"] == false {
        rules.push("NETWORK,UDP,DIRECT".into());
    }
    rules
}

fn front_proxy(front: &Value) -> Option<Value> {
    let server = front["server"].as_str()?.trim();
    let port = front.get("port").map_or(Some(1080), Value::as_u64)?;
    let kind = front["type"].as_str().unwrap_or("socks5");
    if front["enabled"] != true
        || server.is_empty()
        || !(1..=65535).contains(&port)
        || !matches!(kind, "socks5" | "http")
    {
        return None;
    }
    Some(json!({
        "name": "OpenWeir Front", "type": kind, "server": server, "port": port,
        "username": front["user"].as_str().unwrap_or_default(), "udp": kind == "socks5"
    }))
}

fn apply_udp(patch: &mut Value, rules: &mut Vec<String>, udp: &Value) {
    let filters = udp_rules(udp);
    if !filters.is_empty() {
        patch["openweir-udp-rules"] = json!(filters.len());
        rules.extend(filters);
    }
    if udp["unsupported"] == "reject" {
        patch["openweir-reject-unsupported-udp"] = json!(true);
    }
}

fn apply_tcp(patch: &mut Value, tcp: &Value) {
    if let seconds @ (15 | 30 | 60 | 120) = tcp["keepAlive"].as_u64().unwrap_or(30) {
        patch["keep-alive-idle"] = json!(seconds);
        patch["keep-alive-interval"] = json!(seconds);
        patch["disable-keep-alive"] = json!(false);
    }
    if tcp["fastOpen"] == false {
        patch["openweir-tfo"] = json!(false);
    }
    let fingerprint = match tcp["fingerprint"].as_str() {
        Some("" | "none") => Some("none"),
        Some("ios14") => Some("ios"),
        Some(id @ ("safari16" | "chrome120" | "firefox120" | "random")) => Some(id),
        _ => None,
    };
    if let Some(id) = fingerprint {
        patch["openweir-client-fingerprint"] = json!(id);
    }
}

fn apply_fake_ip(patch: &mut Value, range: &Value) {
    if let Some(range) = range
        .as_str()
        .and_then(|s| s.trim().parse::<ipnet::Ipv4Net>().ok())
        && range.prefix_len() <= 29
        && range.trunc().to_string() != "198.18.0.0/16"
    {
        let gateway = std::net::Ipv4Addr::from(u32::from(range.network()) + 1);
        patch["dns"]["fake-ip-range"] = json!(format!("{gateway}/{}", range.prefix_len()));
        patch["openweir-custom-fake-ip"] = json!(true);
    }
}

fn patch(document: &str) -> Value {
    let value: Value = serde_json::from_str(document).unwrap_or_default();
    let stack = stack(&value);
    let version = match stack {
        IpStack::Auto => "ipv4-prefer",
        IpStack::Ipv4 => "ipv4",
        IpStack::PreferIpv6 => "ipv6-prefer",
    };
    let mut patch = json!({
        "ipv6": true, "dns": {"ipv6": stack != IpStack::Ipv4}, "openweir-ip-version": version
    });
    let mut rules = Vec::new();
    if stack == IpStack::Ipv4 {
        rules.push("IP-CIDR6,::/0,REJECT,no-resolve".to_owned());
    }
    if !cfg!(target_os = "ios") {
        apply_udp(&mut patch, &mut rules, &value["udp"]);
        apply_tcp(&mut patch, &value["tcp"]);
        apply_fake_ip(&mut patch, &value["fakeIpRange"]);
        if let Some(front) = front_proxy(&value["proxy"]["front"]) {
            patch["openweir-front-proxy"] = front["name"].clone();
            patch["append-proxies"] = json!([front]);
        }
    }
    if !rules.is_empty() {
        patch["prepend-rules"] = json!(rules);
    }
    patch
}

impl Core {
    pub(super) fn apply_tunnel_settings(
        &self,
        config: &mut TunnelConfig,
        settings: &Settings,
    ) -> Result<(), ProfileError> {
        let mut patch = patch(&settings.tunnel_settings);
        if patch.get("openweir-front-proxy").is_some()
            && let Some(password) = self.deps.credentials.read(FRONT_PASSWORD)?
        {
            patch["append-proxies"][0]["password"] = json!(password.expose());
        }
        let sharing = self.sharing(settings);
        config.preferences = TunnelPreferences {
            withheld: sharing.is_err(),
            sharing: sharing.unwrap_or_default(),
            dns: dns::preferences(&settings.dns_settings),
        };
        config.options.allow_lan = config.preferences.sharing.is_some();
        // The iOS core takes both as values and reads neither from an override.
        if !cfg!(target_os = "ios") {
            dns::apply(&mut patch, &config.preferences.dns);
            if let Some(sharing) = &config.preferences.sharing {
                sharing::apply(&mut patch, sharing, cfg!(target_os = "android"));
            }
        }
        config.overrides.push(patch.to_string());
        Ok(())
    }
}

#[cfg(all(test, not(target_os = "ios")))]
mod tests {
    use super::*;

    #[test]
    fn defaults_only_set_the_ip_stack_keep_alive_and_block_quic() {
        let defaults = json!({
            "ipStack": "auto", "fakeIpRange": "198.18.0.0/16",
            "tcp": {"tls":"rustls", "fingerprint":"safari26", "readSize":16384,
                    "fastOpen":true, "timeout":10, "keepAlive":30},
            "udp": {"forward":true, "blockStun":false, "ports":"", "blockQuic":true,
                    "timeout":30, "unsupported":"direct"},
            "proxy": {"front":{"enabled":false, "type":"socks5", "server":"",
                               "port":1080, "user":"", "password":""}}
        });
        let base = json!({
            "ipv6":true, "dns":{"ipv6":true}, "openweir-ip-version":"ipv4-prefer",
            "openweir-udp-rules":1, "prepend-rules":["AND,((NETWORK,UDP),(DST-PORT,443)),REJECT"],
            "keep-alive-idle":30, "keep-alive-interval":30, "disable-keep-alive":false
        });
        assert_eq!(patch("{}"), base);
        assert_eq!(patch(&defaults.to_string()), base);
        assert_eq!(
            patch(r#"{"tcp":{"readSize":4096,"tls":"network","timeout":20}}"#),
            base
        );
        assert_eq!(
            patch(r#"{"proxy":{"front":{"enabled":true,"server":""}}}"#),
            base
        );
    }

    #[test]
    fn udp_filters_precede_direct_and_follow_ipv4_only() {
        let document = json!({
            "ipStack":"ipv4",
            "udp":{"blockQuic":true, "blockStun":true, "forward":false,
                   "ports":" 53, 443, 1000 - 2000,65535", "timeout":120, "unsupported":"reject"}
        });
        let patch = patch(&document.to_string());
        assert_eq!(
            patch["prepend-rules"],
            json!([
                "IP-CIDR6,::/0,REJECT,no-resolve",
                "AND,((NETWORK,UDP),(DST-PORT,443)),REJECT",
                "AND,((NETWORK,UDP),(DST-PORT,3478/5349/19302-19309)),REJECT",
                "AND,((NETWORK,UDP),(NOT,((DST-PORT,53/443/1000-2000/65535)))),REJECT",
                "NETWORK,UDP,DIRECT"
            ])
        );
        assert_eq!(patch["openweir-udp-rules"], 4);
        assert_eq!(patch["openweir-reject-unsupported-udp"], true);
    }

    #[test]
    fn port_lists_never_insert_raw_rule_text_or_exceed_mihomos_limit() {
        assert_eq!(
            udp_rules(&json!({"ports":"0", "forward":false})),
            ["NETWORK,UDP,REJECT"]
        );
        for ports in [" ", "54-53", "65536", "53,,80", "53)),DIRECT"] {
            assert!(udp_rules(&json!({"ports":ports, "blockQuic":false})).is_empty());
        }
        let ports = (1..=29)
            .map(|n| n.to_string())
            .collect::<Vec<_>>()
            .join(",");
        let rules = udp_rules(&json!({"ports": ports, "blockQuic": false}));
        assert_eq!(rules.len(), 1);
        assert!(rules[0].ends_with("/28))),(NOT,((DST-PORT,29)))),REJECT"));
    }

    #[test]
    fn tcp_preferences_target_supported_mihomo_options() {
        for seconds in [15, 30, 60, 120] {
            let input = json!({"tcp":{"keepAlive":seconds, "fastOpen":false}});
            let patch = patch(&input.to_string());
            assert_eq!(patch["keep-alive-idle"], seconds);
            assert_eq!(patch["keep-alive-interval"], seconds);
            assert_eq!(patch["disable-keep-alive"], false);
            assert_eq!(patch["openweir-tfo"], false);
            assert!(patch.get("tcp-concurrent").is_none());
        }
        for (choice, expected) in [
            ("", "none"),
            ("none", "none"),
            ("ios14", "ios"),
            ("random", "random"),
            ("safari16", "safari16"),
            ("chrome120", "chrome120"),
            ("firefox120", "firefox120"),
        ] {
            let input = json!({"tcp":{"fingerprint":choice}});
            assert_eq!(
                patch(&input.to_string())["openweir-client-fingerprint"],
                expected
            );
        }
        for choice in ["chrome131", "edge106", "unknown"] {
            let input = json!({"tcp":{"fingerprint":choice}});
            assert_eq!(patch(&input.to_string()), patch("{}"));
        }
    }

    #[test]
    fn fake_ip_uses_the_first_host_and_preserves_dns_stack() {
        let custom = patch(r#"{"fakeIpRange":"28.0.0.0/8","ipStack":"ipv4"}"#);
        assert_eq!(
            custom["dns"],
            json!({"ipv6":false,"fake-ip-range":"28.0.0.1/8"})
        );
        assert_eq!(custom["openweir-custom-fake-ip"], true);
        for invalid in ["::/64", "192.0.2.0/30", "bad", "198.18.0.1/16"] {
            assert_eq!(
                patch(&json!({"fakeIpRange":invalid}).to_string()),
                patch("{}")
            );
        }
    }
}
