package compose

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/openweir/app-native/core/internal/controlpb"
)

func warpAccount(protocol controlpb.WarpProtocol) *controlpb.WarpAccount {
	return &controlpb.WarpAccount{
		DeviceId:      "a1b2c3d4-0000-4000-8000-000000000001",
		Token:         "t0k3n",
		Protocol:      protocol,
		PrivateKey:    "cHJpdmF0ZQ==",
		PeerPublicKey: "cGVlcg==",
		Endpoint:      "162.159.198.1:443",
		AddressV4:     "172.16.0.2",
		AddressV6:     "2606:4700:110:8a36::2",
		ClientId:      "U4An",
	}
}

func composeWith(t *testing.T, plan string, account *controlpb.WarpAccount, extra ...Source) (*Result, error) {
	t.Helper()
	return Compose(Composition{
		Sources:    append(sources(), extra...),
		InfoFilter: testInfoFilter,
		Plan:       []byte(plan),
		Warp:       account,
	})
}

func outbound(result *Result, name string) map[string]any {
	proxies, _ := result.Config["proxies"].([]any)
	for _, raw := range proxies {
		if proxy := raw.(map[string]any); proxy["name"] == name {
			return proxy
		}
	}
	return nil
}

func warnings(result *Result) []string {
	var out []string
	for _, w := range result.Report.Warnings {
		out = append(out, w.EntryId+" "+w.Reason+" "+w.Target)
	}
	return out
}

func composedRules(result *Result) []string {
	var out []string
	for _, raw := range result.Config["rules"].([]any) {
		out = append(out, raw.(string))
	}
	return out
}

const warpPlan = `{"version": 1, "rules": [
  {"id": "ai", "items": [{"type": "DOMAIN-SUFFIX", "value": "openai.com"}], "target": "egress:warp"},
  {"id": "off", "enabled": false, "items": [{"type": "DOMAIN", "value": "off.example"}], "target": "egress:warp"}]%s}`

func TestWarpExitOverMASQUE(t *testing.T) {
	result, err := composeWith(t, strings.Replace(warpPlan, "%s", "", 1), warpAccount(controlpb.WarpProtocol_WARP_PROTOCOL_UNSPECIFIED))
	if err != nil {
		t.Fatal(err)
	}
	if got := warnings(result); len(got) != 0 {
		t.Fatalf("warnings = %v", got)
	}
	if got := composedRules(result); got[0] != "DOMAIN-SUFFIX,openai.com,WARP 出口" {
		t.Fatalf("rules = %v", got)
	}
	got, _ := json.Marshal(outbound(result, "WARP 出口"))
	want := `{"dialer-proxy":"自动选择","dns":["1.1.1.1","2606:4700:4700::1111"],"ip":"172.16.0.2",` +
		`"ipv6":"2606:4700:110:8a36::2","mtu":1280,"name":"WARP 出口","network":"h2","port":443,` +
		`"private-key":"cHJpdmF0ZQ==","public-key":"cGVlcg==","remote-dns-resolve":true,` +
		`"server":"162.159.198.1","type":"masque","udp":true}`
	if string(got) != want {
		t.Fatalf("outbound = %s\nwant %s", got, want)
	}

	h3, err := composeWith(t, strings.Replace(warpPlan, "%s", `, "locale": "en-US"`, 1), warpAccount(controlpb.WarpProtocol_WARP_PROTOCOL_MASQUE_H3))
	if err != nil {
		t.Fatal(err)
	}
	exit := outbound(h3, "WARP exit")
	if exit == nil || exit["type"] != "masque" || exit["network"] != nil || exit["dialer-proxy"] != "Auto" {
		t.Fatalf("HTTP/3 outbound = %v", exit)
	}
}

func TestWarpExitOverWireGuard(t *testing.T) {
	account := warpAccount(controlpb.WarpProtocol_WARP_PROTOCOL_WIREGUARD)
	account.Endpoint = "162.159.192.7:2408"
	plan := strings.Replace(warpPlan, "%s", `, "fallback": "egress:warp", "egress": {"warp": {"via": "region:JP"}}`, 1)
	result, err := composeWith(t, plan, account)
	if err != nil {
		t.Fatal(err)
	}
	exit := outbound(result, "WARP 出口")
	if exit["type"] != "wireguard" || exit["port"] != 2408 || exit["network"] != nil ||
		!slices.Equal(exit["reserved"].([]any), []any{83, 128, 39}) || exit["dialer-proxy"] != "日本" {
		t.Fatalf("outbound = %v", exit)
	}
	if got := composedRules(result); got[len(got)-1] != "MATCH,WARP 出口" {
		t.Fatalf("rules = %v", got)
	}

	account.ClientId = "AAAAAA=="
	if _, err := composeWith(t, plan, account); err == nil || !strings.Contains(err.Error(), "warp account") {
		t.Fatalf("a client_id of four bytes: %v", err)
	}
}

func TestRulesToWarpWaitWhileItIsOff(t *testing.T) {
	result, err := composeWith(t, strings.Replace(warpPlan, "%s", `, "fallback": "egress:warp"`, 1), nil)
	if err != nil {
		t.Fatal(err)
	}
	if got := composedRules(result); strings.Contains(strings.Join(got, "\n"), "openai.com") || got[len(got)-1] != "MATCH,节点选择" {
		t.Fatalf("rules = %v", got)
	}
	want := []string{"ai egress_unavailable egress:warp", "fallback egress_unavailable egress:warp"}
	if got := warnings(result); !slices.Equal(got, want) {
		t.Fatalf("warnings = %v, want %v", got, want)
	}
	if result.Config["proxies"] != nil {
		t.Fatalf("proxies = %v", result.Config["proxies"])
	}

	broken := warpAccount(controlpb.WarpProtocol_WARP_PROTOCOL_MASQUE_H2)
	broken.Endpoint = "162.159.198.1"
	unused, err := composeWith(t, `{"version": 1}`, broken)
	if err != nil {
		t.Fatal(err)
	}
	if got := warnings(unused); !slices.Equal(got, []string{"egress:warp egress_unavailable "}) {
		t.Fatalf("warnings = %v", got)
	}
	if unused.Config["proxies"] != nil || unused.Report.Warp != "" || len(offering(unused)) != 0 {
		t.Fatalf("a broken account is offered: %v", unused.Report)
	}
	if _, err := composeWith(t, strings.Replace(warpPlan, "%s", "", 1), broken); err == nil {
		t.Fatal("an endpoint without a port was accepted")
	}
}

func TestWarpViaFallsBackToAuto(t *testing.T) {
	account := warpAccount(controlpb.WarpProtocol_WARP_PROTOCOL_MASQUE_H2)
	for via, want := range map[string]string{
		"g-empty":   "egress:warp via_empty g-empty",
		"region:KR": "egress:warp via_empty region:KR",
	} {
		plan := strings.Replace(warpPlan, "%s", `, "groups": [{"id": "g-empty", "kind": "custom", "name": "Empty",
			"members": {"regions": ["KR"]}}], "egress": {"warp": {"via": "`+via+`"}}`, 1)
		result, err := composeWith(t, plan, account)
		if err != nil {
			t.Fatal(err)
		}
		if got := warnings(result); !slices.Equal(got, []string{want}) {
			t.Errorf("via %s: warnings = %v", via, got)
		}
		if exit := outbound(result, "WARP 出口"); exit["dialer-proxy"] != "自动选择" {
			t.Errorf("via %s: dialer-proxy = %v", via, exit["dialer-proxy"])
		}
	}
	for _, via := range []string{"DIRECT", "region:*", "g-none", "region:XX"} {
		plan := strings.Replace(warpPlan, "%s", `, "egress": {"warp": {"via": "`+via+`"}}`, 1)
		if _, err := composeWith(t, plan, account); err == nil || !strings.Contains(err.Error(), "egress.warp.via") {
			t.Errorf("via %s: %v", via, err)
		}
	}
}

func offering(result *Result) []string {
	var out []string
	for _, g := range result.Report.Groups {
		switch g.Warp {
		case controlpb.WarpMembership_WARP_MEMBERSHIP_MEMBER:
			out = append(out, g.Id)
		case controlpb.WarpMembership_WARP_MEMBERSHIP_LOOP:
			out = append(out, g.Id+" loops")
		}
	}
	return out
}

func TestWarpIsAMemberOfTheSelectGroups(t *testing.T) {
	const groups = `{"version": 1, "locale": "zh-CN", "groups": [
	  {"id": "region:HK", "kind": "region", "type": "select"},
	  {"id": "g-ai", "kind": "custom", "name": "AI", "members": {"others": ["proxy", "DIRECT"]}},
	  {"id": "g-nodes", "kind": "custom", "name": "Nodes", "members": {"all": true}},
	  {"id": "g-order", "kind": "custom", "name": "Order", "members": {"regions": ["JP"], "others": ["DIRECT"],
	    "node_order": [{"name": "日本 02", "after": 0}]}},
	  {"id": "g-empty", "kind": "custom", "name": "Empty", "members": {"regions": ["KR"]}},
	  {"id": "g-test", "kind": "custom", "name": "Test", "type": "url-test", "members": {"all": true}},
	  {"id": "g-back", "kind": "custom", "name": "Back", "type": "fallback", "members": {"others": ["g-ai"]}},
	  {"id": "g-spread", "kind": "custom", "name": "Spread", "type": "load-balance", "members": {"all": true}}]%s}`
	for _, test := range []struct {
		via  string
		want []string
	}{
		{"", []string{"proxy", "g-ai", "g-nodes", "g-order"}},
		{"region:JP", []string{"proxy", "g-ai", "g-nodes", "g-order"}},
		{"proxy", []string{"proxy loops", "g-ai", "g-nodes", "g-order"}},
		{"g-back", []string{"proxy loops", "g-ai loops", "g-nodes", "g-order"}},
		{"g-nodes", []string{"proxy", "g-ai", "g-nodes loops", "g-order"}},
	} {
		egress := ""
		if test.via != "" {
			egress = `, "egress": {"warp": {"via": "` + test.via + `"}}`
		}
		plan := []byte(strings.Replace(groups, "%s", egress, 1))
		for name, build := range map[string]func(Composition) (*Result, error){"core": Compose, "iOS": ComposeIOS} {
			result, err := build(Composition{Sources: sources(), InfoFilter: testInfoFilter, Plan: plan,
				Warp: warpAccount(controlpb.WarpProtocol_WARP_PROTOCOL_MASQUE_H2)})
			if err != nil {
				t.Fatal(err)
			}
			if got := offering(result); !slices.Equal(got, test.want) || result.Report.Warp != "WARP 出口" {
				t.Errorf("%s via %q: offered in %v as %q, want %v", name, test.via, got, result.Report.Warp, test.want)
			}
			for _, g := range result.Report.Groups {
				config := groupConfig(t, result, g.Name)
				members, _ := config["proxies"].([]string)
				if offered := slices.Contains(test.want, g.Id); offered != slices.Contains(members, "WARP 出口") {
					t.Errorf("%s via %q: %s holds %v", name, test.via, g.Id, members)
				} else if first := config["default-selected"]; offered && members[0] == "WARP 出口" && (first == nil || first == "WARP 出口") {
					t.Errorf("%s via %q: WARP is the default of %s", name, test.via, g.Id)
				}
			}
			if result.Config["proxies"] == nil || outbound(result, "WARP 出口") == nil {
				t.Errorf("%s via %q: the exit is missing", name, test.via)
			}
		}
	}

	result, err := Compose(Composition{Sources: sources(), Plan: []byte(strings.Replace(groups, "%s", "", 1)),
		Warp: warpAccount(controlpb.WarpProtocol_WARP_PROTOCOL_MASQUE_H2)})
	if err != nil {
		t.Fatal(err)
	}
	configs := result.Config["proxy-groups"].([]any)
	if global := configs[len(configs)-1].(map[string]any); !slices.Contains(global["proxies"].([]any), any("WARP 出口")) {
		t.Fatalf("GLOBAL = %v", global)
	}
	off, err := Compose(Composition{Sources: sources(), Plan: []byte(strings.Replace(groups, "%s", "", 1))})
	if err != nil {
		t.Fatal(err)
	}
	if len(offering(off)) != 0 || off.Report.Warp != "" || strings.Contains(marshalled(t, off.Config), "WARP 出口") {
		t.Fatal("WARP is offered while it is off")
	}
}

func TestWarpIsNotOfferedWhereItsNodesDialThrough(t *testing.T) {
	chained := Source{ID: "c", Name: "Chained", YAML: []byte(`
proxies:
  - {name: 日本 90, type: http, server: a.example, port: 8, dialer-proxy: Front}
  - {name: 日本 91, type: http, server: b.example, port: 8, dialer-proxy: 日本 90}
  - {name: 香港 90, type: http, server: c.example, port: 8}
proxy-groups:
  - {name: Front, type: select, proxies: [香港 90]}
`)}
	result, err := composeWith(t, `{"version": 1, "groups": [
	  {"id": "g-front", "kind": "custom", "name": "Front", "members": {"regions": ["HK"], "others": ["DIRECT"]}},
	  {"id": "g-ai", "kind": "custom", "name": "AI", "members": {"others": ["DIRECT"]}},
	  {"id": "g-via", "kind": "custom", "name": "Via", "type": "url-test", "members": {"nodes": [{"source": "c", "name": "日本 91"}]}}],
	  "egress": {"warp": {"via": "g-via"}}}`, warpAccount(controlpb.WarpProtocol_WARP_PROTOCOL_MASQUE_H2), chained)
	if err != nil {
		t.Fatal(err)
	}
	if got := offering(result); !slices.Equal(got, []string{"proxy", "g-front loops", "g-ai"}) {
		t.Fatalf("offered in %v", got)
	}
}

func TestWarpExitNameIsReserved(t *testing.T) {
	clash := Source{ID: "c", Name: "机场 C", YAML: []byte("proxies:\n  - {name: WARP 出口, type: http, server: g.example, port: 8}\n")}
	result, err := composeWith(t, strings.Replace(warpPlan, "%s", "", 1), warpAccount(controlpb.WarpProtocol_WARP_PROTOCOL_MASQUE_H2), clash)
	if err != nil {
		t.Fatal(err)
	}
	last := result.Report.Nodes[len(result.Report.Nodes)-1]
	if last.OriginalName != "WARP 出口" || last.Name != "WARP 出口 · 机场 C" {
		t.Fatalf("the clashing node is %+v", last)
	}
	if outbound(result, "WARP 出口")["type"] != "masque" {
		t.Fatal("the exit lost its name")
	}
	_, err = composeWith(t, `{"version": 1, "groups": [{"id": "g", "kind": "custom", "name": "WARP 出口"}]}`, nil)
	if err == nil || !strings.Contains(err.Error(), "taken") {
		t.Fatalf("a group named as the exit: %v", err)
	}
}

const meshSource = `
proxies:
  - {name: 家里, type: tailscale, auth-key: tskey-auth-x, hostname: openweir}
  - {name: 香港 01, type: ss, server: h.example, port: 9, cipher: aes-128-gcm, password: x}
  - {name: 公司, type: zerotier, network: 8056c2e21c000001}
  - {name: 实验室, type: easytier, network-name: lab, network-secret: s}
  - {name: 剩余流量 1 GB, type: easytier, network-name: info, network-secret: s}
`

func TestIOSStaticOutbounds(t *testing.T) {
	result, err := ComposeIOS(Composition{
		Sources: []Source{{ID: "m", Name: "Networks", YAML: []byte(meshSource)}},
		Plan: []byte(`{"version":1,"locale":"en-US","rules":[
			{"id":"work","items":[{"type":"DOMAIN","value":"lab.example"}],"target":"mesh:et1"}],
			"fallback":"egress:warp"}`),
		Warp: warpAccount(controlpb.WarpProtocol_WARP_PROTOCOL_MASQUE_H2),
		Mesh: testNetworks(),
	})
	if err != nil {
		t.Fatal(err)
	}
	if result.Config["proxy-providers"] != nil || outbound(result, "香港 01") == nil || outbound(result, "家里") == nil {
		t.Fatal("expected inline proxies and Tailscale")
	}
	if outbound(result, "WARP exit")["dialer-proxy"] != reportGroup(result, "auto").Name {
		t.Fatal("missing WARP chain")
	}
	if outbound(result, "公司") != nil || outbound(result, "实验室") != nil || result.Report.Rules[0].Proxy != "REJECT" {
		t.Fatal("unsupported network did not fail closed")
	}
	for _, kind := range []string{"ZeroTier", "EasyTier"} {
		if !strings.Contains(strings.Join(warnings(result), "\n"), kind+": not supported on this platform") {
			t.Fatalf("missing %s warning", kind)
		}
	}
}

func TestSubscriptionMeshProxiesAreLeftOut(t *testing.T) {
	mesh := Source{ID: "m", Name: "组网", YAML: []byte(meshSource)}
	plan := `{"version": 1, "rules": [
	  {"id": "ts", "items": [{"type": "IP-CIDR", "value": "100.64.0.0/10", "no_resolve": true}], "target": "mesh:m/家里"}]}`
	result, err := composeWith(t, plan, nil, mesh)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Report.Mesh) != 0 {
		t.Fatalf("mesh = %v", result.Report.Mesh)
	}
	for _, name := range []string{"家里", "公司", "实验室", "剩余流量 1 GB"} {
		if outbound(result, name) != nil {
			t.Errorf("%s is an outbound", name)
		}
	}
	payload := result.Config["proxy-providers"].(map[string]any)["pool:m"].(map[string]any)["payload"].([]any)
	if len(payload) != 1 || payload[0].(map[string]any)["name"] != "香港 01 · 组网" {
		t.Fatalf("pool:m holds %v", payload)
	}
	if lines := composedRules(result); lines[0] != "IP-CIDR,100.64.0.0/10,REJECT,no-resolve" {
		t.Fatalf("rules = %v", lines)
	}
	if got := warnings(result); !slices.Equal(got, []string{"ts mesh_missing mesh:m/家里"}) {
		t.Fatalf("warnings = %v", got)
	}
}

func TestMeshTargetsAreNotMembers(t *testing.T) {
	for _, plan := range []string{
		`{"version": 1, "groups": [{"id": "g", "kind": "custom", "name": "G", "members": {"others": ["mesh:m/家里"]}}]}`,
		`{"version": 1, "groups": [{"id": "g", "kind": "custom", "name": "G", "members": {"others": ["egress:warp"]}}]}`,
		`{"version": 1, "fallback": "mesh:"}`,
		`{"version": 1, "fallback": "mesh:a b"}`,
		`{"version": 1, "fallback": "mesh:/家里"}`,
		`{"version": 1, "fallback": "egress:tor"}`,
	} {
		if _, err := ParsePlan([]byte(plan)); err == nil {
			t.Errorf("%s was accepted", plan)
		}
	}
}

func TestInspectLeavesOutMeshProxies(t *testing.T) {
	inspected, err := Inspect([]byte(meshSource), testInfoFilter, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	var nodes, left []string
	for _, n := range inspected.Nodes {
		nodes = append(nodes, n.Name+" "+n.Type)
	}
	for _, w := range inspected.Warnings {
		if w.Code == WarningMeshNodeSkipped {
			left = append(left, w.Detail)
		}
	}
	if !slices.Equal(nodes, []string{"香港 01 Shadowsocks"}) {
		t.Fatalf("nodes = %v", nodes)
	}
	if want := []string{"家里", "公司", "实验室", "剩余流量 1 GB"}; !slices.Equal(left, want) {
		t.Fatalf("left out %v\nwant %v", left, want)
	}
}

func TestMeshProxiesLeaveNoDanglingReferences(t *testing.T) {
	parsed, err := parseSubscription([]byte(`
proxies:
  - {name: 香港 01, type: ss, server: h.example, port: 9, cipher: aes-128-gcm, password: x}
  - {name: 家里, type: tailscale, auth-key: tskey-auth-x}
  - {name: 经家里, type: ss, server: j.example, port: 9, cipher: aes-128-gcm, password: x, dialer-proxy: 家里}
proxy-groups:
  - {name: 选择, type: select, proxies: [香港 01, 家里]}
  - {name: 内网, type: select, proxies: [家里, 经家里]}
rules:
  - IP-CIDR,100.64.0.0/10,家里,no-resolve
  - AND,((DOMAIN-SUFFIX,lab.internal),(DST-PORT,22)),家里
  - DOMAIN-SUFFIX,corp.internal,内网
  - MATCH,选择
`), nil)
	if err != nil {
		t.Fatal(err)
	}
	if got := marshalled(t, parsed.Profile["proxies"]); strings.Contains(got, "家里") {
		t.Fatalf("proxies = %s", got)
	}
	groups := map[string]string{}
	for _, raw := range parsed.Profile["proxy-groups"].([]any) {
		group := raw.(map[string]any)
		groups[group["name"].(string)] = marshalled(t, group["proxies"])
	}
	if groups["选择"] != `["香港 01"]` || groups["内网"] != `["REJECT"]` {
		t.Fatalf("groups = %v", groups)
	}
	var rules []string
	for _, raw := range parsed.Profile["rules"].([]any) {
		rules = append(rules, raw.(string))
	}
	want := []string{"IP-CIDR,100.64.0.0/10,REJECT,no-resolve", "AND,((DOMAIN-SUFFIX,lab.internal),(DST-PORT,22)),REJECT",
		"DOMAIN-SUFFIX,corp.internal,内网", "MATCH,选择"}
	if !slices.Equal(rules, want) {
		t.Fatalf("rules = %v\nwant %v", rules, want)
	}
	var codes []string
	for _, w := range parsed.Warnings {
		codes = append(codes, w.Code+" "+w.Detail)
	}
	if want := []string{"mesh_node_skipped 家里", "unknown_reference 经家里: dialer-proxy 家里"}; !slices.Equal(codes, want) {
		t.Fatalf("warnings = %v", codes)
	}
}

func TestMeshOnlySubscriptionReadsAsEmpty(t *testing.T) {
	inspected, err := Inspect([]byte("proxies:\n  - {name: 家里, type: tailscale, auth-key: tskey-auth-x}\n"), "", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(inspected.Nodes) != 0 || len(inspected.Warnings) != 1 || inspected.Warnings[0].Code != WarningMeshNodeSkipped {
		t.Fatalf("inspected = %v", inspected)
	}
}

func TestASkippedMeshNodeLeavesOneNotice(t *testing.T) {
	inspected, err := Inspect([]byte(`
proxies:
  - {name: 香港 01, type: ss, server: h.example, port: 9, cipher: aes-128-gcm, password: x}
  - {name: 公司, type: zerotier}
  - {name: 家里, type: tailscale, auth-key: tskey-auth-x, unknown-option: 1}
`), "", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, w := range inspected.Warnings {
		got = append(got, w.Code+" "+w.Detail)
	}
	if want := []string{"mesh_node_skipped 家里", "mesh_node_skipped 公司"}; !slices.Equal(got, want) {
		t.Fatalf("warnings = %v\nwant %v", got, want)
	}
}
