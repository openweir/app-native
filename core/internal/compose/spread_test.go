package compose

import (
	"encoding/json"
	"os"
	"slices"
	"testing"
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

func TestRegionMembers(t *testing.T) {
	raw, err := os.ReadFile("testdata/region-members.json")
	if err != nil {
		t.Fatal(err)
	}
	var table struct {
		Cases []regionMembersCase `json:"cases"`
	}
	if err := json.Unmarshal(raw, &table); err != nil {
		t.Fatal(err)
	}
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

func TestSelectGroupsHoldTheNodesOfTheirRegionGroups(t *testing.T) {
	plan := `{"version": 1, "groups": [
		{"id": "pick", "kind": "custom", "name": "挑选", "type": "select",
		 "members": {"others": ["auto", "region:JP", "DIRECT"]}}]}`
	group := groupConfig(t, composeOK(t, plan), "挑选")
	if !slices.Equal(group["proxies"].([]string), []string{"自动选择", "🇯🇵 日本", "DIRECT"}) ||
		!slices.Equal(group["use"].([]any), []any{"pool:a"}) || group["filter"] != `^(?:🇯🇵\ 东京\ 02)$` {
		t.Fatalf("挑选 = %v", group)
	}
	static, err := ComposeIOS(Composition{Sources: sources(), InfoFilter: testInfoFilter, Plan: []byte(plan)})
	if err != nil {
		t.Fatalf("ComposeIOS: %v", err)
	}
	if got := groupConfig(t, static, "挑选")["proxies"]; !slices.Equal(got.([]string),
		[]string{"自动选择", "🇯🇵 日本", "DIRECT", "🇯🇵 东京 02"}) {
		t.Fatalf("static 挑选 = %v", got)
	}
	if got := reportGroup(static, "pick"); got.NodeCount != 1 {
		t.Fatalf("report of pick = %v", got)
	}
}
