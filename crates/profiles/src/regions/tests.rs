use super::*;
use std::collections::BTreeMap;

#[test]
fn names_place_nodes_as_subconv_does() {
    for (name, want) in [
        ("🇭🇰 香港 01", "HK"),
        ("香港 IPLC", "HK"),
        ("CN2 GIA 香港", "HK"),
        ("日本东京 02", "JP"),
        ("JP-Tokyo", "JP"),
        ("USA 01", "US"),
        ("New Jersey 01", "US"),
        ("UK 01", "GB"),
        ("Singapore Premium", "SG"),
        ("印度尼西亚 01", "ID"),
        ("印度 01", "IN"),
        ("台湾 01", "TW"),
        ("南韓 01", "KR"),
        ("North Korea", "KP"),
        ("肯尼亚 01", "KE"),
        ("🇰🇪 Nairobi", "KE"),
        ("Romania 01", "RO"),
        ("Somalia", "SO"),
        ("索马里", "SO"),
        ("Papua New Guinea", "PG"),
        ("巴布亚新几内亚", "PG"),
        ("中国香港", "HK"),
        ("回国 01", "CN"),
        ("CN 01", "CN"),
        ("剩余流量 12 GB", OTHER),
        ("Premium 100GB", OTHER),
        ("CN2 GIA", OTHER),
        ("AI 专线", OTHER),
        ("Netflix NF", OTHER),
        ("内蒙古", OTHER),
        ("Mars 1", OTHER),
        ("HongKong", "HK"),
        ("🇺🇲 US 01", "US"),
        ("🇺🇲 USA-LA", "US"),
        ("🇺🇲 美西 02", "US"),
        ("🇨🇳 TW 01", "TW"),
        ("🇨🇳 台湾 01", "TW"),
        ("🇨🇳 Node", "CN"),
        ("🇺🇸 US Atlanta Georgia", "US"),
        ("US Atlanta Georgia", "US"),
        ("Jersey City US", "US"),
        ("Georgia 01", "GE"),
        ("Jersey", "JE"),
        ("上海 地区", OTHER),
        ("🇭🇰 HK | To Go", "HK"),
        ("HK | To Go", "HK"),
        ("Togo 01", "TG"),
        ("İstanbul", "TR"),
    ] {
        assert_eq!(region_of(name), want, "{name}");
    }
}

#[test]
fn every_region_has_a_place_and_a_name_in_each_language() {
    let table = current();
    assert!(table.codes().count() > 240);
    assert_eq!(table.codes().last(), Some(OTHER));
    for code in table.codes().filter(|&code| code != OTHER) {
        let region = table.get(code).unwrap();
        for language in [
            "en", "zh-CN", "zh-TW", "ja", "ko", "de", "fr", "es", "it", "pt",
        ] {
            assert!(region.names.contains_key(language), "{code} {language}");
        }
        assert!(place(code).is_some());
    }
    let tw = table.get("TW").unwrap();
    for (tag, want) in [
        ("zh-Hant-HK", "台灣"),
        ("zh", "台湾"),
        ("nl", "Taiwan"),
        ("zh-Hans-TW", "台湾"),
        ("zh_Hans_HK", "台湾"),
        ("zh-Hant-CN", "台灣"),
        ("zh-TW", "台灣"),
        ("zh-MO", "台灣"),
        ("zh-SG", "台湾"),
    ] {
        assert_eq!(tw.name(tag), want, "{tag}");
    }
    assert_eq!(table.get("JP").unwrap().name("ko-KR"), "일본");
    assert!(known(OTHER) && known("KE") && !known("XX"));
}

#[test]
fn a_downloaded_table_replaces_the_bundled_one() {
    for bad in [
        "[]",
        r#"[{"code":"ke","lon":0,"lat":0,"names":{"en":"Kenya"},"words":["kenya"]}]"#,
        r#"[{"code":"KE","lon":0,"lat":0,"names":{"en":"Kenya"},"words":["Kenya"]}]"#,
        r#"[{"code":"KE","lon":0,"lat":95,"names":{"en":"Kenya"},"words":["kenya"]}]"#,
    ] {
        assert!(parse(bad).is_none(), "{bad}");
    }
    let table = parse(r#"[{"code":"KE","lon":36.8,"lat":-1.3,"names":{"en":"Kenya"},"words":["kenya","内罗毕"],"codes":["KE"]}]"#).unwrap();
    assert_eq!(
        (table.of("内罗毕 01"), table.of("KE-02"), table.of("Tokyo")),
        ("KE", "KE", OTHER)
    );
    let blank = parse(r#"[{"code":"KE","lon":0,"lat":0,"names":{"en":"Kenya"},"words":["kenya"," "],"codes":[""]}]"#).unwrap();
    assert_eq!(blank.of("Nairobi"), OTHER);
    assert!(install(BUNDLED) && current().downloaded().is_none());
}

#[test]
fn place_names_rank_by_original_length_then_table_order() {
    let table = parse(r#"[
        {"code":"AA","lon":0,"lat":0,"names":{"en":"A"},"words":["one","ab cd","东南"]},
        {"code":"BB","lon":0,"lat":0,"names":{"en":"B"},"words":["two","abcd","north"],"codes":["BB"]},
        {"code":"CC","lon":0,"lat":0,"names":{"en":"C"},"words":["central"],"last":true}
    ]"#).unwrap();
    assert_eq!(table.of("Two One"), "AA");
    assert_eq!(table.of("Two ABCD"), "AA");
    assert_eq!(table.of("xABCDef"), OTHER);
    assert_eq!(table.of("东南 north"), "BB");
    assert_eq!(table.of("central BB"), "BB");
    assert_eq!(table.of("🇨🇨 central One"), "AA");
}

const CASES: &str = include_str!("../../../../resources/region-cases.json");

fn cases() -> serde_json::Value {
    serde_json::from_str(CASES).unwrap()
}

#[test]
fn names_place_nodes_as_every_client_does() {
    for case in cases()["names"].as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        assert_eq!(region_of(name), case["region"].as_str().unwrap(), "{name}");
    }
}

#[test]
fn nodes_key_as_every_client_does() {
    for case in cases()["keys"].as_array().unwrap() {
        let port = case["port"].as_u64().unwrap() as u16;
        assert_eq!(
            key(
                case["protocol"].as_str().unwrap(),
                case["server"].as_str().unwrap(),
                port
            ),
            case["key"].as_str().unwrap()
        );
    }
    assert_eq!(
        key("Shadowsocks", "203.0.113.7", 8388),
        key("ss", "203.0.113.7", 8388)
    );
    assert_eq!(
        key("GostRelay", "[2001:DB8::1]", 1),
        "gost-relay://[2001:db8::1]:1"
    );
}

#[test]
fn exits_place_nodes_before_their_names() {
    let now = 100 * 86_400;
    for (at, case) in cases()["regions"].as_array().unwrap().iter().enumerate() {
        let name = case["name"].as_str().unwrap();
        let node = key("ss", "203.0.113.7", at as u16 + 1);
        let mut exits = Exits::default();
        if let Some(country) = case["exit"].as_str() {
            let age = case["age_days"].as_i64().unwrap() * 86_400;
            exits.nodes.insert(
                node.clone(),
                Exit {
                    ip: "203.0.113.7".parse().unwrap(),
                    country: country.into(),
                    at: now - age,
                },
            );
        }
        assert_eq!(
            exits.region(name, &node),
            case["region"].as_str().unwrap(),
            "{case}"
        );
        assert_eq!(
            exits.wanted(name, &node, now),
            case["probe"].as_bool().unwrap(),
            "{case}"
        );
        let placed = exits.regions([node.as_str()]);
        match exits.country(&node) {
            Some(code) => assert_eq!(placed, BTreeMap::from([(node.clone(), code.to_owned())])),
            None => assert!(placed.is_empty()),
        }
    }
}

#[test]
fn only_table_regions_from_a_trace_place_a_node() {
    let node = key("ss", "relay.example", 443);
    for case in cases()["learned"].as_array().unwrap() {
        let loc = case["loc"].as_str().unwrap();
        assert_eq!(placeable(loc), case["cached"].as_bool().unwrap(), "{case}");
        let mut exits = Exits::default();
        if placeable(loc) {
            exits.nodes.insert(
                node.clone(),
                Exit {
                    ip: "203.0.113.7".parse().unwrap(),
                    country: loc.into(),
                    at: 0,
                },
            );
        }
        let name = case["name"].as_str().unwrap();
        assert_eq!(
            exits.region(name, &node),
            case["region"].as_str().unwrap(),
            "{case}"
        );
    }
}

#[test]
fn exit_places_take_a_city_only_in_the_exit_country() {
    let node = key("vmess", "relay.example", 443);
    for case in cases()["places"].as_array().unwrap() {
        let mut exits = Exits::default();
        if let Some(exit) = case["exit"].as_object() {
            let ip: std::net::IpAddr = exit["ip"].as_str().unwrap().parse().unwrap();
            exits.nodes.insert(
                node.clone(),
                Exit {
                    ip,
                    country: exit["country"].as_str().unwrap().into(),
                    at: 1,
                },
            );
            if let Some(city) = case["city"].as_object() {
                exits.cities.insert(
                    city["ip"].as_str().unwrap().parse().unwrap(),
                    City {
                        country: city["country"].as_str().unwrap().into(),
                        city: city["city"].as_str().unwrap().into(),
                        lat: city["lat"].as_f64().unwrap(),
                        lon: city["lon"].as_f64().unwrap(),
                        lang: "en".into(),
                        at: 1,
                    },
                );
            }
        }
        let want = case["place"].as_object().map(|place| ExitPlace {
            country: place["country"].as_str().unwrap().into(),
            city: place["city"].as_str().map(str::to_owned),
            lat: place["lat"].as_f64(),
            lon: place["lon"].as_f64(),
        });
        assert_eq!(exits.place(&node), want, "{case}");
    }
}

#[test]
fn exits_forget_nodes_that_are_gone_and_their_cities() {
    let ip = |last: u8| std::net::IpAddr::from([203, 0, 113, last]);
    let mut exits = Exits::default();
    for (port, last) in [(1, 7), (2, 8)] {
        exits.nodes.insert(
            key("ss", "relay.example", port),
            Exit {
                ip: ip(last),
                country: "JP".into(),
                at: 1,
            },
        );
        exits.cities.insert(
            ip(last),
            City {
                country: "JP".into(),
                city: "Tokyo".into(),
                lat: 35.7,
                lon: 139.7,
                lang: "en".into(),
                at: 1,
            },
        );
    }
    assert!(!exits.needs_city(ip(7), "en") && exits.needs_city(ip(7), "ja"));
    assert!(exits.needs_city(ip(9), "en"));
    exits.retain(&std::collections::HashSet::from([key(
        "ss",
        "relay.example",
        2,
    )]));
    assert_eq!(exits.nodes.len(), 1);
    assert_eq!(exits.cities.keys().copied().collect::<Vec<_>>(), [ip(8)]);
    assert!(exits.within(&key("ss", "relay.example", 2), 10, 600));
    assert!(!exits.within(&key("ss", "relay.example", 2), 601, 600));
}
