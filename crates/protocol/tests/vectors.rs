use prost::Message;
use protocol::{
    frame::{self, HEADER_SIZE, Kind},
    pb::{self, request::Method, response::Result as Reply},
};

fn vector(key: &str) -> Vec<u8> {
    let data = include_str!("../../../core/testdata/control-vectors.json");
    let (_, value) = data.split_once(&format!("\"{key}\"")).unwrap();
    let hex = value.split('"').nth(1).unwrap();
    assert_eq!(hex.len() % 2, 0);
    (0..hex.len())
        .step_by(2)
        .map(|offset| u8::from_str_radix(&hex[offset..offset + 2], 16).unwrap())
        .collect()
}

fn response(name: &str) -> (u64, Reply) {
    let packet = vector(&format!("{name}_response_frame"));
    let (header, payload) = packet.split_first_chunk::<HEADER_SIZE>().unwrap();
    assert_eq!(
        frame::parse_header(header, Kind::Response).unwrap(),
        payload.len()
    );
    let response = pb::Response::decode(payload).unwrap();
    (response.id, response.result.unwrap())
}

#[test]
fn request_encoding_matches_go() {
    let composition = pb::Composition {
        sources: vec![pb::CompositionSource {
            id: "sub-a".into(),
            name: "示例订阅 A".into(),
            yaml: "proxies: []\n".into(),
        }],
        info_filter: "剩余|到期".into(),
        plan_json: r#"{"version": 1}"#.into(),
        ..Default::default()
    };
    let overrides = vec![String::from("mode: rule\n")];
    let cases = [
        ("get_info", 1, Method::GetInfo(Default::default())),
        ("expired", 9, Method::GetInfo(Default::default())),
        ("recovery_status", 10, Method::GetStatus(Default::default())),
        (
            "validate_composition",
            2,
            Method::Validate(pb::ValidateRequest {
                source: Some(pb::validate_request::Source::Composition(
                    composition.clone(),
                )),
                overrides: overrides.clone(),
            }),
        ),
        (
            "inspect_source",
            3,
            Method::InspectSource(pb::InspectSourceRequest {
                yaml: "proxies: []\n".into(),
                info_filter: "剩余".into(),
            }),
        ),
        (
            "list_geo_categories",
            4,
            Method::ListGeoCategories(Default::default()),
        ),
        (
            "preview_group",
            5,
            Method::PreviewGroup(pb::PreviewGroupRequest {
                composition: Some(composition.clone()),
                group_id: "g-1".into(),
            }),
        ),
        (
            "match_rule",
            6,
            Method::MatchRule(pb::MatchRuleRequest {
                source: Some(pb::match_rule_request::Source::Composition(
                    composition.clone(),
                )),
                overrides: overrides.clone(),
                host: "example.com".into(),
                port: 80,
                network: "udp".into(),
            }),
        ),
        (
            "convert_to_plan",
            7,
            Method::ConvertToPlan(pb::ConvertToPlanRequest {
                yaml: "rules: []\n".into(),
                source_id: "sub-a".into(),
                locale: "en".into(),
                info_filter: "剩余".into(),
            }),
        ),
        (
            "export_plan",
            8,
            Method::ExportPlan(pb::ExportPlanRequest {
                composition: Some(composition),
                format: pb::ExportFormat::Generated.into(),
                overrides,
                options: Some(pb::RunOptions {
                    mixed_port: 9347,
                    tun_stack: pb::TunStack::Gvisor.into(),
                    ..Default::default()
                }),
            }),
        ),
    ];
    for (name, id, method) in cases {
        let mut request = pb::Request {
            protocol_version: 1,
            id,
            method: Some(method),
            ..Default::default()
        };
        if name == "expired" {
            request.timeout_ms = 5000;
            request.deadline_unix_ms = 1;
        }
        let packet = frame::encode(Kind::Request, &request.encode_to_vec()).unwrap();
        assert_eq!(packet, vector(&format!("{name}_request_frame")), "{name}");
        assert_eq!(
            pb::Request::decode(&packet[HEADER_SIZE..]).unwrap(),
            request
        );
    }
}

#[test]
fn validate_preserves_yaml_order_and_oneof_semantics() {
    use pb::validate_request::Source;

    let mut request = pb::ValidateRequest {
        source: Some(Source::ConfigYaml("a".into())),
        overrides: vec!["b".into(), "c".into()],
    };
    let bytes = b"\x0a\x01a\x12\x01b\x12\x01c";
    assert_eq!(request.encode_to_vec(), bytes);
    assert_eq!(pb::ValidateRequest::decode(&bytes[..]).unwrap(), request);
    request.merge(&b"\x22\x00\x28\x01"[..]).unwrap();
    assert_eq!(
        request.source,
        Some(Source::Composition(Default::default()))
    );
    assert_eq!(request.overrides, ["b", "c"]);
    request.clear();
    assert_eq!(request, pb::ValidateRequest::default());
}

#[test]
fn decodes_go_response() {
    let (1, Reply::GetInfo(info)) = response("get_info") else {
        panic!()
    };
    assert_eq!(info.core_version, "unlinked");
    assert_eq!(info.state(), pb::RunState::Stopped);
    assert_eq!(info.ownership(), pb::Ownership::Available);
}

#[test]
fn decodes_go_recovery_status() {
    let (_, Reply::GetStatus(status)) = response("recovery_status") else {
        panic!()
    };
    assert_eq!(status.state(), pb::RunState::Stopped);
    assert_eq!(status.recovery_state(), pb::RecoveryState::Failed);
    assert_eq!(status.recovery_error, "network_unavailable");
}

fn check_rule(rule: &pb::Rule, kind: &str, payload: &str, entry: &str) {
    assert_eq!(rule.r#type, kind);
    assert_eq!(rule.payload, payload);
    assert_eq!(rule.proxy, "节点选择");
    assert_eq!(rule.entry_id, entry);
}

fn check_node(nodes: &[pb::PoolNode]) -> &pb::PoolNode {
    let [node] = nodes else { panic!() };
    assert_eq!(node.name, "香港 01");
    assert_eq!(node.source_id, "sub-a");
    assert_eq!(node.region, "HK");
    node
}

#[test]
fn decodes_go_composition_report() {
    let (2, Reply::Composition(report)) = response("validate_composition") else {
        panic!()
    };
    let [warning] = report.warnings.as_slice() else {
        panic!()
    };
    assert_eq!(warning.entry_id, "tg");
    assert_eq!(warning.reason, "region_empty");
    assert_eq!(warning.target, "region:US");
    let groups = report
        .groups
        .iter()
        .map(|group| {
            (
                group.id.as_str(),
                group.name.as_str(),
                group.kind(),
                group.region.as_str(),
                group.node_count,
            )
        })
        .collect::<Vec<_>>();
    assert_eq!(
        groups,
        [
            ("proxy", "节点选择", pb::GroupKind::Builtin, "", 0),
            ("region:HK", "🇭🇰 香港", pb::GroupKind::Region, "HK", 1)
        ]
    );
    let [rule] = report.rules.as_slice() else {
        panic!()
    };
    check_rule(rule, "GEOSITE", "telegram", "tg");
    assert_eq!(check_node(&report.nodes).r#type, "Shadowsocks");
}

#[test]
fn decodes_go_routing_methods() {
    let (_, Reply::InspectSource(inspected)) = response("inspect_source") else {
        panic!()
    };
    assert!(inspected.has_rules);
    assert_eq!((inspected.group_count, inspected.rule_count), (1, 2));
    let [node] = inspected.nodes.as_slice() else {
        panic!()
    };
    assert_eq!(node.name, "剩余流量");
    assert_eq!(node.r#type, "Http");
    assert_eq!(node.region, "ZZ");
    assert!(node.info);
    let (_, Reply::ListGeoCategories(categories)) = response("list_geo_categories") else {
        panic!()
    };
    let geosite = categories.geosite.unwrap();
    assert_eq!(geosite.names, ["cn", "telegram"]);
    assert_eq!(geosite.sha256, format!("ab{:062}", 0));
    assert_eq!(geosite.updated_at_unix_ms, 1_761_696_000_000);
    let geoip = categories.geoip.unwrap();
    assert_eq!(geoip.names, ["cn"]);
    assert_eq!(geoip.sha256, "");
}

#[test]
fn decodes_go_plan_methods() {
    let (_, Reply::PreviewGroup(preview)) = response("preview_group") else {
        panic!()
    };
    check_node(&preview.nodes);
    assert_eq!(preview.others, ["DIRECT"]);
    let (_, Reply::MatchRule(matched)) = response("match_rule") else {
        panic!()
    };
    assert!(matched.matched);
    assert_eq!(matched.index, 2);
    assert_eq!(matched.resolved_ip, "192.0.2.1");
    check_rule(
        &matched.rule.unwrap(),
        "DOMAIN-SUFFIX",
        "example.com",
        "web",
    );
    assert_eq!(matched.chain, ["香港 01", "节点选择"]);
    let (_, Reply::ConvertToPlan(converted)) = response("convert_to_plan") else {
        panic!()
    };
    assert_eq!(converted.plan_json, r#"{"version":1}"#);
    assert_eq!(
        (
            converted.group_count,
            converted.merged_group_count,
            converted.rule_count,
            converted.raw_rule_count,
            converted.entry_count
        ),
        (3, 1, 5, 1, 3)
    );
    let [skipped] = converted.skipped.as_slice() else {
        panic!()
    };
    assert_eq!(skipped.rule, "RULE-SET,ads,REJECT");
    assert_eq!(skipped.reason, "rule_set");
    let (_, Reply::ExportPlan(export)) = response("export_plan") else {
        panic!()
    };
    assert_eq!(export.yaml, "proxy-groups: []\n");
}
