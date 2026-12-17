use super::*;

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
