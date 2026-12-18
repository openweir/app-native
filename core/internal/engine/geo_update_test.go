package engine

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	geo "github.com/metacubex/mihomo/component/geodata"
	"github.com/metacubex/mihomo/config"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/tunnel"

	"github.com/openweir/app-native/core/internal/admission"
	"github.com/openweir/app-native/core/internal/controlpb"
	"github.com/openweir/app-native/core/internal/geodata/geodatatest"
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
	if mixed {
		profile.Config = []byte(strings.Replace(string(profile.Config), "'geosite:cn':", "'example.org': [9.9.9.9], 'geosite:cn':", 1))
	}
	if _, err := engine.Start(profile); err != nil {
		t.Fatal(err)
	}
	started := engine.Status().StartedAtUnixMs
	direct := tunnel.Proxies()["DIRECT"]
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
	close(releaseIP)
	if !eventually(func() bool { rules, err := engine.ListRules(); return err == nil && len(rules) == 4 }) {
		t.Fatal(engine.Status())
	}
	for _, name := range []string{"GeoSite.dat", "GeoIP.dat"} {
		if status := fileStatus(t, engine, name); status.State != "ready" || status.Age == nil {
			t.Fatal(status)
		}
	}
	if replaced := tunnel.Proxies()["DIRECT"] != direct; replaced != mixed {
		t.Fatalf("replaced running proxy = %t, mixed DNS policies = %t", replaced, mixed)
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
	skip := dns.FakeIPSkipper.ShouldSkipped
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
	if !matches.MatchDomain("baidu.com") || !matches.MatchDomain("localhost.localdomain") || matches.MatchDomain("elsewhere.test") || !skip("localhost.localdomain") || !skip("router.lan") || skip("baidu.com") {
		t.Fatal("DNS policy or fake-IP filter did not pick up the installed categories")
	}
}
