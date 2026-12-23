package engine

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	geo "github.com/metacubex/mihomo/component/geodata"
	"github.com/metacubex/mihomo/component/resolver"
	"github.com/metacubex/mihomo/config"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/dns"
	"github.com/metacubex/mihomo/tunnel"
	mdns "github.com/miekg/dns"

	"github.com/openweir/app-native/core/internal/admission"
	"github.com/openweir/app-native/core/internal/controlpb"
	"github.com/openweir/app-native/core/internal/geodata/geodatatest"
	"github.com/openweir/app-native/core/internal/porttest"
)

func geoFixture(t *testing.T, path string, stale bool) []byte {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Error(err)
		}
		geo.ClearGeoSiteCache()
		geo.ClearGeoIPCache()
	})
	if stale {
		past := time.Now().Add(-25 * time.Hour)
		err = os.Chtimes(path, past, past)
	} else {
		err = os.Remove(path)
	}
	if err != nil {
		t.Fatal(err)
	}
	geo.ClearGeoSiteCache()
	geo.ClearGeoIPCache()
	return data
}

func fileStatus(t *testing.T, engine *Engine, name string) geoStatus {
	t.Helper()
	diagnostic := engine.Status().GetLastError()
	var files map[string]geoStatus
	if diagnostic.GetCode() != "geo_status" || json.Unmarshal([]byte(diagnostic.GetMessage()), &files) != nil {
		t.Fatalf("status: %v", diagnostic)
	}
	return files[name]
}

func TestGeoActivation(t *testing.T) {
	t.Run("bundled policy", func(t *testing.T) { testGeoActivation(t, false) })
	t.Run("mixed policies", func(t *testing.T) { testGeoActivation(t, true) })
}

func testGeoActivation(t *testing.T, mixed bool) {
	site := geoFixture(t, C.Path.GeoSite(), false)
	ip := geoFixture(t, C.Path.GeoIP(), false)
	releaseSite, releaseIP := make(chan struct{}), make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		file, sum := strings.CutSuffix(filepath.Base(request.URL.Path), ".sha256sum")
		gate, data := releaseSite, site
		if file == "geoip.dat" {
			gate, data = releaseIP, ip
		}
		if sum {
			io.WriteString(writer, geodatatest.Checksum(file, data))
			return
		}
		select {
		case <-gate:
			writer.Write(data)
		case <-request.Context().Done():
		}
	}))
	t.Cleanup(server.Close)
	engine := openEngine(t, admission.TunNone)
	engine.geoClient = geodatatest.Client(server)
	profile := admission.Profile{Config: []byte(`geodata-mode: true
dns:
  enable: true
  enhanced-mode: fake-ip
  fake-ip-filter: ['geosite:private']
  nameserver: [1.1.1.1]
  nameserver-policy: {'geosite:cn': [1.1.1.1]}
rules:
  - GEOSITE,cn,REJECT
  - GEOIP,cn,REJECT,no-resolve
  - DOMAIN,other.test,DIRECT
  - MATCH,REJECT
`)}
	var port int
	if mixed {
		port = porttest.Free(t)
		profile.Config = []byte(fmt.Sprintf("mixed-port: %d\n", port) + strings.Replace(string(profile.Config), "MATCH,REJECT", "MATCH,DIRECT", 1))
		profile.Config = []byte(strings.Replace(string(profile.Config), "'geosite:cn':", "'example.org': [9.9.9.9], 'geosite:cn':", 1))
	}
	if _, err := engine.Start(profile); err != nil {
		t.Fatal(err)
	}
	started := engine.Status().StartedAtUnixMs
	direct := tunnel.Proxies()["DIRECT"]
	running := resolver.DefaultResolver.Load()
	if rules := mustQuery(engine.ListRules()); len(rules) != 2 || rules[0].Payload != "other.test" {
		t.Fatalf("initial: %v", rules)
	}
	if fileStatus(t, engine, "GeoIP.dat").State != "pending" || fileStatus(t, engine, "GeoSite.dat").State != "pending" {
		t.Fatal("expected pending")
	}
	close(releaseSite)
	if !eventually(func() bool { rules, err := engine.ListRules(); return err == nil && len(rules) == 3 }) {
		t.Fatal(engine.Status())
	}
	if resolver.DefaultResolver.Load() != running || tunnel.Proxies()["DIRECT"] != direct {
		t.Fatal("GeoSite activation replaced the resolver or proxy")
	}
	var conn net.Conn
	var reader *bufio.Reader
	if mixed {
		host := strings.TrimPrefix(target(t).URL, "http://")
		var err error
		conn, err = net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), time.Second)
		if err != nil {
			t.Fatal(err)
		}
		defer conn.Close()
		conn.SetDeadline(time.Now().Add(10 * time.Second))
		fmt.Fprintf(conn, "CONNECT %s HTTP/1.1\r\nHost: %s\r\n\r\n", host, host)
		reader = bufio.NewReader(conn)
		close(releaseIP)
		response, err := http.ReadResponse(reader, &http.Request{Method: http.MethodConnect})
		if err != nil || response.StatusCode != http.StatusOK {
			t.Fatalf("CONNECT: %v %v", response, err)
		}
	} else {
		close(releaseIP)
	}
	if !eventually(func() bool { rules, err := engine.ListRules(); return err == nil && len(rules) == 4 }) {
		t.Fatal(engine.Status())
	}
	if mixed {
		io.WriteString(conn, "GET /generate_204 HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
		response, err := http.ReadResponse(reader, nil)
		if err != nil || response.StatusCode != http.StatusNoContent {
			t.Fatalf("GET after activation: %v %v", response, err)
		}
		response.Body.Close()
	}
	for _, name := range []string{"GeoSite.dat", "GeoIP.dat"} {
		if status := fileStatus(t, engine, name); status.State != "ready" || status.Age == nil {
			t.Fatal(status)
		}
	}
	if tunnel.Proxies()["DIRECT"] != direct || resolver.DefaultResolver.Load() != running {
		t.Fatal("GEO activation replaced a running proxy or resolver")
	}
	if engine.Status().StartedAtUnixMs != started {
		t.Fatal("restarted")
	}
	for index, metadata := range []*C.Metadata{{Host: "baidu.com"}, {DstIP: netip.MustParseAddr("1.0.1.1")}, {Host: "other.test"}} {
		if matched, _ := tunnel.Rules()[index].Match(metadata, C.RuleMatchHelper{}); !matched {
			t.Fatalf("rule %d did not match", index)
		}
	}
}

func TestGeoMaintenance(t *testing.T) {
	for _, test := range []struct {
		name  string
		stale bool
		state string
	}{
		{"missing", false, "failed"}, {"invalid", true, "failed"}, {"refresh", true, "ready"}, {"corrupt", true, "ready"}, {"stop", false, "pending"},
	} {
		t.Run(test.name, func(t *testing.T) {
			path := C.Path.GeoSite()
			data := geoFixture(t, path, test.stale)
			if test.name == "corrupt" {
				if err := os.WriteFile(path, []byte("corrupt"), 0600); err != nil {
					t.Fatal(err)
				}
			}
			began, stopped := make(chan struct{}), make(chan struct{})
			server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
				served := data
				if test.name == "invalid" {
					served = []byte("corrupt")
				}
				if file, sum := strings.CutSuffix(filepath.Base(request.URL.Path), ".sha256sum"); sum {
					io.WriteString(writer, geodatatest.Checksum(file, served))
					return
				}
				switch test.name {
				case "stop":
					close(began)
					<-request.Context().Done()
					close(stopped)
				case "refresh", "corrupt", "invalid":
					writer.Write(served)
				default:
					writer.WriteHeader(404)
				}
			}))
			t.Cleanup(server.Close)
			engine := openEngine(t, admission.TunNone)
			engine.geoClient = geodatatest.Client(server)
			if _, err := engine.Start(admission.Profile{Config: []byte("rules: [ 'GEOSITE,cn,DIRECT', 'MATCH,REJECT' ]")}); err != nil {
				t.Fatal(err)
			}
			if test.name == "stop" {
				select {
				case <-began:
				case <-time.After(3 * time.Second):
					t.Fatal("no request")
				}
				if err := engine.Stop(); err != nil {
					t.Fatal(err)
				}
				select {
				case <-stopped:
				case <-time.After(3 * time.Second):
					t.Fatal("not canceled")
				}
				if engine.Status().LastError != nil {
					t.Fatal("stale status")
				}
				return
			}
			var listed []*controlpb.Rule
			if !eventually(func() bool {
				status := fileStatus(t, engine, "GeoSite.dat")
				var err error
				listed, err = engine.ListRules()
				return err == nil && status.State == test.state && (status.State != "ready" || status.Age != nil && *status.Age < 60)
			}) {
				t.Fatal(engine.Status())
			}
			status := fileStatus(t, engine, "GeoSite.dat")
			if test.state == "failed" && status.Reason == "" {
				t.Fatal(status)
			}
			if test.stale {
				if got, err := os.ReadFile(path); err != nil || string(got) != string(data) || len(listed) != 2 {
					t.Fatal("lost database or rules", err)
				}
				if test.state == "failed" && (status.Age == nil || *status.Age < 86400) {
					t.Fatal(status)
				}
			} else if _, err := os.Stat(path); !os.IsNotExist(err) || len(listed) != 1 {
				t.Fatal("failed open incorrectly", err)
			}
		})
	}
}

func TestGeoSelection(t *testing.T) {
	for _, test := range []struct{ rule, remote string }{
		{"GEOIP,lan,DIRECT", ""},
		{"SRC-GEOIP,cn,DIRECT", "geoip.metadb"},
		{"NOT,((IP-ASN,42)),DIRECT", "GeoLite2-ASN.mmdb"},
		{"DOMAIN,example.org,DIRECT", ""},
		{"DOMAIN-REGEX,(GEOIP,cn),DIRECT", ""},
	} {
		t.Run(test.rule, func(t *testing.T) {
			raw, err := config.UnmarshalRawConfig([]byte("geo-auto-update: true\ngeodata-mode: false\nrules: ['" + test.rule + "']"))
			if err != nil {
				t.Fatal(err)
			}
			files := make(geoFiles)
			files.deferGeo(raw)
			if raw.GeoAutoUpdate || len(files) > 1 || (len(files) == 0) != (test.remote == "") {
				t.Fatal(files)
			}
			for _, file := range files {
				if file.remote != test.remote || !strings.HasPrefix(file.path, testHome) {
					t.Fatal(file)
				}
			}
		})
	}
}

func TestGeoDNSBecomesActiveWithoutReplacingTheResolver(t *testing.T) {
	path := C.Path.GeoSite()
	data := geoFixture(t, path, false)
	profile := admission.Profile{Config: []byte(`dns:
  enable: true
  enhanced-mode: fake-ip
  fake-ip-filter: ['geosite:private', '+.lan']
  nameserver: [1.1.1.1]
  nameserver-policy: {'geosite:cn,private': [223.5.5.5]}
rules: ['MATCH,DIRECT']
`)}
	initial, err := admitProfile(profile, noTUN)
	if err != nil {
		t.Fatal(err)
	}
	dns := initial.cfg.DNS
	matches := dns.NameServerPolicy[0].Matcher
	private := dns.NameServerPolicy[1].Matcher
	skip := dns.FakeIPSkipper.ShouldSkipped
	whitelist := *dns.FakeIPSkipper
	whitelist.Mode = C.FilterWhiteList
	if !whitelist.ShouldSkipped("localhost.localdomain") || whitelist.ShouldSkipped("router.lan") {
		t.Fatal("pending whitelist changed")
	}
	if matches == nil || matches.MatchDomain("baidu.com") || skip("localhost.localdomain") || !skip("router.lan") {
		t.Fatal("DNS did not keep just the available filters while GEO was pending")
	}
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	ready, err := parsePrepared(initial.prepared)
	if err != nil {
		t.Fatal(err)
	}
	initial.activation.publish(ready.cfg.DNS)
	if whitelist.ShouldSkipped("localhost.localdomain") || !whitelist.ShouldSkipped("baidu.com") {
		t.Fatal("whitelist did not activate")
	}
	if !matches.MatchDomain("baidu.com") || !private.MatchDomain("localhost.localdomain") || matches.MatchDomain("elsewhere.test") || !skip("localhost.localdomain") || !skip("router.lan") || skip("baidu.com") {
		t.Fatal("DNS policy or fake-IP filter did not pick up the installed categories")
	}
}

func TestUnknownFakeIPFilterCategoryIsLeftOut(t *testing.T) {
	engine := openEngine(t, admission.TunNone)
	var mu sync.Mutex
	var warnings []string
	stop := engine.WatchLogs(func(entry *controlpb.LogEntry) {
		if entry.GetLevel() == controlpb.LogLevel_LOG_LEVEL_WARNING {
			mu.Lock()
			warnings = append(warnings, entry.GetMessage())
			mu.Unlock()
		}
	})
	defer stop()
	filtered := func(settings string) admission.Profile {
		return profileOf("dns: {enable: true, enhanced-mode: fake-ip, nameserver: [1.1.1.1], " + settings + "}\nrules: ['MATCH,DIRECT']\n")
	}
	for _, mode := range []string{"blacklist", "whitelist"} {
		dns := admitted(t, admission.TunNone, filtered("fake-ip-filter-mode: "+mode+
			", fake-ip-filter: ['geosite:nowhere', 'GeoSite:private,absent', '+.lan']")).DNS
		for host, listed := range map[string]bool{"localhost.localdomain": true, "router.lan": true, "elsewhere.test": false} {
			if skipped := dns.FakeIPSkipper.ShouldSkipped(host); skipped != (listed == (mode == "blacklist")) {
				t.Errorf("%s: %s gets a real address: %v", mode, host, skipped)
			}
		}
	}
	for _, category := range []string{"nowhere", "absent"} {
		want := fmt.Sprintf("[engine] GeoSite.dat has no category %q; leaving it out of fake-ip-filter", category)
		if !eventually(func() bool { mu.Lock(); defer mu.Unlock(); return slices.Contains(warnings, want) }) {
			t.Errorf("no warning about %s", category)
		}
	}
	for name, profile := range map[string]admission.Profile{
		"a filter rule":     filtered("fake-ip-filter-mode: rule, fake-ip-filter: ['GEOSITE,nowhere,real-ip', 'MATCH,fake-ip']"),
		"a server's policy": filtered("nameserver-policy: {'geosite:nowhere': [1.1.1.1]}"),
		"a rule":            profileOf("rules: ['GEOSITE,nowhere,DIRECT', 'MATCH,DIRECT']\n"),
	} {
		if _, err := admit(profile, admission.TunNone); !errors.Is(err, ErrInvalidConfig) {
			t.Errorf("%s of an unknown category = %v, want ErrInvalidConfig", name, err)
		}
	}

	path := C.Path.GeoSite()
	geoFixture(t, path, true)
	if err := os.WriteFile(path, []byte("corrupt"), 0600); err != nil {
		t.Fatal(err)
	}
	pending, err := admitProfile(filtered("fake-ip-filter: ['geosite:private']"), noTUN)
	if err != nil {
		t.Fatal(err)
	}
	if !pending.files["GEOSITE"].modified.IsZero() || pending.activation.filter == nil {
		t.Error("a broken GeoSite.dat was taken for one without the category")
	}
}

func TestGeoActivationWithAnUnknownFakeIPFilterCategory(t *testing.T) {
	site := geoFixture(t, C.Path.GeoSite(), false)
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if file, sum := strings.CutSuffix(filepath.Base(request.URL.Path), ".sha256sum"); sum {
			io.WriteString(writer, geodatatest.Checksum(file, site))
			return
		}
		select {
		case <-release:
			writer.Write(site)
		case <-request.Context().Done():
		}
	}))
	t.Cleanup(server.Close)
	engine := openEngine(t, admission.TunNone)
	engine.geoClient = geodatatest.Client(server)
	profile := profileOf(`dns:
  enable: true
  enhanced-mode: fake-ip
  fake-ip-filter: ['geosite:nowhere', 'geosite:private', '+.lan']
  nameserver: ['rcode://success']
rules: ['GEOSITE,cn,REJECT', 'MATCH,DIRECT']
`)
	if _, err := engine.Start(profile); err != nil {
		t.Fatal(err)
	}
	fake := func(host string) bool {
		t.Helper()
		request := new(mdns.Msg)
		request.SetQuestion(host+".", mdns.TypeA)
		answer, err := resolver.DefaultService.Load().ServeMsg(t.Context(), request)
		if err != nil {
			t.Fatal(err)
		}
		return len(answer.Answer) != 0
	}
	if !fake("localhost.localdomain") || !fake("elsewhere.test") || fake("router.lan") {
		t.Fatal("the filter without its categories")
	}
	close(release)
	if !eventually(func() bool { return fileStatus(t, engine, "GeoSite.dat").State != "pending" }) {
		t.Fatal(engine.Status())
	}
	if status := fileStatus(t, engine, "GeoSite.dat"); status.State != "ready" {
		t.Fatalf("activation: %+v", status)
	}
	if !eventually(func() bool { rules, err := engine.ListRules(); return err == nil && len(rules) == 2 }) {
		t.Fatal("the rule on the installed file is not in force")
	}
	if fake("localhost.localdomain") || !fake("elsewhere.test") || fake("router.lan") {
		t.Fatal("the filter did not pick up the category that exists")
	}
}

func TestGeoRuntimeFilters(t *testing.T) {
	site := geoFixture(t, C.Path.GeoSite(), false)
	ip := geoFixture(t, C.Path.GeoIP(), false)
	profile := admission.Profile{Config: []byte(`geodata-mode: true
dns:
  enable: true
  enhanced-mode: fake-ip
  fake-ip-filter-mode: rule
  fake-ip-filter: ['DOMAIN,router.lan,real-ip', 'GEOSITE,cn,real-ip', 'MATCH,fake-ip']
  nameserver: [1.1.1.1]
  nameserver-policy:
    'a.test,b.test': [1.1.1.1]
    'geosite:cn,private': [2.2.2.2]
    'last.test': [3.3.3.3]
    'geosite:private': [4.4.4.4]
  proxy-server-nameserver: [5.5.5.5]
  proxy-server-nameserver-policy:
    'geosite:private,cn': [6.6.6.6]
    'proxy.test': [7.7.7.7]
  fallback: [8.8.8.8]
  fallback-filter:
    geoip: true
    geoip-code: cn
    geosite: [cn, private]
    domain: ['+.lan']
    ipcidr: [192.0.2.0/24]
sniffer:
  enable: true
  sniff: {HTTP: {ports: [80]}}
  force-domain: ['geosite:cn']
  skip-domain: ['geosite:private']
  skip-src-address: ['geoip:cn']
  skip-dst-address: ['geoip:cn']
rules: ['MATCH,DIRECT']
`)}
	initial, err := admitProfile(profile, noTUN)
	if err != nil {
		t.Fatal(err)
	}
	a := initial.activation
	if a.full || !a.sniffer {
		t.Fatal("expected in-place DNS and sniffer activation")
	}
	live := initial.cfg.DNS
	domainMatch := func(list []C.DomainMatcher, host string) bool {
		for _, m := range list {
			if m.MatchDomain(host) {
				return true
			}
		}
		return false
	}
	ipMatch := func(list []C.IpMatcher, addr string) bool {
		for _, m := range list {
			if m.MatchIp(netip.MustParseAddr(addr)) {
				return true
			}
		}
		return false
	}
	if live.FakeIPSkipper.ShouldSkipped("baidu.com") || !live.FakeIPSkipper.ShouldSkipped("router.lan") ||
		domainMatch(live.FallbackDomainFilter, "baidu.com") || !domainMatch(live.FallbackDomainFilter, "router.lan") ||
		ipMatch(live.FallbackIPFilter, "8.8.8.8") || !ipMatch(live.FallbackIPFilter, "192.0.2.1") {
		t.Fatal("pending filters changed non-GEO behavior")
	}
	engine := openEngine(t, admission.TunNone)
	engine.applyRuntime(initial, nil)
	running, proxy := resolver.DefaultResolver.Load(), resolver.ProxyServerHostResolver.Load()
	defer engine.teardown()
	install := func(path string, data []byte) {
		t.Helper()
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
		if err := engine.activateGeo(initial.prepared, a); err != nil {
			t.Fatal(err)
		}
		if !tunnel.IsSniffing() || resolver.DefaultResolver.Load() != running || resolver.ProxyServerHostResolver.Load() != proxy {
			t.Fatal("dispatcher was not installed in place")
		}
	}
	install(C.Path.GeoIP(), ip)
	if !ipMatch(live.FallbackIPFilter, "8.8.8.8") || live.FakeIPSkipper.ShouldSkipped("baidu.com") {
		t.Fatal("partial activation")
	}
	install(C.Path.GeoSite(), site)
	fresh, err := parsePrepared(initial.prepared)
	if err != nil {
		t.Fatal(err)
	}
	want := fresh.cfg.DNS
	checkPolicy := func(got, want []dns.Policy, host string) {
		t.Helper()
		if len(got) != len(want) {
			t.Fatal("policy length changed")
		}
		for i, p := range want {
			q := got[i]
			if p.Domain != q.Domain || p.NameServers[0].Addr != q.NameServers[0].Addr || (p.Matcher == nil) != (q.Matcher == nil) || p.Matcher != nil && p.Matcher.MatchDomain(host) != q.Matcher.MatchDomain(host) {
				t.Fatalf("policy %d differs for %s", i, host)
			}
		}
	}
	for _, host := range []string{"baidu.com", "localhost.localdomain", "router.lan", "elsewhere.test"} {
		checkPolicy(live.NameServerPolicy, want.NameServerPolicy, host)
		checkPolicy(live.ProxyServerPolicy, want.ProxyServerPolicy, host)
		if live.FakeIPSkipper.ShouldSkipped(host) != want.FakeIPSkipper.ShouldSkipped(host) || domainMatch(live.FallbackDomainFilter, host) != domainMatch(want.FallbackDomainFilter, host) {
			t.Errorf("DNS differs for %s", host)
		}
	}
	for _, addr := range []string{"8.8.8.8", "1.0.1.1", "127.0.0.1", "192.0.2.1"} {
		if ipMatch(live.FallbackIPFilter, addr) != ipMatch(want.FallbackIPFilter, addr) {
			t.Errorf("fallback differs for %s", addr)
		}
	}
	sniff := func() []string {
		var hosts []string
		for _, tc := range []struct{ src, dst, host string }{
			{"8.8.8.8", "8.8.4.4", "example.org"},
			{"8.8.8.8", "8.8.4.4", "localhost.localdomain"},
			{"1.0.1.1", "8.8.4.4", "example.org"},
			{"8.8.8.8", "1.0.1.1", "example.org"},
		} {
			m := &C.Metadata{Type: C.HTTP, Host: "baidu.com", SrcIP: netip.MustParseAddr(tc.src), DstIP: netip.MustParseAddr(tc.dst), DstPort: 80, SpecialProxy: "REJECT"}
			client, server := net.Pipe()
			go io.WriteString(client, "GET / HTTP/1.1\r\nHost: "+tc.host+"\r\n\r\n")
			tunnel.Tunnel.HandleTCPConn(server, m)
			client.Close()
			hosts = append(hosts, m.SniffHost)
		}
		return hosts
	}
	got := sniff()
	engine.applyRuntime(fresh, nil)
	if want := sniff(); !slices.Equal(got, want) || !slices.Equal(got, []string{"example.org", "", "", ""}) {
		t.Fatalf("sniffed %q, fresh %q", got, want)
	}

}

func TestGeoFullActivation(t *testing.T) {
	for name, source := range map[string]string{
		"payload":  "rule-providers: {set: {type: inline, behavior: classical, payload: ['GEOSITE,cn']}}",
		"rule-set": "rules: ['GEOSITE,cn,DIRECT']\ndns: {nameserver-policy: {'rule-set:set': [1.1.1.1]}}",
	} {
		t.Run(name, func(t *testing.T) {
			raw, err := config.UnmarshalRawConfig([]byte(source))
			if err != nil {
				t.Fatal(err)
			}
			files := geoFiles{"GEOSITE": {}}
			if !files.deferGeo(raw).full {
				t.Fatal("expected full activation")
			}
		})
	}
}

func TestGeoFakeRuleOnly(t *testing.T) {
	for _, kind := range []string{"GEOSITE", "GEOIP"} {
		t.Run(kind, func(t *testing.T) {
			path := C.Path.GeoSite()
			if kind == "GEOIP" {
				path = C.Path.GeoIP()
			}
			data := geoFixture(t, path, false)
			profile := admission.Profile{Config: []byte(fmt.Sprintf(`geodata-mode: true
dns:
  enable: true
  enhanced-mode: fake-ip
  nameserver: [1.1.1.1]
  fake-ip-filter-mode: rule
  fake-ip-filter: ['%s,cn,real-ip']
rules: ['MATCH,DIRECT']
`, kind))}
			initial, err := admitProfile(profile, noTUN)
			if err != nil {
				t.Fatal(err)
			}
			skip := initial.cfg.DNS.FakeIPSkipper.ShouldSkipped
			if initial.activation.full || skip("baidu.com") {
				t.Fatal("pending rule should not match")
			}
			if err := os.WriteFile(path, data, 0600); err != nil {
				t.Fatal(err)
			}
			fresh, err := parsePrepared(initial.prepared)
			if kind == "GEOIP" {
				if err == nil || !strings.Contains(err.Error(), "only domain-based rules allowed") {
					t.Fatalf("expected mihomo's domain-only validation, got %v", err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			initial.activation.publish(fresh.cfg.DNS)
			if !skip("baidu.com") || skip("elsewhere.test") {
				t.Fatal("rule did not activate")
			}
		})
	}
}

func TestAPhoneRefreshesTheGeoFilesWeekly(t *testing.T) {
	for goos, want := range map[string]time.Duration{
		"android": 7 * 24 * time.Hour, "darwin": 24 * time.Hour, "windows": 24 * time.Hour, "linux": 24 * time.Hour,
	} {
		if got := geoRefreshOn(goos); got != want {
			t.Errorf("%s refreshes after %v, want %v", goos, got, want)
		}
	}
}
