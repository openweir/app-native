package admission

import (
	"fmt"
	"net/netip"
	"reflect"
	"slices"
	"testing"

	"github.com/metacubex/mihomo/common/yaml"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/constant/features"
	LC "github.com/metacubex/mihomo/listener/config"

	"github.com/openweir/app-native/core/internal/compose"
)

var noTUN = Host{Tun: TunNone}

const minimal = "mixed-port: 7890\nproxies: []\nrules: ['MATCH,DIRECT']\n"

func TestOverridesExtendLists(t *testing.T) {
	read, err := decodeDocument([]byte(`proxies: [{name: a, type: direct}]
proxy-groups: [{name: G, type: select, proxies: [a]}]
rules: ['DOMAIN,a.example,G', 'MATCH,G']
`), nil)
	if err != nil {
		t.Fatal(err)
	}
	doc := read.Profile
	err = compose.ApplyOverrides(doc, [][]byte{
		[]byte(`prepend-rules: ['DOMAIN,first.example,DIRECT']
append-rules: ['MATCH,DIRECT']
prepend-proxies: [{name: p0, type: direct}]
append-proxies: [{name: p9, type: direct}]
prepend-proxy-groups: [{name: G0, type: select, proxies: [p0]}]
append-proxy-groups: [{name: G9, type: select, proxies: [p9]}]
`),
		[]byte("rules: ['MATCH,G']\nprepend-rules: ['DOMAIN,second.example,DIRECT']\n"),
	})
	if err != nil {
		t.Fatal(err)
	}
	names := func(key string) []string {
		var out []string
		for _, item := range doc[key].([]any) {
			out = append(out, item.(map[string]any)["name"].(string))
		}
		return out
	}
	if got := fmt.Sprint(names("proxies")); got != "[p0 a p9]" {
		t.Errorf("proxies = %s", got)
	}
	if got := fmt.Sprint(names("proxy-groups")); got != "[G0 G G9]" {
		t.Errorf("proxy-groups = %s", got)
	}
	if got := fmt.Sprint(doc["rules"]); got != "[DOMAIN,second.example,DIRECT MATCH,G]" {
		t.Errorf("rules = %s", got)
	}
	for _, key := range []string{"prepend-rules", "append-proxies"} {
		if _, ok := doc[key]; ok {
			t.Errorf("%s reached the configuration", key)
		}
	}
}

func TestPreparedIsWhatGoesToTheParser(t *testing.T) {
	profile := Profile{Config: []byte(minimal), Options: RunOptions{TUN: true, AllowLAN: true, MixedPort: 17890}}
	for mode, want := range map[TunMode]RunOptions{
		TunOwned: {TUN: true, AllowLAN: true, MixedPort: 17890},
		TunFD:    {TUN: true, AllowLAN: true, MixedPort: 17890},
	} {
		prepared, err := Prepare(profile, Host{Tun: mode})
		if err != nil {
			t.Fatalf("%v: %v", mode, err)
		}
		if !reflect.DeepEqual(prepared.Options, want) || prepared.Host.Tun != mode {
			t.Errorf("%v: options = %+v, host = %+v", mode, prepared.Options, prepared.Host)
		}
		var decoded map[string]any
		if err := yaml.Unmarshal(prepared.YAML, &decoded); err != nil {
			t.Fatal(err)
		}
		if fmt.Sprint(decoded) != fmt.Sprint(prepared.Document) {
			t.Errorf("%v: the YAML is not the document:\n%s", mode, prepared.YAML)
		}
		if prepared.Composed != nil || prepared.Networks != nil {
			t.Errorf("%v: composed %v, networks %v", mode, prepared.Composed, prepared.Networks)
		}
	}
	profile.Options.TUN = false
	prepared, err := Prepare(profile, Host{Tun: TunNone})
	if err != nil {
		t.Fatal(err)
	}
	if want := (RunOptions{MixedPort: 17890}); !reflect.DeepEqual(prepared.Options, want) {
		t.Errorf("no TUN: options = %+v, want %+v", prepared.Options, want)
	}
}

func TestFDModeWarnsWhenItReplacesTheStack(t *testing.T) {
	fallback := "mips"
	if features.WithGVisor {
		fallback = "gvisor"
	}
	var warnings []string
	warn := func(message string) { warnings = append(warnings, message) }
	profile := Profile{Config: []byte(minimal + "tun: {stack: system}\n")}
	prepared, err := Prepare(profile, Host{Tun: TunFD, IncludeAllNetworks: true, Warn: warn})
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"the system TUN stack does not work while the tunnel includes all networks; using " + fallback}
	if !slices.Equal(warnings, want) {
		t.Fatalf("warnings = %q, want %q", warnings, want)
	}
	if stack := prepared.Document["tun"].(map[string]any)["stack"]; stack != fallback {
		t.Fatalf("tun.stack = %v, want %s", stack, fallback)
	}
	mips := Profile{Config: []byte(minimal + "tun: {stack: mips}\n")}
	for name, run := range map[string]struct {
		profile Profile
		host    Host
	}{
		"without includeAllNetworks": {profile, Host{Tun: TunFD, Warn: warn}},
		"owned TUN":                  {profile, Host{Tun: TunOwned, IncludeAllNetworks: true, Warn: warn}},
		"mips":                       {mips, Host{Tun: TunFD, IncludeAllNetworks: true, Warn: warn}},
	} {
		warnings = nil
		if _, err := Prepare(run.profile, run.host); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if warnings != nil {
			t.Errorf("%s: warnings = %q", name, warnings)
		}
	}
}

func TestFDNetworkDNSIsTheHijackedAddress(t *testing.T) {
	if FDNetwork.Inet4.String() != "198.18.0.1/30" || FDNetwork.DNSServer().String() != "198.18.0.2" {
		t.Fatalf("network = %+v, dns = %s", FDNetwork, FDNetwork.DNSServer())
	}
	if err := verifyFDTun(LC.Tun{Inet4Address: []netip.Prefix{netip.MustParsePrefix("28.0.0.1/30")}, Inet6Address: []netip.Prefix{FDNetwork.Inet6}, MTU: FDNetwork.MTU}, false); err == nil {
		t.Fatal("a TUN off FDNetwork passed")
	}
}

func TestFDModeVerifiesTheStackForAllNetworks(t *testing.T) {
	tun := LC.Tun{Stack: C.TunMixed, Inet4Address: []netip.Prefix{FDNetwork.Inet4}, Inet6Address: []netip.Prefix{FDNetwork.Inet6}, MTU: FDNetwork.MTU}
	if err := verifyFDTun(tun, false); err != nil {
		t.Fatalf("mixed without includeAllNetworks: %v", err)
	}
	if err := verifyFDTun(tun, true); err == nil {
		t.Fatal("mixed passed while the tunnel includes all networks")
	}
}

func TestSniffingFollowsTheTUN(t *testing.T) {
	overrides := func(profile map[string]any) []any {
		sniff := profile["sniffer"].(map[string]any)["sniff"].(map[string]any)
		return []any{sniff["HTTP"].(map[string]any)["override-destination"],
			sniff["TLS"].(map[string]any)["override-destination"], sniff["QUIC"].(map[string]any)["override-destination"]}
	}
	composition := &compose.Composition{Plan: []byte(`{"version": 1}`)}
	links := []byte("trojan://secret@t.example:443#SG\n")
	own := []byte(minimal + "dns: {enable: true, enhanced-mode: fake-ip}\n" +
		"sniffer: {enable: true, sniff: {TLS: {ports: [443], override-destination: true}}}\n")
	for _, run := range []struct {
		name    string
		host    Host
		options RunOptions
		want    []any
	}{
		{"no TUN", Host{Tun: TunNone}, RunOptions{}, []any{true, true, false}},
		{"system proxy only", Host{Tun: TunOwned}, RunOptions{TUN: false}, []any{true, true, false}},
		{"owned TUN", Host{Tun: TunOwned}, RunOptions{TUN: true}, []any{false, false, false}},
		{"fd mode", Host{Tun: TunFD}, RunOptions{}, []any{false, false, false}},
	} {
		for _, profile := range []Profile{{Composition: composition}, {Config: links}} {
			profile.Options = run.options
			prepared, err := Prepare(profile, run.host)
			if err != nil {
				t.Fatalf("%s: %v", run.name, err)
			}
			if got := overrides(prepared.Document); !slices.Equal(got, run.want) {
				t.Errorf("%s, composed %v: override-destination = %v, want %v", run.name, profile.Composition != nil, got, run.want)
			}
		}
		prepared, err := Prepare(Profile{Config: own, Options: run.options}, run.host)
		if err != nil {
			t.Fatalf("%s: %v", run.name, err)
		}
		tls := prepared.Document["sniffer"].(map[string]any)["sniff"].(map[string]any)["TLS"].(map[string]any)
		if tls["override-destination"] != true {
			t.Errorf("%s: the subscription's own sniffing changed: %v", run.name, tls)
		}
	}
	override := Profile{Composition: composition, Options: RunOptions{TUN: true},
		Overrides: [][]byte{[]byte("sniffer: {sniff: {TLS: {ports: [443], override-destination: true}}}\n")}}
	prepared, err := Prepare(override, Host{Tun: TunOwned})
	if err != nil {
		t.Fatal(err)
	}
	if tls := prepared.Document["sniffer"].(map[string]any)["sniff"].(map[string]any)["TLS"].(map[string]any); tls["override-destination"] != true {
		t.Errorf("an override's sniffing changed: %v", tls)
	}
}

func TestSniffingFollowsTheModeTheOverridesLeave(t *testing.T) {
	const redirHost, fakeIP = `{"dns": {"enhanced-mode": "redir-host"}}`, `{"dns": {"enhanced-mode": "fake-ip"}}`
	for _, run := range []struct {
		name      string
		overrides []string
		http, tls bool
	}{
		{"redir-host", []string{redirHost}, true, true},
		{"redir-host, then fake-ip", []string{redirHost, fakeIP}, false, false},
		{"own sniffing with redir-host", []string{"sniffer: {sniff: {TLS: {override-destination: false}}}", redirHost}, true, false},
		{"own sniffing with fake-ip", []string{redirHost, "sniffer: {sniff: {TLS: {override-destination: true}}}", fakeIP}, false, true},
	} {
		for _, profile := range []Profile{
			{Composition: &compose.Composition{Plan: []byte(`{"version": 1}`)}},
			{Config: []byte("trojan://secret@t.example:443#SG\n")},
		} {
			for _, override := range run.overrides {
				profile.Overrides = append(profile.Overrides, []byte(override))
			}
			profile.Options.TUN = true
			for _, mode := range []TunMode{TunOwned, TunFD} {
				prepared, err := Prepare(profile, Host{Tun: mode})
				if err != nil {
					t.Fatalf("%s: %v", run.name, err)
				}
				sniff := prepared.Document["sniffer"].(map[string]any)["sniff"].(map[string]any)
				http, tls := sniff["HTTP"].(map[string]any)["override-destination"], sniff["TLS"].(map[string]any)["override-destination"]
				if http != run.http || tls != run.tls {
					t.Errorf("%s, %v, composed %v: override-destination = %v and %v, want %v and %v",
						run.name, mode, profile.Composition != nil, http, tls, run.http, run.tls)
				}
			}
		}
	}
}

func TestSettingsReplaceOnlyWhatTheyName(t *testing.T) {
	document := func(overrides ...string) map[string]any {
		t.Helper()
		profile := Profile{Composition: &compose.Composition{Plan: []byte(`{"version": 1}`)}}
		for _, override := range overrides {
			profile.Overrides = append(profile.Overrides, []byte(override))
		}
		prepared, err := Prepare(profile, noTUN)
		if err != nil {
			t.Fatal(err)
		}
		return prepared.Document
	}
	want := document()
	if got := document(`{}`); !reflect.DeepEqual(got, want) {
		t.Fatalf("settings nobody changed left %v, want %v", got, want)
	}
	got := document(`{
		"dns": {
			"enhanced-mode": "redir-host",
			"nameserver": ["https://1.1.1.1/dns-query"],
			"nameserver-policy": {"geosite:cn,private": ["223.6.6.6"]},
			"proxy-server-nameserver": ["223.6.6.6", "119.28.28.28"],
			"default-nameserver": ["223.6.6.6"],
			"fake-ip-filter": ["geosite:private", "+.corp.example"]
		},
		"authentication": ["user:password"],
		"skip-auth-prefixes": ["127.0.0.0/8", "::1/128"],
		"openweir-share-port": 7890
	}`)
	dns := want["dns"].(map[string]any)
	for key, value := range map[string]any{
		"enhanced-mode":           "redir-host",
		"nameserver":              []any{"https://1.1.1.1/dns-query"},
		"nameserver-policy":       map[string]any{"geosite:cn,private": []any{"223.6.6.6"}},
		"proxy-server-nameserver": []any{"223.6.6.6", "119.28.28.28"},
		"default-nameserver":      []any{"223.6.6.6"},
		"fake-ip-filter":          []any{"geosite:private", "+.corp.example"},
	} {
		if _, ok := dns[key]; !ok {
			t.Errorf("the base section has no dns.%s to replace", key)
		}
		dns[key] = value
	}
	want["authentication"] = []any{"user:password"}
	want["skip-auth-prefixes"] = []any{"127.0.0.0/8", "::1/128"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("document = %v, want %v", got, want)
	}
}

func TestSharePortOpensOneListener(t *testing.T) {
	const listeners = "listeners:\n  - {name: tun-in, type: tun}\n  - {name: socks-in, type: socks, port: 7896, listen: 0.0.0.0}\n"
	own := map[string]any{"name": "socks-in", "type": "socks", "port": 7896, "listen": "0.0.0.0"}
	share := map[string]any{"name": "openweir-share", "type": "mixed", "listen": "0.0.0.0", "port": 7899, "udp": true}
	for _, run := range []struct {
		name      string
		mode      TunMode
		options   RunOptions
		port      string
		shared    bool
		listeners []any
	}{
		{"fd mode", TunFD, RunOptions{AllowLAN: true}, "7899", true, []any{own, share}},
		{"owned TUN", TunOwned, RunOptions{TUN: true, AllowLAN: true}, "7899", true, []any{own, share}},
		{"system proxy only", TunOwned, RunOptions{AllowLAN: true}, "7899", true, []any{own, share}},
		{"moved mixed port", TunFD, RunOptions{AllowLAN: true, MixedPort: 17890}, "7899", true, []any{own, share}},
		{"the mixed port itself", TunFD, RunOptions{AllowLAN: true}, "7890", false, []any{own}},
		{"the moved mixed port itself", TunFD, RunOptions{AllowLAN: true, MixedPort: 7899}, "7899", false, []any{own}},
		{"no port", TunFD, RunOptions{AllowLAN: true}, "0", false, []any{own}},
		{"past the last port", TunFD, RunOptions{AllowLAN: true}, "65536", false, []any{own}},
		{"not a number", TunFD, RunOptions{AllowLAN: true}, `"7899"`, false, []any{own}},
	} {
		profile := Profile{Config: []byte(minimal + listeners), Options: run.options,
			Overrides: [][]byte{[]byte(`{"openweir-share-port": ` + run.port + `}`)}}
		prepared, err := Prepare(profile, Host{Tun: run.mode})
		if err != nil {
			t.Fatalf("%s: %v", run.name, err)
		}
		doc := prepared.Document
		if doc["allow-lan"] != true || (doc["bind-address"] == "127.0.0.1") != run.shared {
			t.Errorf("%s: allow-lan = %v, bind-address = %v", run.name, doc["allow-lan"], doc["bind-address"])
		}
		if !reflect.DeepEqual(doc["listeners"], run.listeners) {
			t.Errorf("%s: listeners = %v, want %v", run.name, doc["listeners"], run.listeners)
		}
		if _, ok := doc["openweir-share-port"]; ok {
			t.Errorf("%s: openweir-share-port reached the configuration", run.name)
		}
	}

	loopbackOnly := map[string]any{"name": "socks-in", "type": "socks", "port": 7896, "listen": "127.0.0.1"}
	for _, run := range []struct {
		name    string
		mode    TunMode
		options RunOptions
	}{
		{"fd mode", TunFD, RunOptions{}},
		{"owned TUN", TunOwned, RunOptions{TUN: true}},
		{"a host without a TUN", TunNone, RunOptions{AllowLAN: true}},
	} {
		profile := Profile{Config: []byte(minimal + listeners), Options: run.options,
			Overrides: [][]byte{[]byte(`{"openweir-share-port": 7899}`)}}
		prepared, err := Prepare(profile, Host{Tun: run.mode})
		if err != nil {
			t.Fatalf("%s: %v", run.name, err)
		}
		doc := prepared.Document
		if doc["allow-lan"] != false || doc["bind-address"] != "127.0.0.1" || !reflect.DeepEqual(doc["listeners"], []any{loopbackOnly}) {
			t.Errorf("%s without sharing: allow-lan = %v, bind-address = %v, listeners = %v",
				run.name, doc["allow-lan"], doc["bind-address"], doc["listeners"])
		}
	}

	source := Profile{Config: []byte(minimal + "openweir-share-port: 7899\n"), Options: RunOptions{AllowLAN: true}}
	prepared, err := Prepare(source, Host{Tun: TunFD})
	if err != nil {
		t.Fatal(err)
	}
	if doc := prepared.Document; doc["listeners"] != nil || doc["bind-address"] != nil || doc["openweir-share-port"] != nil {
		t.Errorf("a subscription opened a port: listeners = %v, bind-address = %v", doc["listeners"], doc["bind-address"])
	}
}

func TestIPVersionDefaults(t *testing.T) {
	for _, version := range []string{"ipv4", "ipv4-prefer", "ipv6-prefer"} {
		fallback := map[string]any{}
		explicit := map[string]any{"ip-version": "ipv6"}
		provider := map[string]any{}
		doc := map[string]any{"proxies": []any{fallback, explicit}, "proxy-providers": map[string]any{"remote": provider}}
		applyIPVersion(doc, version)
		if fallback["ip-version"] != version || provider["override"].(map[string]any)["ip-version"] != version {
			t.Fatalf("missing defaults: %v", doc)
		}
		want := "ipv6"
		if version == "ipv4" {
			want = version
		}
		if explicit["ip-version"] != want {
			t.Fatalf("explicit preference: %v", explicit)
		}
	}
}
