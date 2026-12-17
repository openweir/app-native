package compose

import (
	"testing"

	"github.com/openweir/app-native/core/internal/controlpb"
)

func TestURLTestOptions(t *testing.T) {
	c := composer{plan: &Plan{TestURL: "https://subscription.example"}, urlTest: &controlpb.UrlTestSettings{Url: "https://saved.example", Interval: 700, TimeoutMs: 4000, Tolerance: 12}}
	for _, kind := range []string{"url-test", "fallback", "load-balance"} {
		for _, custom := range []bool{false, true} {
			g := PlanGroup{Type: kind}
			url, interval, timeout, tolerance := "https://saved.example", 700, 4000, 12
			if custom {
				url, interval, timeout, tolerance = "https://user.example", 300, 2000, 0
				g.Options = GroupOptions{URL: url, Interval: interval, Timeout: timeout, Tolerance: &tolerance}
			}
			config := map[string]any{}
			c.applyOptions(config, &g)
			if config["url"] != url || config["interval"] != interval || config["timeout"] != timeout || (kind == "url-test" && config["tolerance"] != tolerance) || (kind != "url-test" && config["tolerance"] != nil) {
				t.Errorf("%s custom=%v: %v", kind, custom, config)
			}
		}
	}
}

func TestSavedProbesReachBothComposers(t *testing.T) {
	input := FromMessage(&controlpb.Composition{
		PlanJson: `{"version":1,"groups":[{"id":"east","kind":"custom","name":"East","type":"url-test","members":{"all":true},"options":{"tolerance":0}}]}`,
		UrlTest:  &controlpb.UrlTestSettings{Url: "https://saved.example", Interval: 700, TimeoutMs: 4000, Tolerance: 12},
		Sources: []*controlpb.CompositionSource{{Id: "a", Name: "A", Yaml: subscriptionB + `
proxy-groups:
  - {name: East, type: url-test, proxies: [Mars 1], url: https://subscription.example, interval: 50, timeout: 7000, tolerance: 200}
`}},
	})
	for _, compose := range []func(Composition) (*Result, error){Compose, ComposeIOS} {
		result, err := compose(*input)
		if err != nil {
			t.Fatal(err)
		}
		for _, id := range []string{"east", "auto", "region:HK"} {
			g := groupConfig(t, result, reportGroup(result, id).Name)
			want := 12
			if id == "east" {
				want = 0
			}
			if g["url"] != "https://saved.example" || g["interval"] != 700 || g["timeout"] != 4000 || g["tolerance"] != want {
				t.Errorf("%s: %v", id, g)
			}
		}
	}
}
