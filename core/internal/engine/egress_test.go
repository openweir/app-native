package engine

import (
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"slices"
	"testing"

	"github.com/metacubex/mihomo/component/profile/cachefile"
	C "github.com/metacubex/mihomo/constant"

	"github.com/openweir/app-native/core/internal/admission"
	"github.com/openweir/app-native/core/internal/compose"
	"github.com/openweir/app-native/core/internal/controlpb"
	"github.com/openweir/app-native/core/internal/porttest"
)

func warpDevice(t *testing.T, protocol controlpb.WarpProtocol) *controlpb.WarpAccount {
	t.Helper()
	account := &controlpb.WarpAccount{
		DeviceId:  "a1b2c3d4-0000-4000-8000-000000000001",
		Token:     "t0k3n",
		Protocol:  protocol,
		Endpoint:  "162.159.198.1:443",
		AddressV4: "172.16.0.2",
		AddressV6: "2606:4700:110:8a36::2",
		ClientId:  "U4An",
	}
	if protocol == controlpb.WarpProtocol_WARP_PROTOCOL_WIREGUARD {
		private, _ := ecdh.X25519().GenerateKey(rand.Reader)
		peer, _ := ecdh.X25519().GenerateKey(rand.Reader)
		account.PrivateKey = base64.StdEncoding.EncodeToString(private.Bytes())
		account.PeerPublicKey = base64.StdEncoding.EncodeToString(peer.PublicKey().Bytes())
		account.Endpoint = "162.159.192.7:2408"
		return account
	}
	private, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	peer, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	privateDER, err := x509.MarshalECPrivateKey(private)
	if err != nil {
		t.Fatal(err)
	}
	peerDER, err := x509.MarshalPKIXPublicKey(&peer.PublicKey)
	if err != nil {
		t.Fatal(err)
	}
	account.PrivateKey = base64.StdEncoding.EncodeToString(privateDER)
	account.PeerPublicKey = base64.StdEncoding.EncodeToString(peerDER)
	return account
}

func ruleTexts(admitted *admittedConfig) []string {
	var rules []string
	for _, rule := range admitted.cfg.Rules {
		rules = append(rules, ruleKeyword(rule.RuleType().String())+","+rule.Payload()+","+rule.Adapter())
	}
	return rules
}

const warpRulePlan = `{"version": 1, "rules": [
	{"id": "ai", "items": [{"type": "DOMAIN-SUFFIX", "value": "openai.com"}], "target": "egress:warp"}],
	"egress": {"warp": {"via": "region:HK"}}}`

func TestWarpExitIsAnOutboundMihomoBuilds(t *testing.T) {
	for protocol, want := range map[controlpb.WarpProtocol]C.AdapterType{
		controlpb.WarpProtocol_WARP_PROTOCOL_MASQUE_H2: C.Masque,
		controlpb.WarpProtocol_WARP_PROTOCOL_MASQUE_H3: C.Masque,
		controlpb.WarpProtocol_WARP_PROTOCOL_WIREGUARD: C.WireGuard,
	} {
		composed := composition(warpRulePlan)
		composed.Warp = warpDevice(t, protocol)
		admitted, err := admitProfile(admission.Profile{Composition: composed}, noTUN)
		if err != nil {
			t.Fatalf("%v: %v", protocol, err)
		}
		exit, ok := admitted.cfg.Proxies["WARP 出口"]
		if !ok || exit.Type() != want {
			t.Fatalf("%v: the exit is %v", protocol, exit)
		}
		if rules := ruleTexts(admitted); rules[0] != "DOMAIN-SUFFIX,openai.com,WARP 出口" {
			t.Fatalf("%v: rules = %v", protocol, rules)
		}
		if warnings := admitted.report.GetWarnings(); len(warnings) != 0 {
			t.Fatalf("%v: warnings = %v", protocol, warnings)
		}
	}

	admitted, err := admitProfile(admission.Profile{Composition: composition(warpRulePlan)}, noTUN)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := admitted.cfg.Proxies["WARP 出口"]; ok {
		t.Fatal("an exit without a device")
	}
	if rules := ruleTexts(admitted); !slices.Equal(rules, []string{"MATCH,,节点选择"}) {
		t.Fatalf("rules = %v", rules)
	}
	if warnings := admitted.report.GetWarnings(); len(warnings) != 1 || warnings[0].GetReason() != compose.ReasonEgressUnavailable {
		t.Fatalf("warnings = %v", warnings)
	}
}

const meshNodes = `
proxies:
  - {name: 香港 03, type: direct}
  - {name: 公司, type: zerotier, network: 8056c2e21c000001}
  - name: 实验室
    type: easytier
    network-name: lab
    network-secret: s
    peers: ['tcp://198.51.100.1:11010']
    enable-exit-node: true
    proxy-networks: [192.168.1.0/24]
`

func TestMeshOutboundsInAComposition(t *testing.T) {
	composed := composition(`{"version": 1, "rules": [
		{"id": "lab", "items": [{"type": "IP-CIDR", "value": "10.144.0.0/16", "no_resolve": true}], "target": "mesh:et"},
		{"id": "gone", "items": [{"type": "DOMAIN-SUFFIX", "value": "gone.internal"}], "target": "mesh:m/实验室"}]}`)
	composed.Mesh = []*controlpb.MeshNetwork{zeroTierNetwork("zt", "公司"), easyTierNetwork("et", "实验室", "s")}
	composed.Sources = append(composed.Sources, compose.Source{ID: "m", Name: "M", YAML: []byte(meshNodes)})
	admitted, err := admitProfile(admission.Profile{Composition: composed, Overrides: [][]byte{[]byte(`prepend-proxies:
  - {name: 机房, type: easytier, network-name: n, network-secret: s, peers: ['tcp://198.51.100.1:11010'],
     enable-exit-node: true, proxy-networks: [192.168.1.0/24]}
`)}}, noTUN)
	if err != nil {
		t.Fatal(err)
	}
	cfg := admitted.cfg
	for name, want := range map[string]C.AdapterType{"公司": C.ZeroTier, "实验室": C.EasyTier, "机房": C.EasyTier} {
		if proxy, ok := cfg.Proxies[name]; !ok || proxy.Type() != want {
			t.Errorf("%s is %v", name, proxy)
		}
	}
	for _, group := range []string{"自动选择", "香港"} {
		for _, member := range members(t, cfg, group) {
			if member == "公司" || member == "实验室" {
				t.Errorf("%s holds %s", group, member)
			}
		}
	}
	rules := ruleTexts(admitted)
	if rules[0] != "IP-CIDR,10.144.0.0/16,实验室" || rules[1] != "DOMAIN-SUFFIX,gone.internal,REJECT" {
		t.Fatalf("rules = %v", rules)
	}
	var got []string
	for _, w := range admitted.report.GetWarnings() {
		got = append(got, w.GetEntryId()+" "+w.GetReason()+" "+w.GetTarget())
	}
	want := []string{
		"gone mesh_missing mesh:m/实验室",
		"机房 mesh_restricted enable-exit-node",
		"机房 mesh_restricted proxy-networks",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("warnings = %v\nwant %v", got, want)
	}
	if mesh := admitted.report.GetMesh(); len(mesh) != 2 || mesh[1].GetId() != "mesh:et" || mesh[1].GetType() != "EasyTier" {
		t.Fatalf("mesh = %v", mesh)
	}
}

func TestAGroupNeverFallsOnToWarp(t *testing.T) {
	const plan = `{"version": 1, "groups": [{"id": "g-nodes", "kind": "custom", "name": "Nodes", "members": {"all": true}}]}`
	started := func(selections map[string]string) (*Engine, string) {
		composed := composition(plan)
		composed.Warp = warpDevice(t, controlpb.WarpProtocol_WARP_PROTOCOL_MASQUE_H2)
		engine := openEngine(t, admission.TunNone)
		profile := admission.Profile{Composition: composed, Options: admission.RunOptions{MixedPort: uint16(porttest.Free(t)), Selections: selections}}
		if _, err := engine.Start(profile); err != nil {
			t.Fatal(err)
		}
		return engine, mustQuery(engine.GetGroup("Nodes", 0)).GetNow()
	}
	engine, now := started(nil)
	first := "🇯🇵 东京 01"
	if now != first {
		t.Fatalf("Nodes starts on %q", now)
	}
	engine.Close()
	cachefile.Cache().SetSelected("Nodes", "已经下架的节点")
	engine, now = started(nil)
	if now != first {
		t.Fatalf("Nodes is on %q once its saved node is gone", now)
	}
	engine.Close()
	engine, now = started(map[string]string{"g-nodes": compose.EgressWarp})
	defer cachefile.Cache().SetSelected("Nodes", "")
	if now != "WARP 出口" {
		t.Fatalf("Nodes is on %q with WARP chosen", now)
	}
	engine.Close()
	if engine, now = started(nil); now != "WARP 出口" {
		t.Fatalf("Nodes is on %q, the saved WARP was lost", now)
	}
	engine.Close()
}

func TestGlobalGoesBackToAutoWithoutWarp(t *testing.T) {
	engine := openEngine(t, admission.TunNone)
	defer engine.Close()
	defer cachefile.Cache().SetSelected("GLOBAL", "")
	profile := func(warp *controlpb.WarpAccount) admission.Profile {
		composed := composition(`{"version": 1}`)
		composed.Warp = warp
		return admission.Profile{Composition: composed, Options: admission.RunOptions{MixedPort: uint16(porttest.Free(t)), Mode: "global",
			Selections: map[string]string{"GLOBAL": compose.EgressWarp}}}
	}
	device := warpDevice(t, controlpb.WarpProtocol_WARP_PROTOCOL_MASQUE_H2)
	if _, err := engine.Start(profile(device)); err != nil {
		t.Fatal(err)
	}
	for _, step := range []struct {
		warp *controlpb.WarpAccount
		now  string
	}{{device, "WARP 出口"}, {nil, "自动选择"}, {device, "WARP 出口"}} {
		if _, err := engine.Reload(profile(step.warp)); err != nil {
			t.Fatal(err)
		}
		if now := mustQuery(engine.GetGroup("GLOBAL", 0)).GetNow(); now != step.now {
			t.Fatalf("GLOBAL is on %q, not %q", now, step.now)
		}
	}
}

func TestOverridesThatReplaceListsKeepWarpWhole(t *testing.T) {
	for name, test := range map[string]struct {
		override string
		offered  bool
	}{
		"proxies":      {"proxies: [{name: Home, type: direct}]\n", true},
		"proxy-groups": {"proxy-groups: [{name: Mine, type: select, proxies: [DIRECT]}]\nrules: ['MATCH,Mine']\n", false},
	} {
		composed := composition(`{"version": 1}`)
		composed.Warp = warpDevice(t, controlpb.WarpProtocol_WARP_PROTOCOL_MASQUE_H2)
		engine := openEngine(t, admission.TunNone)
		report, err := engine.Validate(admission.Profile{Composition: composed, Overrides: [][]byte{[]byte(test.override)}})
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if offered := report.GetWarp() != ""; offered != test.offered {
			t.Errorf("%s: WARP offered = %v", name, offered)
		}
		engine.Close()
	}
}
