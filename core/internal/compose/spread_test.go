package compose

import (
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/openweir/app-native/core/internal/controlpb"
)

type regionMembersCase struct {
	Name   string      `json:"name"`
	Nodes  [][2]string `json:"nodes"`
	Groups []struct {
		Name    string   `json:"name"`
		Type    string   `json:"type"`
		Members []string `json:"members"`
	} `json:"groups"`
	Want map[string][]string `json:"want"`
}

type regionGroupsCase struct {
	Name  string              `json:"name"`
	Nodes []string            `json:"nodes"`
	Want  map[string][]string `json:"want"`
}

type regionNamesCase struct {
	Name   string            `json:"name"`
	Locale string            `json:"locale"`
	Groups []string          `json:"groups"`
	Nodes  []string          `json:"nodes"`
	Want   map[string]string `json:"want"`
}

type regionTable struct {
	Cases   []regionMembersCase `json:"cases"`
	Regions []regionGroupsCase  `json:"regions"`
	Names   []regionNamesCase   `json:"names"`
}

func readRegionTable(t *testing.T) regionTable {
	t.Helper()
	raw, err := os.ReadFile("testdata/region-members.json")
	if err != nil {
		t.Fatal(err)
	}
	var table regionTable
	if err := json.Unmarshal(raw, &table); err != nil {
		t.Fatal(err)
	}
	return table
}

func TestRegionMembers(t *testing.T) {
	table := readRegionTable(t)
	for _, tc := range table.Cases {
		t.Run(tc.Name, func(t *testing.T) {
			c := &composer{}
			byName := map[string]*node{}
			for _, pair := range tc.Nodes {
				n := &node{name: pair[0], original: pair[0], region: pair[1]}
				c.pool = append(c.pool, n)
				byName[n.name] = n
			}
			for _, input := range tc.Groups {
				g := &group{name: input.Name, plan: &PlanGroup{Type: input.Type}}
				for _, member := range input.Members {
					if n, ok := byName[member]; ok {
						g.nodes = append(g.nodes, n)
					} else {
						g.others = append(g.others, member)
					}
				}
				c.groups = append(c.groups, g)
			}
			c.spreadRegions()
			for i, g := range c.groups {
				got := slices.Clone(g.others)
				for _, n := range g.nodes {
					got = append(got, n.name)
				}
				want, ok := tc.Want[g.name]
				if !ok {
					want = tc.Groups[i].Members
				}
				if !slices.Equal(got, want) {
					t.Errorf("%s = %v, want %v", g.name, got, want)
				}
			}
		})
	}
}

func composeNodes(t *testing.T, nodes []string, plan string) *composer {
	t.Helper()
	var yaml strings.Builder
	yaml.WriteString("proxies:\n")
	for i, name := range nodes {
		fmt.Fprintf(&yaml, "  - {name: %q, type: http, server: n%d.example, port: 80}\n", name, i)
	}
	c, err := newComposer(Composition{Sources: []Source{{ID: "s", Name: "S", YAML: []byte(yaml.String())}}, Plan: []byte(plan)})
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func TestRegionGroups(t *testing.T) {
	for _, tc := range readRegionTable(t).Regions {
		t.Run(tc.Name, func(t *testing.T) {
			c := composeNodes(t, tc.Nodes, `{"version": 1}`)
			got := map[string][]string{}
			var order []string
			for _, g := range c.groups {
				if g.kind != controlpb.GroupKind_GROUP_KIND_REGION {
					continue
				}
				order = append(order, g.region)
				for _, n := range g.nodes {
					got[g.region] = append(got[g.region], n.name)
				}
			}
			if !maps.EqualFunc(got, tc.Want, slices.Equal[[]string]) {
				t.Errorf("region groups = %v, want %v", got, tc.Want)
			}
			if i := slices.Index(order, OtherRegion); i >= 0 && i != len(order)-1 {
				t.Errorf("其他 is not the last region group: %v", order)
			}
		})
	}
}

func TestRegionNames(t *testing.T) {
	for _, tc := range readRegionTable(t).Names {
		t.Run(tc.Name, func(t *testing.T) {
			groups := make([]map[string]string, len(tc.Groups))
			for i, name := range tc.Groups {
				groups[i] = map[string]string{"id": fmt.Sprintf("g%d", i), "kind": "custom", "name": name}
			}
			plan, err := json.Marshal(map[string]any{"version": 1, "locale": tc.Locale, "groups": groups})
			if err != nil {
				t.Fatal(err)
			}
			c := composeNodes(t, tc.Nodes, string(plan))
			got := map[string]string{}
			for _, g := range c.groups {
				if g.kind == controlpb.GroupKind_GROUP_KIND_REGION {
					got[g.region] = g.name
				}
			}
			if !maps.Equal(got, tc.Want) {
				t.Errorf("region groups = %v, want %v", got, tc.Want)
			}
			for _, n := range c.pool {
				if n.name != n.original {
					t.Errorf("node %q was renamed %q", n.original, n.name)
				}
			}
		})
	}
}

func TestSelectGroupsHoldTheNodesOfTheirRegionGroups(t *testing.T) {
	plan := `{"version": 1, "groups": [
		{"id": "pick", "kind": "custom", "name": "挑选", "type": "select",
		 "members": {"others": ["auto", "region:JP", "DIRECT"]}}]}`
	group := groupConfig(t, composeOK(t, plan), "挑选")
	if !slices.Equal(group["proxies"].([]string), []string{"自动选择", "日本", "DIRECT"}) ||
		!slices.Equal(group["use"].([]any), []any{"pool:a"}) || group["filter"] != `^(?:🇯🇵\ 东京\ 02)$` {
		t.Fatalf("挑选 = %v", group)
	}
	static, err := ComposeIOS(Composition{Sources: sources(), InfoFilter: testInfoFilter, Plan: []byte(plan)})
	if err != nil {
		t.Fatalf("ComposeIOS: %v", err)
	}
	if got := groupConfig(t, static, "挑选")["proxies"]; !slices.Equal(got.([]string),
		[]string{"自动选择", "日本", "DIRECT", "🇯🇵 东京 02"}) {
		t.Fatalf("static 挑选 = %v", got)
	}
	if got := reportGroup(static, "pick"); got.NodeCount != 1 {
		t.Fatalf("report of pick = %v", got)
	}
}
