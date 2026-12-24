use client::DnsPreferences;
use serde_json::{Value, json};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

const DOMESTIC: &str = "geosite:cn,private";
/// The iOS core has no DNS over QUIC.
const QUIC: bool = !cfg!(target_os = "ios");

fn host_name(text: &str) -> bool {
    text.len() <= 253
        && text.split('.').all(|label| {
            (1..=63).contains(&label.len())
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        })
        && text
            .rsplit('.')
            .next()
            .is_some_and(|last| !last.bytes().all(|byte| byte.is_ascii_digit()))
}

enum Host<'a> {
    Ip(IpAddr),
    Name(&'a str),
}

fn host(authority: &str) -> Option<Host<'_>> {
    let (address, port) = if let Some(rest) = authority.strip_prefix('[') {
        let (address, port) = rest.split_once(']')?;
        let port = match port {
            "" => None,
            port => Some(port.strip_prefix(':')?),
        };
        (Host::Ip(address.parse::<Ipv6Addr>().ok()?.into()), port)
    } else {
        let (address, port) = match authority.split_once(':') {
            Some((address, port)) => (address, Some(port)),
            None => (authority, None),
        };
        let address = match address.parse::<Ipv4Addr>() {
            Ok(ip) => Host::Ip(ip.into()),
            Err(_) => Host::Name(address),
        };
        (address, port)
    };
    if port.is_some_and(|port| {
        !port.bytes().all(|byte| byte.is_ascii_digit())
            || !port.parse::<u16>().is_ok_and(|port| port > 0)
    }) {
        return None;
    }
    match address {
        Host::Name(name) if !host_name(name) => None,
        address => Some(address),
    }
}

/// The Go core asks the server without a query, and with an escaped slash as a slash.
fn path(text: &str) -> bool {
    let bytes = text.as_bytes();
    bytes.len() > 1
        && bytes.iter().enumerate().all(|(at, byte)| match byte {
            b'%' => bytes.get(at + 1..at + 3).is_some_and(|code| {
                code.iter().all(u8::is_ascii_hexdigit) && !code.eq_ignore_ascii_case(b"2f")
            }),
            byte => byte.is_ascii_alphanumeric() || b"-._~!$&'()*+,;=:/".contains(byte),
        })
}

/// The forms the settings page saves, which both kernels take: one bad entry refuses the Go
/// core's whole configuration.
fn server(text: &str, quic: bool) -> bool {
    if text.parse::<IpAddr>().is_ok() {
        return true;
    }
    let Some((scheme, rest)) = text.split_once("://") else {
        return false;
    };
    let (authority, rest) = rest.split_at(rest.find(['/', '?']).unwrap_or(rest.len()));
    let Some(host) = host(authority) else {
        return false;
    };
    match scheme {
        "udp" | "tcp" => rest.is_empty() && matches!(host, Host::Ip(_)),
        "tls" => rest.is_empty(),
        "quic" => quic && rest.is_empty(),
        "https" => !matches!(host, Host::Ip(IpAddr::V6(_))) && path(rest),
        _ => false,
    }
}

fn pattern(text: &str) -> bool {
    if let Some(category) = text.strip_prefix("geosite:") {
        return category.starts_with(|first: char| first.is_ascii_alphanumeric())
            && category
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b"!_-".contains(&byte));
    }
    text.len() <= 253
        && text
            .strip_prefix("+.")
            .unwrap_or(text)
            .split('.')
            .all(|label| {
                label == "*"
                    || (1..=63).contains(&label.len())
                        && label
                            .bytes()
                            .all(|byte| byte.is_ascii_alphanumeric() || b"_-".contains(&byte))
            })
}

fn read(document: &str, quic: bool) -> DnsPreferences {
    let value: Value = serde_json::from_str(document).unwrap_or_default();
    let list = |key: &str, valid: &dyn Fn(&str) -> bool| -> Option<Vec<String>> {
        let entries: Vec<String> = value[key]
            .as_array()?
            .iter()
            .filter_map(Value::as_str)
            .filter(|entry| valid(entry))
            .map(str::to_owned)
            .collect();
        (!entries.is_empty()).then_some(entries)
    };
    let servers = |key| list(key, &|entry| server(entry, quic));
    DnsPreferences {
        real_ip: value["mode"] == "redir-host",
        overseas: servers("overseas"),
        domestic: servers("domestic"),
        nodes: servers("nodes"),
        bootstrap: list("bootstrap", &|entry| entry.parse::<IpAddr>().is_ok()),
        filter: if value["filter"].as_array().is_some_and(Vec::is_empty) {
            Some(vec![])
        } else {
            list("filter", &pattern)
        },
    }
}

pub(super) fn preferences(document: &str) -> DnsPreferences {
    read(document, QUIC)
}

/// Only what the user changed: a subscription or an override may bring its own `dns`.
pub(super) fn apply(patch: &mut Value, dns: &DnsPreferences) {
    if dns.real_ip {
        patch["dns"]["enhanced-mode"] = json!("redir-host");
    }
    if let Some(servers) = &dns.domestic {
        patch["dns"]["nameserver-policy"][DOMESTIC] = json!(servers);
    }
    for (key, entries) in [
        ("nameserver", &dns.overseas),
        ("proxy-server-nameserver", &dns.nodes),
        ("default-nameserver", &dns.bootstrap),
        ("fake-ip-filter", &dns.filter),
    ] {
        if let Some(entries) = entries {
            patch["dns"][key] = json!(entries);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_forms_both_kernels_take_are_kept() {
        for entry in [
            "1.1.1.1",
            "2400:3200::1",
            "udp://8.8.8.8",
            "tcp://8.8.8.8:5353",
            "udp://[2400:3200::1]:53",
            "tls://dns.google",
            "tls://1.1.1.1:853",
            "tls://[2606:4700::1111]",
            "https://dns.google/dns-query",
            "https://1.1.1.1:8443/a%20b/c;x=1&y=2",
            "https://xn--fiq228c.example/dns-query",
        ] {
            assert!(server(entry, false), "{entry}");
        }
        for entry in [
            "",
            "8.8.8.8:53",
            "999.1.1.1",
            "01.1.1.1",
            "dead:beef",
            "[::1]",
            "dns.google",
            "udp://dns.google",
            "udp://2001:db8::1",
            "tcp://1.1.1.1/x",
            "tls://1.1.1.1:0",
            "tls://1.1.1.1:+53",
            "tls://1.1.1.1:853:1",
            "tls://inv!lid",
            "tls://-a.example",
            "tls://256.1.1.1",
            "https://[2606:4700::1111]/dns-query",
            "https://",
            "https:///dns-query",
            "https://dns.google",
            "https://dns.google/",
            "https://dns.google?x=1",
            "https://dns.google/dns-query?x=1",
            "https://dns.google/%2F",
            "https://dns.google/%zz",
            "https://dns.google/a b",
            "https://dns.google/dns-query#proxy",
            "https://user:pw@dns.google/dns-query",
            "HTTPS://dns.google/dns-query",
            "http://dns.google/dns-query",
            "system",
            "quic://dns.adguard-dns.com",
        ] {
            assert!(!server(entry, false), "{entry}");
        }
        assert!(server("quic://dns.adguard-dns.com:784", true));
        for entry in [
            "+.lan",
            "*",
            "time.*.com",
            "+.stun.*.*",
            "a_b.example",
            "geosite:geolocation-!cn",
        ] {
            assert!(pattern(entry), "{entry}");
        }
        for entry in [
            "",
            "+",
            "+.",
            ".lan",
            "a..b",
            "a.+.b",
            "*foo.com",
            "foo.com.",
            "geosite:",
            "geosite:!cn",
            "geosite:cn@ads",
            "rule-set:x",
            "http://foo.com",
        ] {
            assert!(!pattern(entry), "{entry}");
        }
    }

    #[test]
    fn unusable_lists_fall_back_to_the_kernels_own() {
        assert_eq!(read("{}", true), DnsPreferences::default());
        assert_eq!(read("[", true), DnsPreferences::default());
        let document = json!({
            "mode":"fake-ip", "overseas":[], "domestic":["bad"], "nodes":["bad", 1, "tls://dns.google"],
            "bootstrap":["dns.google"], "filter":["a..b"]
        });
        assert_eq!(
            read(&document.to_string(), true),
            DnsPreferences {
                nodes: Some(vec!["tls://dns.google".into()]),
                ..Default::default()
            }
        );
        assert_eq!(read(r#"{"filter":[]}"#, true).filter, Some(vec![]));
        let quic = r#"{"overseas":["quic://dns.google"]}"#;
        assert_eq!(read(quic, false), DnsPreferences::default());
        assert!(read(quic, true).overseas.is_some());
    }

    #[test]
    fn the_override_holds_only_what_changed() {
        let write = |document: Value| {
            let mut patch = json!({"dns":{"ipv6":true}});
            apply(&mut patch, &read(&document.to_string(), true));
            patch["dns"].clone()
        };
        assert_eq!(write(json!({"mode":"fake-ip"})), json!({"ipv6":true}));
        assert_eq!(
            write(json!({
                "mode":"redir-host", "overseas":["1.1.1.1"], "domestic":["223.6.6.6"],
                "nodes":["tls://dns.google"], "bootstrap":["9.9.9.9"], "filter":[]
            })),
            json!({
                "ipv6":true, "enhanced-mode":"redir-host", "nameserver":["1.1.1.1"],
                "nameserver-policy":{"geosite:cn,private":["223.6.6.6"]},
                "proxy-server-nameserver":["tls://dns.google"],
                "default-nameserver":["9.9.9.9"], "fake-ip-filter":[]
            })
        );
    }
}
