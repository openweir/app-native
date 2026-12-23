package compose

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/openweir/app-native/core/internal/controlpb"
	"github.com/openweir/app-native/core/internal/cputest"
)

const subscriptionA = `
proxies:
  - {name: 香港 01, type: ss, server: a.example, port: 1, cipher: aes-128-gcm, password: x}
  - {name: 🇯🇵 东京 02, type: trojan, server: b.example, port: 2, password: x}
  - {name: 剩余流量：10 GB, type: ss, server: c.example, port: 3, cipher: aes-128-gcm, password: x}
  - {name: US-LA 0.1x, type: vmess, server: d.example, port: 4, uuid: 2b4e5d0c-6c41-4b1e-9d5a-0a6f2f3c9e11, cipher: auto}
  - {name: 香港 01, type: ss, server: dup.example, port: 5, cipher: aes-128-gcm, password: x}
proxy-groups:
  - {name: PROXY, type: select, proxies: [香港 01]}
rules:
  - MATCH,PROXY
`

const subscriptionB = `
proxies:
  - {name: 香港 01, type: http, server: e.example, port: 6}
  - {name: Mars 1, type: http, server: f.example, port: 7}
`

const testInfoFilter = "剩余|到期|流量"

func sources() []Source {
	return []Source{
		{ID: "a", Name: "机场 A", YAML: []byte(subscriptionA)},
		{ID: "b", Name: "机场 B", YAML: []byte(subscriptionB)},
	}
}

func composeOK(t *testing.T, plan string) *Result {
	t.Helper()
	result, err := Compose(Composition{Sources: sources(), InfoFilter: testInfoFilter, Plan: []byte(plan)})
	if err != nil {
		t.Fatalf("Compose: %v", err)
	}
	return result
}

func groupConfig(t *testing.T, result *Result, name string) map[string]any {
	t.Helper()
	for _, raw := range result.Config["proxy-groups"].([]any) {
		if group := raw.(map[string]any); group["name"] == name {
			return group
		}
	}
	t.Fatalf("no group %q in %v", name, result.Config["proxy-groups"])
	return nil
}

func reportGroup(result *Result, id string) *controlpb.ComposedGroup {
	for _, group := range result.Report.Groups {
		if group.Id == id {
			return group
		}
	}
	return nil
}

func TestRegionVectors(t *testing.T) {
	raw, err := os.ReadFile("../../../resources/region-cases.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases struct {
		Names []struct{ Name, Region string }
		Keys  []struct {
			Protocol, Server, Key string
			Port                  uint16
		}
	}
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases.Names) == 0 || len(cases.Keys) == 0 {
		t.Fatal("missing shared region vectors")
	}
	for _, c := range cases.Names {
		if got := RegionOf(c.Name); got != c.Region {
			t.Errorf("RegionOf(%q) = %q, want %q", c.Name, got, c.Region)
		}
	}
	for _, c := range cases.Keys {
		got := nodeKey(map[string]any{"type": c.Protocol, "server": c.Server, "port": c.Port})
		if got != c.Key {
			t.Errorf("nodeKey(%q) = %q, want %q", c.Server, got, c.Key)
		}
	}
	if key := nodeKey(map[string]any{"type": "vmess", "server": "[2001:DB8::1]", "port": 443}); key != "vmess://[2001:db8::1]:443" {
		t.Errorf("bracketed IPv6 key = %q", key)
	}
}

func TestRegionTable(t *testing.T) {
	for name, want := range map[string]string{
		"香港 01":             "HK",
		"🇭🇰 HK-02 IPLC":     "HK",
		"HKG01":             "HK",
		"Hong Kong 03":      "HK",
		"🇨🇳 台湾 01":          "TW",
		"🇯🇵 东京 02":          "JP",
		"JP01":              "JP",
		"US-LA 0.1x":        "US",
		"美国 洛杉矶 CN2 GIA":    "US",
		"RUSSIA 1":          "RU",
		"plus 1":            OtherRegion,
		"🇷🇺 Moscow":         "RU",
		"印度尼西亚 01":          "ID",
		"印度 孟买":             "IN",
		"澳门 01":             "MO",
		"澳洲 悉尼":             "AU",
		"中国香港 01":           "HK",
		"回国 上海":             "CN",
		"CN2 GIA 香港":        "HK",
		"Mars 1":            OtherRegion,
		"Singapore Premium": "SG",
		"UK 01":             "GB",
		"剩余流量 12 GB":        OtherRegion,
		"Premium 100GB":     OtherRegion,
	} {
		if got := RegionOf(name); got != want {
			t.Errorf("RegionOf(%q) = %s, want %s", name, got, want)
		}
	}
	seen := map[string]bool{}
	for _, region := range Regions {
		if seen[region.Code] || region.Name("zh") == "" || region.Name("en") == "" {
			t.Errorf("region %+v repeats or misses a field", region)
		}
		seen[region.Code] = true
	}
	if last := Regions[len(Regions)-1]; last.Code != OtherRegion || last.groupName("ja", nil) != "その他の地域" {
		t.Errorf("the table ends with %s, want the catch-all %s", last.Code, OtherRegion)
	}
}

func TestAPlanCarriesANewerRegionTable(t *testing.T) {
	table := `[{"code":"KE","lon":36.8,"lat":-1.3,"names":{"en":"Kenya","zh-CN":"肯尼亚"},"words":["kenya","内罗毕"]}]`
	plan, err := ParsePlan([]byte(`{"version": 1, "locale": "zh-CN", "region_table": ` + table + `}`))
	if err != nil {
		t.Fatal(err)
	}
	if got := plan.regions().of("内罗毕 01"); got != "KE" {
		t.Errorf("a node in Nairobi is in %s", got)
	}
	if got := plan.regions().of("香港 01"); got != OtherRegion {
		t.Errorf("a table without Hong Kong places it in %s", got)
	}
	if region, err := plan.regions().get("KE"); err != nil || region.groupName(plan.Locale, nil) != "肯尼亚" {
		t.Errorf("the Kenya group is %v, %v", region, err)
	}
	if _, err := ParsePlan([]byte(`{"version": 1, "region_table": [{"code": "ke"}]}`)); err == nil {
		t.Error("a broken region table passed")
	}
}

func TestACustomGroupKeepsTheNameOfARegion(t *testing.T) {
	for locale, name := range map[string]string{localeZH: "意大利", localeEN: "Italy"} {
		if got := builtinRegions.byCode["IT"].groupName(locale, nil); got != name {
			t.Fatalf("the Italy group is %q in %s", got, locale)
		}
		result := composeOK(t, `{"version": 1, "locale": "`+locale+`", "groups": [{"id": "g", "kind": "custom", "name": "`+name+`"}]}`)
		if reportGroup(result, "region:IT") != nil || reportGroup(result, "g").GetName() != name {
			t.Errorf("%s: groups %v", locale, result.Report.Groups)
		}
	}
	result := composeOK(t, `{"version": 1, "groups": [{"id": "g", "kind": "custom", "name": "香港"}]}`)
	if reportGroup(result, "g").GetName() != "香港" || reportGroup(result, "region:HK").GetName() != "香港 (HK)" {
		t.Fatalf("a group named as a region with nodes: %v", result.Report.Groups)
	}
}

func TestPlacePutsNamesWhereInspectWould(t *testing.T) {
	const table = `[{"code":"KE","lon":36.8,"lat":-1.3,"names":{"en":"Kenya","zh-CN":"肯尼亚"},"words":["savanna"]}]`
	names := []string{"Savanna 01", "香港 01"}
	for _, c := range []struct {
		table json.RawMessage
		want  []string
	}{{nil, []string{OtherRegion, "HK"}}, {json.RawMessage(table), []string{"KE", OtherRegion}}} {
		got, err := Place(names, c.table)
		if err != nil || !slices.Equal(got, c.want) {
			t.Errorf("Place(%s) = %v, %v; want %v", c.table, got, err, c.want)
		}
	}
	if _, err := Place(names, json.RawMessage(`{`)); err == nil {
		t.Error("Place took a broken region table")
	}
}

func TestInspectPlacesNodesWithThePlansRegionTable(t *testing.T) {
	const table = `[{"code":"KE","lon":36.8,"lat":-1.3,"names":{"en":"Kenya","zh-CN":"肯尼亚"},"words":["kenya","内罗毕"]}]`
	const source = "proxies:\n  - {name: 内罗毕 01, type: http, server: k.example, port: 1}\n  - {name: 香港 01, type: http, server: h.example, port: 2}\n"
	result, err := Compose(Composition{Sources: []Source{{ID: "s", Name: "S", YAML: []byte(source)}}, Plan: []byte(`{"version": 1, "region_table": ` + table + `}`)})
	if err != nil {
		t.Fatal(err)
	}
	regions := func(table json.RawMessage) []string {
		t.Helper()
		inspection, err := Inspect([]byte(source), "", nil, table)
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		for _, n := range inspection.Nodes {
			got = append(got, n.Region)
		}
		return got
	}
	var composed []string
	for _, n := range result.Report.Nodes {
		composed = append(composed, n.Region)
	}
	if got := regions(result.RegionTable); !slices.Equal(got, composed) || !slices.Equal(got, []string{"KE", OtherRegion}) {
		t.Errorf("inspected in %v, composed in %v", got, composed)
	}
	if got := regions(nil); got[1] != "HK" {
		t.Errorf("the built-in table places Hong Kong in %s", got[1])
	}
	if _, err := Inspect([]byte(source), "", nil, json.RawMessage(`[{"code": "ke"}]`)); err == nil {
		t.Error("a broken region table passed")
	}
}

func TestAPlanNamesItsGroupsInTheClientsLanguage(t *testing.T) {
	plan, err := ParsePlan([]byte(`{"version": 1, "locale": "ja-JP", "names": {"proxy": "プロキシ", "warp": "WARP 出口"}}`))
	if err != nil {
		t.Fatal(err)
	}
	if got := plan.builtinName(GroupProxy); got != "プロキシ" {
		t.Errorf("proxy is called %q", got)
	}
	if got := plan.builtinName(GroupAuto); got != "Auto" {
		t.Errorf("auto without a name is called %q", got)
	}
	if region, err := plan.regions().get("JP"); err != nil || region.groupName(plan.Locale, nil) != "日本" {
		t.Errorf("the Japan group is %v, %v", region, err)
	}
	if _, err := ParsePlan([]byte(`{"version": 1, "locale": "ru"}`)); err == nil {
		t.Error("an unknown locale passed")
	}
}

func TestPoolDropsInfoNodesAndRenamesClashes(t *testing.T) {
	result := composeOK(t, `{"version": 1}`)
	var got []string
	for _, node := range result.Report.Nodes {
		got = append(got, node.SourceId+"/"+node.OriginalName+" → "+node.Name+" "+node.Region+" "+node.Type)
	}
	want := []string{
		"a/香港 01 → 香港 01 HK Shadowsocks",
		"a/🇯🇵 东京 02 → 🇯🇵 东京 02 JP Trojan",
		"a/US-LA 0.1x → US-LA 0.1x US Vmess",
		"a/香港 01 2 → 香港 01 2 HK Shadowsocks",
		"b/香港 01 → 香港 01 · 机场 B HK Http",
		"b/Mars 1 → Mars 1 ZZ Http",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("pool =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	providers := result.Config["proxy-providers"].(map[string]any)
	payload := providers["pool:b"].(map[string]any)["payload"].([]any)
	if payload[0].(map[string]any)["name"] != "香港 01 · 机场 B" || providers["pool:a"].(map[string]any)["type"] != "inline" {
		t.Fatalf("providers = %v", providers)
	}
}

func TestDefaultGroups(t *testing.T) {
	result := composeOK(t, `{"version": 1}`)
	var names []string
	for _, group := range result.Report.Groups {
		names = append(names, group.Id+"="+group.Name)
	}
	want := []string{"proxy=节点选择", "auto=自动选择", "region:HK=香港", "region:JP=日本",
		"region:US=美国", "region:ZZ=其他地区"}
	if !slices.Equal(names, want) {
		t.Fatalf("groups = %v, want %v", names, want)
	}
	proxy := groupConfig(t, result, "节点选择")
	if proxy["type"] != "select" || !slices.Equal(proxy["proxies"].([]string),
		[]string{"自动选择", "香港", "日本", "美国", "其他地区", "DIRECT"}) ||
		!slices.Equal(proxy["use"].([]any), []any{"pool:a", "pool:b"}) || proxy["filter"] != nil {
		t.Fatalf("节点选择 = %v", proxy)
	}
	if got := reportGroup(result, "proxy"); got.NodeCount != 6 {
		t.Fatalf("report of proxy = %v", got)
	}
	auto := groupConfig(t, result, "自动选择")
	if auto["type"] != "url-test" || auto["filter"] != nil || len(auto["use"].([]any)) != 2 {
		t.Fatalf("自动选择 = %v", auto)
	}
	hk := groupConfig(t, result, "香港")
	if hk["type"] != "url-test" || hk["filter"] != `^(?:香港\ 01|香港\ 01\ 2|香港\ 01\ ·\ 机场\ B)$` ||
		!slices.Equal(hk["use"].([]any), []any{"pool:a", "pool:b"}) {
		t.Fatalf("香港 = %v", hk)
	}
	if got := reportGroup(result, "region:HK"); got.Kind != controlpb.GroupKind_GROUP_KIND_REGION || got.Region != "HK" || got.NodeCount != 3 {
		t.Fatalf("report of region:HK = %v", got)
	}
}

func TestEnglishNamesAndRegionSettings(t *testing.T) {
	result := composeOK(t, `{"version": 1, "locale": "en-US", "groups": [
		{"id": "region:JP", "kind": "region", "type": "select", "hidden": true},
		{"id": "proxy", "kind": "builtin", "name": "Main"}]}`)
	jp := groupConfig(t, result, "Japan")
	if jp["type"] != "select" || jp["hidden"] != true {
		t.Fatalf("Japan = %v", jp)
	}
	groupConfig(t, result, "Auto")
	if proxy := groupConfig(t, result, "Main"); proxy["proxies"].([]string)[0] != "Auto" {
		t.Fatalf("Main = %v", proxy)
	}
}

func TestCustomGroupMembers(t *testing.T) {
	result := composeOK(t, `{"version": 1, "groups": [
		{"id": "g", "kind": "custom", "name": "我的组", "type": "fallback",
		 "members": {"regions": ["JP"], "sources": ["b"], "name": {"mode": "keyword", "pattern": "us-la"},
		             "exclude": {"mode": "regex", "pattern": "0\\.1x|Mars"},
		             "nodes": [{"source": "b", "name": "Mars 1"}, {"source": "a", "name": "gone"}],
		             "others": ["auto", "region:US", "region:KR", "DIRECT"]},
		 "options": {"url": "http://127.0.0.1/t", "interval": 60, "tolerance": 30, "lazy": false}}]}`)
	group := groupConfig(t, result, "我的组")
	if group["filter"] != `^(?:🇯🇵\ 东京\ 02|香港\ 01\ ·\ 机场\ B|Mars\ 1)$` {
		t.Errorf("filter = %v", group["filter"])
	}
	if !slices.Equal(group["proxies"].([]string), []string{"自动选择", "美国", "DIRECT"}) {
		t.Errorf("proxies = %v", group["proxies"])
	}
	if group["type"] != "fallback" || group["url"] != "http://127.0.0.1/t" || group["interval"] != 60 ||
		group["lazy"] != false || group["tolerance"] != nil {
		t.Errorf("group = %v", group)
	}
	if got := reportGroup(result, "g"); got.NodeCount != 3 || got.Kind != controlpb.GroupKind_GROUP_KIND_CUSTOM {
		t.Errorf("report = %v", got)
	}
}

func TestPickedNodes(t *testing.T) {
	plan := `{"version": 1, "groups": [
		{"id": "picked", "kind": "custom", "name": "挑选", "type": "fallback",
		 "members": {"nodes": [{"source": "b", "name": "香港 01"}, {"source": "a", "name": "US-LA 0.1x"},
		                       {"source": "a", "name": "日本 09"}]}},
		{"id": "stale", "kind": "custom", "name": "失效", "type": "url-test",
		 "members": {"nodes": [{"source": "a", "name": "日本 09"}, {"source": "deleted", "name": "香港 01"},
		                       {"source": "a", "name": "剩余流量：10 GB"}]}}],
		"rules": [{"id": "r", "items": [{"type": "DOMAIN", "value": "a.example"}], "target": "stale"}],
		"fallback": "picked"}`
	updated := sources()
	updated[1].YAML = []byte(`
proxies:
  - {name: Mars 2, type: http, server: g.example, port: 8}
  - {name: Mars 1, type: http, server: f.example, port: 7}
  - {name: 香港 01, type: http, server: e2.example, port: 9}
`)
	for name, composition := range map[string]Composition{
		"before": {Sources: sources(), InfoFilter: testInfoFilter, Plan: []byte(plan)},
		"after":  {Sources: updated, InfoFilter: testInfoFilter, Plan: []byte(plan)},
	} {
		result, err := Compose(composition)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		picked := groupConfig(t, result, "挑选")
		if picked["filter"] != `^(?:US-LA\ 0\.1x|香港\ 01\ ·\ 机场\ B)$` ||
			!slices.Equal(picked["use"].([]any), []any{"pool:a", "pool:b"}) {
			t.Errorf("%s: 挑选 = %v", name, picked)
		}
		stale := groupConfig(t, result, "失效")
		if !slices.Equal(stale["proxies"].([]any), []any{"COMPATIBLE"}) || stale["use"] != nil {
			t.Errorf("%s: 失效 = %v", name, stale)
		}
		if want := []string{"DOMAIN,a.example,节点选择", "MATCH,挑选"}; !slices.Equal(result.Lines, want) {
			t.Errorf("%s: rules = %v, want %v", name, result.Lines, want)
		}
		if got := result.Report.Warnings; len(got) != 1 || got[0].EntryId != "r" || got[0].Reason != ReasonGroupEmpty {
			t.Errorf("%s: warnings = %v", name, got)
		}
	}
}

func TestRulesExpandInOrder(t *testing.T) {
	result := composeOK(t, `{"version": 1, "test_url": "http://127.0.0.1/204",
		"groups": [{"id": "empty", "kind": "custom", "name": "空组", "members": {"regions": ["KR"]}}],
		"rules": [
		{"id": "off", "kind": "domain", "enabled": false, "items": [{"type": "DOMAIN", "value": "x.example"}], "target": "REJECT"},
		{"id": "tg", "kind": "service", "items": [{"type": "geosite", "value": "telegram"},
		  {"type": "GEOIP", "value": "telegram", "no_resolve": true}], "target": "region:JP"},
		{"id": "kr", "items": [{"type": "DOMAIN-SUFFIX", "value": "kr.example"}], "target": "region:KR"},
		{"id": "e", "items": [{"type": "AND", "value": "((DOMAIN,a.example),(NETWORK,UDP))"}], "target": "empty"},
		{"id": "lan", "items": [{"type": "IP-CIDR", "value": "192.168.0.0/16", "no_resolve": true}], "target": "DIRECT"}],
		"fallback": "auto"}`)
	want := []string{
		"GEOSITE,telegram,日本",
		"GEOIP,telegram,日本,no-resolve",
		"DOMAIN-SUFFIX,kr.example,节点选择",
		"AND,((DOMAIN,a.example),(NETWORK,UDP)),节点选择",
		"IP-CIDR,192.168.0.0/16,DIRECT,no-resolve",
		"MATCH,自动选择",
	}
	rules := result.Config["rules"].([]any)
	if len(rules) != len(want) || !slices.Equal(result.Lines, want) {
		t.Fatalf("rules = %v, want %v", rules, want)
	}
	var entries []string
	for _, rule := range result.Report.Rules {
		entries = append(entries, rule.EntryId)
	}
	if !slices.Equal(entries, []string{"tg", "tg", "kr", "e", "lan", FallbackEntry}) {
		t.Fatalf("entries = %v", entries)
	}
	var warnings []string
	for _, warning := range result.Report.Warnings {
		warnings = append(warnings, warning.EntryId+" "+warning.Reason+" "+warning.Target)
	}
	if !slices.Equal(warnings, []string{"kr region_empty region:KR", "e group_empty empty"}) {
		t.Fatalf("warnings = %v", warnings)
	}
	if empty := groupConfig(t, result, "空组"); !slices.Equal(empty["proxies"].([]any), []any{"COMPATIBLE"}) ||
		empty["url"] != "http://127.0.0.1/204" {
		t.Fatalf("空组 = %v", empty)
	}
}

func TestEmptyPool(t *testing.T) {
	result, err := Compose(Composition{Plan: []byte(`{"version": 1, "rules": [
		{"id": "x", "items": [{"type": "DOMAIN", "value": "a.example"}], "target": "auto"}]}`)})
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Config["proxy-providers"].(map[string]any)) != 0 {
		t.Fatalf("providers = %v", result.Config["proxy-providers"])
	}
	auto := groupConfig(t, result, "自动选择")
	if !slices.Equal(auto["proxies"].([]any), []any{"COMPATIBLE"}) || auto["use"] != nil {
		t.Fatalf("自动选择 = %v", auto)
	}
	if len(result.Report.Warnings) != 1 || result.Report.Warnings[0].Reason != ReasonGroupEmpty {
		t.Fatalf("warnings = %v", result.Report.Warnings)
	}
}

func TestBaseSection(t *testing.T) {
	config := composeOK(t, `{"version": 1}`).Config
	dns := config["dns"].(map[string]any)
	if config["geodata-mode"] != true || config["geo-auto-update"] != false || dns["enhanced-mode"] != "fake-ip" ||
		dns["proxy-server-nameserver"] == nil || config["sniffer"].(map[string]any)["enable"] != true {
		t.Fatalf("base section = %v", config)
	}
	if _, ok := config["proxies"]; ok {
		t.Fatal("the nodes belong in the providers")
	}
	if port, _ := config["mixed-port"].(int); port != 9347 {
		t.Fatalf("mixed-port = %v, want 9347", config["mixed-port"])
	}
}

func TestSniffFor(t *testing.T) {
	overrides := func(config map[string]any) []any {
		sniff := config["sniffer"].(map[string]any)["sniff"].(map[string]any)
		var out []any
		for _, protocol := range []string{"HTTP", "TLS", "QUIC"} {
			out = append(out, sniff[protocol].(map[string]any)["override-destination"])
		}
		return out
	}
	config := composeOK(t, `{"version": 1}`).Config
	if got := overrides(config); !slices.Equal(got, []any{true, true, false}) {
		t.Fatalf("the base section's sniffing = %v", got)
	}
	names, addresses := []any{true, true, false}, []any{false, false, false}
	redirHost, fakeIP := `{"dns": {"enhanced-mode": "redir-host"}}`, `{"dns": {"enhanced-mode": "fake-ip"}}`
	for _, run := range []struct {
		name      string
		base      string
		tun       bool
		overrides []string
		want      []any
	}{
		{"without the TUN", "fake-ip", false, nil, names},
		{"under the TUN", "fake-ip", true, nil, addresses},
		{"under the TUN without fake-ip", "redir-host", true, nil, names},
		{"an override to redir-host", "fake-ip", true, []string{redirHost}, names},
		{"an override to fake-ip", "redir-host", true, []string{fakeIP}, addresses},
		{"an override to fake-ip without the TUN", "redir-host", false, []string{fakeIP}, names},
		{"the last override wins", "fake-ip", true, []string{redirHost, fakeIP}, addresses},
		{"an override of the servers only", "fake-ip", true, []string{`{"dns": {"nameserver": ["1.1.1.1"]}}`}, addresses},
		{"an override that turns DNS off", "fake-ip", true, []string{`{"dns": {"enable": false}}`}, addresses},
	} {
		config := composeOK(t, `{"version": 1}`).Config
		config["dns"].(map[string]any)["enhanced-mode"] = run.base
		var sources [][]byte
		for _, source := range run.overrides {
			sources = append(sources, []byte(source))
		}
		if err := SniffFor(config, sources, run.tun); err != nil {
			t.Fatalf("%s: %v", run.name, err)
		}
		if got := overrides(config); !slices.Equal(got, run.want) {
			t.Errorf("%s: override-destination = %v, want %v", run.name, got, run.want)
		}
		if mode := config["dns"].(map[string]any)["enhanced-mode"]; mode != run.base {
			t.Errorf("%s: the overrides were applied: enhanced-mode = %v", run.name, mode)
		}
	}
}

func TestPlanErrors(t *testing.T) {
	for plan, want := range map[string]string{
		``:                                   "empty",
		`{"version": 2}`:                     "version 2",
		`{"version": 1, "locale": "ru"}`:     "locale",
		`{"version": 1, "fallback": "nope"}`: "unknown target",
		`{"version": 1, "fallback": "region:XX"}`:                                                                                        `unknown region "XX"`,
		`{"version": 1, "groups": [{"id": "g", "kind": "custom"}]}`:                                                                      "needs a name",
		`{"version": 1, "groups": [{"id": "g", "kind": "custom", "name": "a,b"}]}`:                                                       "comma",
		`{"version": 1, "groups": [{"id": "g", "kind": "custom", "name": "DIRECT"}]}`:                                                    "mihomo's own",
		`{"version": 1, "groups": [{"id": "g", "kind": "custom", "name": "自动选择"}]}`:                                                      "taken",
		`{"version": 1, "groups": [{"id": "g", "kind": "custom", "name": "G", "type": "relay"}]}`:                                        "unknown type",
		`{"version": 1, "groups": [{"id": "g", "kind": "custom", "name": "G", "members": {"others": ["g"]}}]}`:                           "its own member",
		`{"version": 1, "groups": [{"id": "g", "kind": "custom", "name": "G", "members": {"name": {"mode": "regex", "pattern": "("}}}]}`: "name pattern",
		`{"version": 1, "groups": [{"id": "region:HK", "kind": "custom", "name": "G"}]}`:                                                 "an id of its own",
		`{"version": 1, "groups": [{"id": "x", "kind": "builtin"}]}`:                                                                     "built-in groups",
		`{"version": 1, "rules": [{"id": "r", "items": [], "target": "DIRECT"}]}`:                                                        "no items",
		`{"version": 1, "rules": [{"id": "fallback", "items": [{"type": "DOMAIN", "value": "a"}], "target": "DIRECT"}]}`:                 "an id other than",
		`{"version": 1, "rules": [{"id": "r", "items": [{"type": "MATCH", "value": "a"}], "target": "DIRECT"}]}`:                         "unknown rule type",
		`{"version": 1, "rules": [{"id": "r", "items": [{"type": "RULE-SET", "value": "a"}], "target": "DIRECT"}]}`:                      "unknown rule type",
		`{"version": 1, "rules": [{"id": "r", "items": [{"type": "DOMAIN", "value": "a,b"}], "target": "DIRECT"}]}`:                      "comma",
		`{"version": 1, "rules": [{"id": "r", "items": [{"type": "DOMAIN", "value": "a", "no_resolve": true}], "target": "DIRECT"}]}`:    "no_resolve",
		`{"version": 1, "rules": [{"id": "r", "items": [{"type": "DOMAIN", "value": "a"}], "target": "region:*"}]}`:                      "not a target",
		`{"version": 1, "rules": [{"id": "r", "items": [{"type": "DOMAIN", "value": "a"}], "target": "DIRECT"},
		  {"id": "r", "items": [{"type": "DOMAIN", "value": "b"}], "target": "DIRECT"}]}`: "twice",
	} {
		_, err := Compose(Composition{Plan: []byte(plan)})
		if err == nil || !strings.Contains(err.Error(), want) || !strings.HasPrefix(err.Error(), "plan: ") {
			t.Errorf("plan %s: error %v, want one about %q", plan, err, want)
		}
	}
}

func TestSourceErrors(t *testing.T) {
	plan := []byte(`{"version": 1}`)
	for name, composition := range map[string]Composition{
		"bad YAML":    {Sources: []Source{{ID: "a", Name: "A", YAML: []byte("proxies: [\n")}}, Plan: plan},
		"no nodes":    {Sources: []Source{{ID: "a", Name: "A", YAML: []byte("token expired\n")}}, Plan: plan},
		"no id":       {Sources: []Source{{Name: "A", YAML: []byte(subscriptionB)}}, Plan: plan},
		"same id":     {Sources: []Source{{ID: "a", Name: "A"}, {ID: "a", Name: "B"}}, Plan: plan},
		"info filter": {InfoFilter: "(", Plan: plan},
	} {
		if _, err := Compose(composition); err == nil {
			t.Errorf("%s: no error", name)
		}
	}
}

func TestInspect(t *testing.T) {
	inspection, err := Inspect([]byte(subscriptionA), testInfoFilter, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !inspection.HasRules || inspection.GroupCount != 1 || inspection.RuleCount != 1 || len(inspection.Nodes) != 5 ||
		len(inspection.Warnings) != 1 || inspection.Warnings[0].Code != "renamed" {
		t.Fatalf("inspection = %v", inspection)
	}
	if node := inspection.Nodes[2]; node.Name != "剩余流量：10 GB" || !node.Info || node.Type != "Shadowsocks" {
		t.Fatalf("info node = %v", node)
	}
	links := "trojan://secret@t.example:443#%F0%9F%87%B8%F0%9F%87%AC%20SG%2001\n" +
		"ss://YWVzLTEyOC1nY206eA@s.example:8388#Tokyo\n"
	inspection, err = Inspect([]byte(base64.StdEncoding.EncodeToString([]byte(links))), "", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, node := range inspection.Nodes {
		got = append(got, node.Name+" "+node.Type+" "+node.Region)
	}
	if inspection.HasRules || !slices.Equal(got, []string{"🇸🇬 SG 01 Trojan SG", "Tokyo Shadowsocks JP"}) {
		t.Fatalf("share links = %v (%v)", got, inspection)
	}
	if _, err := Inspect([]byte("   "), "", nil, nil); err == nil {
		t.Fatal("an empty subscription inspected fine")
	}
}

func TestPastedVLESSLinksKeepCredentialsAndTransport(t *testing.T) {
	const uuid = "12345678-1234-1234-1234-123456789abc"
	link := "vless://" + uuid + "@[2001:db8::1]:443?encryption=none&security=tls&sni=edge.example&type=ws&path=%2Fproxy#Tokyo"
	parsed, err := parseSubscription([]byte(link+"\n"), nil)
	if err != nil {
		t.Fatal(err)
	}
	proxies := parsed.Profile["proxies"].([]any)
	if len(proxies) != 1 {
		t.Fatalf("got %d nodes", len(proxies))
	}
	node := proxies[0].(map[string]any)
	if node["type"] != "vless" || node["uuid"] != uuid || node["server"] != "2001:db8::1" || node["servername"] != "edge.example" || node["tls"] != true || node["network"] != "ws" {
		t.Fatalf("node fields were not preserved: %v", node)
	}
	options, ok := node["ws-opts"].(map[string]any)
	if !ok || options["path"] != "/proxy" {
		t.Fatalf("websocket options = %v", node["ws-opts"])
	}
	inspection, err := Inspect([]byte(link+"\ntrojan://secret@other.example:443#Singapore\n"), "", nil, nil)
	if err != nil || len(inspection.GetNodes()) != 2 || inspection.GetHasRules() {
		t.Fatalf("node import = %v, %v", inspection, err)
	}
}

func TestTemplateProvider(t *testing.T) {
	result := composeOK(t, `{"version":1,"rule_providers":{"ads":{"type":"inline","behavior":"domain","payload":["ads.example"]}},"rules":[{"id":"ads","items":[{"type":"RULE-SET","value":"ads"}],"target":"REJECT"}],"fallback":"DIRECT"}`)
	if result.Config["rule-providers"] == nil || !slices.Equal(result.Lines, []string{"RULE-SET,ads,REJECT", "MATCH,DIRECT"}) {
		t.Fatalf("provider or rule missing: %v", result.Lines)
	}
}

func TestPatternTimeouts(t *testing.T) {
	data := []byte("proxies:\n  - {name: " + strings.Repeat("a", 512) + "b, type: http, server: example.org, port: 80}\n")
	const pattern = "(a+)+$"
	const budget = 2 * time.Second
	start := cputest.Now(t)
	result, err := Compose(Composition{Sources: []Source{{ID: "s", Name: "source", YAML: data}}, InfoFilter: pattern, Plan: []byte(`{"version":1,"groups":[{"id":"g","name":"custom","kind":"custom","type":"select","members":{"name":{"mode":"regex","pattern":"(a+)+$"}}}]}`)})
	if err != nil {
		t.Fatal(err)
	}
	if elapsed := cputest.Now(t) - start; elapsed > budget {
		t.Fatalf("pattern matching used %s of process CPU time, budget %s", elapsed, budget)
	}
	var warnings int
	for _, w := range result.Report.Warnings {
		if strings.Contains(w.Reason, "timed out") {
			warnings++
		}
	}
	if warnings != 2 {
		t.Fatalf("warnings: %v", result.Report.Warnings)
	}
	inspection, err := Inspect(data, pattern, nil, nil)
	if err != nil || len(inspection.Nodes) != 1 || inspection.Nodes[0].Info || len(inspection.Warnings) == 0 {
		t.Fatalf("inspection: %v, %v", inspection, err)
	}
}

func TestNodeRegions(t *testing.T) {
	sources := sources()
	sources[0].YAML = []byte(`proxies:
  - {name: Mars 1, type: http, server: "2001:db8::1", port: "443"}
  - {name: Mars 2, type: http, server: g.example, port: 8}
`)
	result, err := Compose(Composition{Sources: sources, Plan: []byte(`{"version":1,"node_regions":{"http://[2001:db8::1]:443":"IT","http://e.example:6":"JP","http://f.example:7":"QQ","http://g.example:8":"ZZ","socks5://e.example:6":"SG"}}`)})
	if err != nil {
		t.Fatal(err)
	}
	if group := reportGroup(result, "region:IT"); group.GetNodeCount() != 1 {
		t.Fatalf("Italy group = %v", group)
	}
	if len(result.Report.Nodes) != 4 {
		t.Fatalf("nodes = %v", result.Report.Nodes)
	}
	want := map[string]string{"2001:db8::1": "IT", "e.example": "JP", "f.example": OtherRegion, "g.example": OtherRegion}
	for _, n := range result.Report.Nodes {
		if n.Region != want[n.Server] || (n.Server == "2001:db8::1" && n.Port != 443) {
			t.Errorf("node = %v", n)
		}
	}
	inspected, err := Inspect(sources[0].YAML, "", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if n := inspected.Nodes[0]; n.Server != "2001:db8::1" || n.Port != 443 || n.Region != OtherRegion {
		t.Errorf("inspected = %v", n)
	}
}

func TestGlobalGroupIncludesPoolProviders(t *testing.T) {
	input := Composition{Sources: sources(), InfoFilter: testInfoFilter, Plan: []byte(`{"version": 1}`)}
	slices.Reverse(input.Sources)
	result, err := Compose(input)
	if err != nil {
		t.Fatal(err)
	}
	groups := result.Config["proxy-groups"].([]any)
	if len(groups) != len(result.Report.Groups)+1 {
		t.Fatalf("groups = %v, report = %v", groups, result.Report.Groups)
	}
	global := groups[len(groups)-1].(map[string]any)
	if global["name"] != "GLOBAL" || global["type"] != "select" || global["default-selected"] != "自动选择" {
		t.Fatalf("last group = %v", global)
	}
	want := []any{"DIRECT", "REJECT"}
	for _, raw := range groups[:len(groups)-1] {
		want = append(want, raw.(map[string]any)["name"])
	}
	if got := global["proxies"].([]any); !slices.Equal(got, want) {
		t.Errorf("GLOBAL proxies = %v, want %v", got, want)
	}
	if got := global["use"].([]any); !slices.Equal(got, []any{"pool:b", "pool:a"}) {
		t.Errorf("GLOBAL use = %v", got)
	}

	static, err := ComposeIOS(input)
	if err != nil {
		t.Fatal(err)
	}
	for _, raw := range static.Config["proxy-groups"].([]any) {
		if raw.(map[string]any)["name"] == "GLOBAL" {
			t.Fatal("static configuration contains GLOBAL")
		}
	}
}
