package compose

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"strconv"
	"strings"

	"github.com/dlclark/regexp2"
	"github.com/openweir/subconv/rules"

	"github.com/openweir/app-native/core/internal/controlpb"
)

type Source struct {
	ID   string
	Name string
	YAML []byte
}

type node struct {
	name     string
	original string
	source   int
	kind     string
	region   string
	mapping  map[string]any
	id       string
	via      string
}

// endpoint is the server and port a node's mapping connects to; port 0 when it gives none.
func endpoint(mapping map[string]any) (string, uint32) {
	server, _ := mapping["server"].(string)
	port, err := strconv.ParseUint(fmt.Sprint(mapping["port"]), 10, 16)
	if err != nil {
		port = 0
	}
	return server, uint32(port)
}

// nodeKey is how the apps key what they learned about a node: its type, host and port, as in
// ss://203.0.113.7:8388 or vmess://[2001:db8::1]:443; empty when the mapping gives no address.
func nodeKey(mapping map[string]any) string {
	server, port := endpoint(mapping)
	server = strings.ToLower(strings.TrimSuffix(server, "."))
	kind, _ := mapping["type"].(string)
	if server == "" || port == 0 || kind == "" {
		return ""
	}
	return strings.ToLower(kind) + "://" + net.JoinHostPort(server, strconv.Itoa(int(port)))
}

type subscription struct {
	proxies []map[string]any
	profile map[string]any
	read    *Normalized
}

func parseSubscription(data []byte) (*subscription, error) {
	return parseWithTemplate(data, nil)
}

func parseWithTemplate(data []byte, template *rules.Client) (*subscription, error) {
	if len(bytes.TrimSpace(data)) == 0 {
		return nil, errors.New("the subscription is empty")
	}
	read, err := Normalize(data, template)
	if err != nil {
		return nil, err
	}
	proxies, err := proxyMappings(read.Profile["proxies"])
	if err != nil {
		return nil, err
	}
	return &subscription{proxies: proxies, profile: read.Profile, read: read}, nil
}

func proxyMappings(raw any) ([]map[string]any, error) {
	if raw == nil {
		return nil, nil
	}
	items, ok := raw.([]any)
	if !ok {
		return nil, errors.New("proxies must be a list")
	}
	out := make([]map[string]any, 0, len(items))
	for _, item := range items {
		if mapping, ok := item.(map[string]any); ok {
			out = append(out, mapping)
		}
	}
	return out, nil
}

func (s *subscription) named(yield func(name string, mapping map[string]any) bool) {
	seen := map[string]bool{}
	for _, mapping := range s.proxies {
		name, _ := mapping["name"].(string)
		if name == "" || seen[name] {
			continue
		}
		seen[name] = true
		if !yield(name, mapping) {
			return
		}
	}
}

func (s *subscription) count(key string) int {
	items, _ := s.profile[key].([]any)
	return len(items)
}

var adapterTypes = map[string]string{
	"ss": "Shadowsocks", "ssr": "ShadowsocksR", "socks5": "Socks5", "http": "Http",
	"vmess": "Vmess", "vless": "Vless", "snell": "Snell", "trojan": "Trojan",
	"hysteria": "Hysteria", "hysteria2": "Hysteria2", "wireguard": "WireGuard", "tuic": "Tuic",
	"shadowquic": "ShadowQuic", "gost-relay": "GostRelay", "direct": "Direct", "dns": "Dns",
	"reject": "Reject", "rematch": "Rematch", "ssh": "Ssh", "mieru": "Mieru", "anytls": "AnyTLS",
	"sudoku": "Sudoku", "masque": "Masque", "trusttunnel": "TrustTunnel", "openvpn": "OpenVPN",
	"tailscale": "Tailscale", "zerotier": "ZeroTier", "easytier": "EasyTier",
	"naive": "Naive", "nowhere": "Nowhere",
}

var meshTypes = map[string]bool{"tailscale": true, "zerotier": true, "easytier": true}

func isMesh(mapping map[string]any) bool {
	kind, _ := mapping["type"].(string)
	return meshTypes[kind]
}

func adapterType(mapping map[string]any) string {
	kind, _ := mapping["type"].(string)
	if adapter, ok := adapterTypes[kind]; ok {
		return adapter
	}
	return kind
}

type nameMatcher struct {
	re       *regexp2.Regexp
	timedOut bool
}

func newInfoFilter(pattern string) (*nameMatcher, error) {
	if pattern == "" {
		return nil, nil
	}
	re, err := compilePattern(pattern)
	if err != nil {
		return nil, fmt.Errorf("info filter %q: %w", pattern, err)
	}
	return &nameMatcher{re: re}, nil
}

func (f *nameMatcher) matches(name string) bool {
	if f == nil || f.timedOut {
		return false
	}
	found, err := f.re.MatchString(name)
	f.timedOut = err != nil
	return err == nil && found
}

// Inspect reads a subscription and places its nodes with regionTable, a plan's region_table, or
// with the built-in table when it is empty.
func Inspect(data []byte, infoPattern string, template *rules.Client, regionTable json.RawMessage) (*controlpb.InspectSourceResponse, error) {
	set, err := parseRegionTable(regionTable)
	if err != nil {
		return nil, err
	}
	filter, err := newInfoFilter(infoPattern)
	if err != nil {
		return nil, err
	}
	parsed, err := parseWithTemplate(data, template)
	if err != nil {
		return nil, err
	}
	out := &controlpb.InspectSourceResponse{
		GroupCount: uint32(parsed.count("proxy-groups")),
		RuleCount:  uint32(parsed.count("rules")),
	}
	out.HasRules = parsed.read.Template == nil && parsed.read.HasRules()
	if out.HasRules {
		routing, err := json.Marshal(map[string]any{
			"proxy-groups":   parsed.profile["proxy-groups"],
			"rules":          parsed.profile["rules"],
			"rule-providers": parsed.profile["rule-providers"],
		})
		if err != nil {
			return nil, err
		}
		document := string(routing)
		out.RoutingJson = &document
	}
	for _, warning := range parsed.read.Warnings {
		out.Warnings = append(out.Warnings, &controlpb.SourceWarning{Code: warning.Code, Detail: warning.Detail})
	}
	for name, mapping := range parsed.named {
		mesh := isMesh(mapping)
		server, port := endpoint(mapping)
		out.Nodes = append(out.Nodes, &controlpb.SourceNode{
			Name:   name,
			Type:   adapterType(mapping),
			Region: set.of(name),
			Info:   !mesh && filter.matches(name),
			Mesh:   mesh,
			Server: server,
			Port:   port,
		})
	}
	if filter != nil && filter.timedOut {
		out.Warnings = append(out.Warnings, &controlpb.SourceWarning{Code: "regex_timeout", Detail: "info filter timed out"})
	}
	return out, nil
}

// Place returns the region each name places a node in, with regionTable as [Inspect] takes it.
func Place(names []string, regionTable json.RawMessage) ([]string, error) {
	set, err := parseRegionTable(regionTable)
	if err != nil {
		return nil, err
	}
	codes := make([]string, len(names))
	for index, name := range names {
		codes[index] = set.of(name)
	}
	return codes, nil
}

// readPool reads the sources' nodes, but those the info filter matches, and places each in a region.
func readPool(sources []Source, filter *nameMatcher, set *regionSet, nodeRegions map[string]string) ([]*node, error) {
	var regions map[string]string
	if len(sources) > 1 {
		regions = make(map[string]string)
	}
	var nodes []*node
	for index, source := range sources {
		parsed, err := parseSubscription(source.YAML)
		if err != nil {
			return nil, fmt.Errorf("subscription %q: %w", source.Name, err)
		}
		for original, mapping := range parsed.named {
			meshOutbound := isMesh(mapping)
			if !meshOutbound && filter.matches(original) {
				continue
			}
			region, ok := regions[original]
			if !ok {
				region = set.of(original)
				if regions != nil {
					regions[original] = region
				}
			}
			if code, ok := nodeRegions[nodeKey(mapping)]; ok && code != OtherRegion && set.byCode[code] != nil {
				region = code
			}
			n := &node{
				original: original,
				source:   index,
				kind:     adapterType(mapping),
				region:   region,
				mapping:  mapping,
			}
			if meshOutbound {
				n.id = meshPrefix + source.ID + "/" + original
			}
			nodes = append(nodes, n)
		}
	}
	return nodes, nil
}

// namePool names the nodes readPool read, around the names taken, and splits off the mesh outbounds.
func namePool(nodes []*node, sources []Source, taken map[string]bool) (pool, mesh []*node) {
	for _, n := range nodes {
		name := n.original
		if taken[name] {
			source := sources[n.source].Name
			name = n.original + " · " + source
			for i := 2; taken[name]; i++ {
				name = n.original + " · " + source + " " + strconv.Itoa(i)
			}
		}
		taken[name] = true
		n.name = name
		renamed := make(map[string]any, len(n.mapping))
		for key, value := range n.mapping {
			renamed[key] = value
		}
		renamed["name"] = name
		n.mapping = renamed
		if n.id != "" {
			mesh = append(mesh, n)
		} else {
			pool = append(pool, n)
		}
	}
	return pool, mesh
}
