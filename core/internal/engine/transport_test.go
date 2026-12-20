package engine

import (
	"net/netip"
	"slices"
	"testing"

	C "github.com/metacubex/mihomo/constant"

	"github.com/openweir/app-native/core/internal/admission"
	"github.com/openweir/app-native/core/internal/controlpb"
)

func TestTransportRulesInAllModes(t *testing.T) {
	profile := profileOf(minimal)
	profile.Overrides = [][]byte{
		[]byte("prepend-rules: ['MATCH,REJECT-DROP']"),
		[]byte(`openweir-ip-version: ipv4
openweir-udp-rules: 4
prepend-rules:
  - IP-CIDR6,::/0,REJECT,no-resolve
  - AND,((NETWORK,UDP),(DST-PORT,443)),REJECT
  - AND,((NETWORK,UDP),(DST-PORT,3478/5349/19302-19309)),REJECT
  - AND,((NETWORK,UDP),(NOT,((DST-PORT,53/443/1000-2000))),(NOT,((DST-PORT,3478/5349/19302-19309)))),REJECT
  - NETWORK,UDP,DIRECT`),
	}
	cfg := admitted(t, admission.TunNone, profile)
	for port, want := range map[uint16]string{
		53: "DIRECT", 443: "REJECT", 999: "REJECT", 1000: "DIRECT", 2000: "DIRECT",
		2001: "REJECT", 3478: "REJECT", 5349: "REJECT", 19302: "REJECT", 19309: "REJECT",
	} {
		m := &C.Metadata{NetWork: C.UDP, DstPort: port, DstIP: netip.MustParseAddr("192.0.2.1")}
		_, rule := matchRules(cfg.Rules, cfg.Proxies, m, &controlpb.MatchRuleResponse{})
		if rule == nil || rule.Adapter() != want {
			t.Fatalf("UDP/%d matched %v, want %s", port, rule, want)
		}
		for _, name := range []string{"DIRECT", "GLOBAL"} {
			if got := cfg.Proxies[name].(*guardedProxy).target(m).Name(); got != want {
				t.Fatalf("%s UDP/%d routed to %s, want %s", name, port, got, want)
			}
		}
		m.NetWork = C.TCP
		if i, rule := matchRules(cfg.Rules, cfg.Proxies, m, &controlpb.MatchRuleResponse{}); i != 5 || rule.Adapter() != "REJECT-DROP" {
			t.Fatalf("TCP/%d did not reach the user's first rule", port)
		}
	}
	v6 := &C.Metadata{NetWork: C.UDP, DstPort: 53, DstIP: netip.MustParseAddr("2001:db8::1")}
	if i, rule := matchRules(cfg.Rules, cfg.Proxies, v6, &controlpb.MatchRuleResponse{}); i != 0 || rule == nil || rule.Adapter() != "REJECT" {
		t.Fatal("UDP bypassed IPv4-only mode")
	}
}

func TestRejectOnlyUnsupportedUDP(t *testing.T) {
	profile := profileOf(minimal)
	selection := []byte(`proxies:
  - {name: web, type: http, server: 127.0.0.1, port: 8080}
proxy-groups: [{name: pick, type: select, proxies: [web, DIRECT]}]
rules: ['DST-PORT,53,DIRECT', 'DST-PORT,80,pick', 'MATCH,DIRECT']
`)
	for _, reject := range []bool{false, true} {
		profile.Overrides = [][]byte{selection, []byte("openweir-ip-version: ipv4-prefer")}
		want := "DIRECT"
		if reject {
			profile.Overrides = append(profile.Overrides, []byte("openweir-reject-unsupported-udp: true"))
			want = "REJECT"
		}
		cfg := admitted(t, admission.TunNone, profile)
		for _, tc := range []struct {
			network C.NetWork
			port    uint16
			want    string
		}{{C.UDP, 53, "DIRECT"}, {C.TCP, 80, "pick"}, {C.UDP, 80, want}} {
			m := &C.Metadata{NetWork: tc.network, DstPort: tc.port, Host: "node.example"}
			_, rule := matchRules(cfg.Rules, cfg.Proxies, m, &controlpb.MatchRuleResponse{})
			if rule == nil || rule.Adapter() != tc.want {
				t.Fatalf("reject=%v, %v matched %v, want %s", reject, m, rule, tc.want)
			}
		}
	}
}

func TestTransportPreferencesAfterOverrides(t *testing.T) {
	profile := profileOf(minimal)
	profile.Overrides = [][]byte{[]byte(`dns: {enable: true, enhanced-mode: fake-ip}
proxies:
  - {name: node, type: trojan, server: node.example, port: 443, password: example, tfo: true}
  - {name: chained, type: trojan, server: next.example, port: 443, password: example, dialer-proxy: node, client-fingerprint: safari16}
proxy-providers:
  extra:
    type: inline
    payload: [{name: other, type: socks5, server: other.example, port: 1080, tfo: true}]
rules: ['MATCH,node']
`), []byte(`openweir-ip-version: ipv4-prefer
openweir-custom-fake-ip: true
dns: {fake-ip-range: 28.0.0.1/8}
tun: {udp-timeout: 45}
keep-alive-idle: 60
keep-alive-interval: 60
disable-keep-alive: false
openweir-tfo: false
openweir-client-fingerprint: chrome120
openweir-front-proxy: OpenWeir Front
append-proxies: [{name: OpenWeir Front, type: socks5, server: front.example, port: 1080, udp: true}]
`)}
	result, err := admitProfile(profile, admission.Host{Tun: admission.TunFD})
	if err != nil {
		t.Fatal(err)
	}
	cfg := result.cfg
	g := cfg.General
	if g.Tun.UDPTimeout != 45 || g.KeepAliveIdle != 60 || g.KeepAliveInterval != 60 || g.DisableKeepAlive {
		t.Fatal("transport timeouts did not reach Mihomo")
	}
	if cfg.DNS.FakeIPRange.String() != "28.0.0.1/8" || !slices.Equal(g.Tun.Inet4Address, []netip.Prefix{admission.FDNetwork.Inet4}) {
		t.Fatal("custom DNS pool must keep the host's tunnel address")
	}
	nodes := result.doc["proxies"].([]any)
	if nodes[0].(map[string]any)["client-fingerprint"] != "chrome120" ||
		nodes[1].(map[string]any)["client-fingerprint"] != "safari16" {
		t.Fatal("the default fingerprint should only fill missing node fingerprints")
	}
	for _, proxy := range []C.Proxy{cfg.Proxies["node"], cfg.Providers["extra"].Proxies()[0]} {
		if info := proxy.ProxyInfo(); info.TFO || info.DialerProxy != "OpenWeir Front" {
			t.Fatalf("wrong transport options for %s: %+v", proxy.Name(), info)
		}
	}
	if cfg.Proxies["chained"].ProxyInfo().DialerProxy != "node" || cfg.Proxies["OpenWeir Front"].ProxyInfo().DialerProxy != "" {
		t.Fatal("front proxy changed an existing chain or dialed itself")
	}
}
