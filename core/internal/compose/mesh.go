package compose

import (
	"slices"
	"strings"

	"github.com/openweir/subconv"
)

// WarningMeshNodeSkipped names a Tailscale, ZeroTier or EasyTier node a subscription carried:
// those come in only through the app's own networks.
const WarningMeshNodeSkipped = "mesh_node_skipped"

var (
	meshKinds    = []string{"tailscale", "zerotier", "easytier"}
	commaPayload = []string{"AND", "OR", "NOT", "DOMAIN-REGEX", "PROCESS-NAME-REGEX", "PROCESS-PATH-REGEX"}
)

func isMeshKind(kind any) bool {
	text, _ := kind.(string)
	return slices.Contains(meshKinds, strings.ToLower(text))
}

// LeaveOutMesh skips the subscription's mesh nodes with one notice each, in place of what the
// converter said about them, and points what used them at REJECT.
func LeaveOutMesh(result *subconv.Result, data []byte) {
	var skipped []string
	gone := map[string]bool{}
	skip := func(name string) {
		if name != "" && !gone[name] {
			gone[name] = true
			skipped = append(skipped, name)
		}
	}
	result.Proxies = slices.DeleteFunc(result.Proxies, func(proxy subconv.Object) bool {
		if !isMeshKind(proxy.Value("type")) {
			return false
		}
		skip(proxy.String("name"))
		return true
	})
	if len(result.Warnings) > 0 && (result.Format == subconv.FormatClash || result.Format == subconv.FormatStash) {
		for _, name := range rawMeshNames(data) {
			skip(name)
		}
	}
	if len(skipped) == 0 {
		return
	}
	result.Warnings = slices.DeleteFunc(result.Warnings, func(warning subconv.Warning) bool {
		return slices.ContainsFunc(skipped, func(name string) bool {
			return warning.Detail == name || strings.HasPrefix(warning.Detail, name+": ")
		})
	})
	for _, name := range skipped {
		result.Warn(WarningMeshNodeSkipped, "%s", name)
	}
	for {
		before := len(gone)
		result.Proxies = slices.DeleteFunc(result.Proxies, func(proxy subconv.Object) bool {
			via := proxy.String("dialer-proxy")
			if !gone[via] {
				return false
			}
			name := proxy.String("name")
			result.Warn(subconv.WarnUnknownReference, "%s: dialer-proxy %s", name, via)
			gone[name] = true
			return true
		})
		if len(gone) == before {
			break
		}
	}
	left := func(member any) bool {
		name, _ := member.(string)
		return gone[name]
	}
	for index, group := range result.Groups {
		members, _ := group.Value("proxies").([]any)
		if !slices.ContainsFunc(members, left) {
			continue
		}
		members = slices.DeleteFunc(slices.Clone(members), left)
		if len(members) == 0 && !choosesElsewhere(group) {
			members = []any{"REJECT"}
		}
		result.Groups[index].Set("proxies", members)
	}
	for index, rule := range result.Rules {
		items := strings.Split(rule, ",")
		at := 2
		switch {
		case items[0] == "MATCH":
			at = 1
		case slices.Contains(commaPayload, items[0]):
			at = len(items) - 1
		}
		if at < len(items) && gone[items[at]] {
			items[at] = "REJECT"
			result.Rules[index] = strings.Join(items, ",")
		}
	}
}

// rawMeshNames finds the mesh nodes of a Clash profile, those the converter left out included.
func rawMeshNames(data []byte) []string {
	var names []string
	doc := mapping(data)
	for _, key := range []string{"proxies", "Proxy"} {
		items, _ := doc[key].([]any)
		for _, item := range items {
			proxy, _ := item.(map[string]any)
			if name, _ := proxy["name"].(string); name != "" && isMeshKind(proxy["type"]) {
				names = append(names, name)
			}
		}
	}
	return names
}

func choosesElsewhere(group subconv.Object) bool {
	use, _ := group.Value("use").([]any)
	return len(use) > 0 || group.Value("include-all") == true || group.Value("include-all-proxies") == true ||
		group.Value("include-all-providers") == true
}
