package compose

import (
	"cmp"
	_ "embed"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"

	"github.com/dlclark/regexp2"
	"go.yaml.in/yaml/v3"

	"github.com/openweir/app-native/core/internal/controlpb"
)

//go:embed base.yaml
var baseYAML []byte

type Composition struct {
	UrlTest    *controlpb.UrlTestSettings
	Sources    []Source
	InfoFilter string
	Plan       []byte
	Warp       *controlpb.WarpAccount
	VpnGate    []*controlpb.VpnGateServer
	Mesh       []*controlpb.MeshNetwork
}

func FromMessage(request *controlpb.Composition) *Composition {
	if request == nil {
		return nil
	}
	out := &Composition{
		UrlTest: request.GetUrlTest(), InfoFilter: request.GetInfoFilter(),
		Plan:    []byte(request.GetPlanJson()),
		Warp:    request.GetEgress().GetWarp(),
		VpnGate: request.GetEgress().GetVpnGate(),
		Mesh:    request.GetMesh(),
	}
	for _, source := range request.GetSources() {
		out.Sources = append(out.Sources, Source{
			ID:   source.GetId(),
			Name: source.GetName(),
			YAML: []byte(source.GetYaml()),
		})
	}
	return out
}

type Result struct {
	Config map[string]any
	Report *controlpb.CompositionReport
	Lines  []string
	// RegionTable is the plan's region table, for [Inspect] to place nodes as the composition does.
	RegionTable json.RawMessage
	warp        map[string]any
}

const (
	ReasonRegionEmpty       = "region_empty"
	ReasonGroupEmpty        = "group_empty"
	ReasonEgressUnavailable = "egress_unavailable"
	ReasonMeshMissing       = "mesh_missing"
	ReasonViaEmpty          = "via_empty"
	ReasonMeshRestricted    = "mesh_restricted"

	providerPrefix = "pool:"
	compatible     = "COMPATIBLE"
)

type group struct {
	id     string
	name   string
	kind   controlpb.GroupKind
	region string
	plan   *PlanGroup
	nodes  []*node
	others []string
	warp   controlpb.WarpMembership
}

func (g *group) empty() bool { return len(g.nodes) == 0 && len(g.others) == 0 }

type composer struct {
	urlTest     *controlpb.UrlTestSettings
	warnings    []*controlpb.CompositionWarning
	plan        *Plan
	sources     []Source
	pool        []*node
	groups      []*group
	byID        map[string]*group
	mesh        []*node
	meshByID    map[string]*node
	warp        *controlpb.WarpAccount
	warpExit    map[string]any
	warpErr     error
	vpnGate     []*controlpb.VpnGateServer
	vpnGateUsed bool
	share       bool
	regionNames map[string]string
}

func newComposer(composition Composition) (*composer, error) {
	plan, err := ParsePlan(composition.Plan)
	if err != nil {
		return nil, fmt.Errorf("plan: %w", err)
	}
	filter, err := newInfoFilter(composition.InfoFilter)
	if err != nil {
		return nil, err
	}
	if err := checkSources(composition.Sources); err != nil {
		return nil, err
	}
	if err := checkVpnGate(composition.VpnGate); err != nil {
		return nil, fmt.Errorf("vpngate: %w", err)
	}
	c := &composer{
		urlTest:  composition.UrlTest,
		plan:     plan,
		sources:  composition.Sources,
		byID:     map[string]*group{},
		meshByID: map[string]*node{},
		warp:     composition.Warp,
		vpnGate:  composition.VpnGate,
	}
	nodes, err := readPool(composition.Sources, filter, plan.regions(), plan.NodeRegions)
	if err != nil {
		return nil, err
	}
	if filter != nil && filter.timedOut {
		c.warnings = append(c.warnings, &controlpb.CompositionWarning{Reason: "info filter timed out"})
	}
	taken, err := c.groupNames(nodes)
	if err != nil {
		return nil, fmt.Errorf("plan: %w", err)
	}
	if c.mesh, err = networkNodes(composition.Mesh, taken); err != nil {
		return nil, err
	}
	namePool(nodes, composition.Sources, taken)
	c.pool = nodes
	for _, n := range c.mesh {
		c.meshByID[n.id] = n
	}
	c.layOutGroups()
	for _, g := range c.groups {
		if g.kind != controlpb.GroupKind_GROUP_KIND_REGION {
			c.resolveMembers(g)
		}
	}
	c.spreadRegions()
	c.offerWarp()
	return c, nil
}

func Compose(composition Composition) (*Result, error) {
	return assemble(composition, false)
}

func ComposeIOS(composition Composition) (*Result, error) {
	composition.VpnGate = nil
	return assemble(composition, true)
}

func assemble(composition Composition, static bool) (*Result, error) {
	c, err := newComposer(composition)
	if err != nil {
		return nil, err
	}
	var config map[string]any
	if err := yaml.Unmarshal(baseYAML, &config); err != nil {
		return nil, fmt.Errorf("base section: %w", err)
	}
	result := &Result{Config: config, Report: &controlpb.CompositionReport{Warnings: c.warnings}, RegionTable: c.plan.RegionTable}
	if static {
		c.mesh = slices.DeleteFunc(c.mesh, func(network *node) bool {
			if network.kind == adapterTypes["tailscale"] {
				return false
			}
			delete(c.meshByID, network.id)
			result.Report.Warnings = append(result.Report.Warnings, &controlpb.CompositionWarning{
				Target: network.id, Reason: network.kind + ": not supported on this platform",
			})
			return true
		})
	}
	groups := c.groupConfigs(result.Report, static)
	config["rules"] = c.rules(result)
	if c.warpErr != nil && slices.ContainsFunc(result.Report.Rules, func(rule *controlpb.Rule) bool {
		return rule.GetProxy() == c.plan.builtinName("warp")
	}) {
		return nil, fmt.Errorf("warp account: %w", c.warpErr)
	}
	if len(c.plan.Providers) > 0 {
		config["rule-providers"] = c.plan.Providers
	}
	var proxies []any
	listed := make(map[*node]bool)
	for _, g := range c.groups {
		if g.ordered() {
			for _, n := range g.nodes {
				listed[n] = true
			}
		}
	}
	for _, member := range c.pool {
		if static || listed[member] {
			proxies = append(proxies, member.mapping)
		}
	}
	for _, n := range c.mesh {
		if via := c.networkVia(n, result.Report); via != "" {
			n.mapping["dialer-proxy"] = via
		}
		proxies = append(proxies, n.mapping)
		result.Report.Mesh = append(result.Report.Mesh, &controlpb.MeshOutbound{Id: n.id, Name: n.name, Type: n.kind})
	}
	if c.warpExit != nil {
		proxies = append(proxies, c.warpExit)
		result.Report.Warp, result.warp = c.plan.builtinName("warp"), c.warpExit
	}
	if c.vpnGateUsed {
		outbounds, group := c.vpnGateExit(result.Report)
		proxies = append(proxies, outbounds...)
		groups = append(groups, group)
	}
	if !static {
		providers, use := c.providers()
		config["proxy-providers"] = providers
		members := []any{"DIRECT", "REJECT"}
		pooled := make(map[string]bool, len(c.pool))
		for _, n := range c.pool {
			pooled[n.name] = true
		}
		for _, proxy := range proxies {
			if name := proxy.(map[string]any)["name"]; !pooled[name.(string)] {
				members = append(members, name)
			}
		}
		for _, group := range groups {
			members = append(members, group.(map[string]any)["name"])
		}
		global := map[string]any{"name": "GLOBAL", "type": "select", "proxies": members, "default-selected": c.byID[GroupAuto].name}
		if len(use) != 0 {
			global["use"] = use
		}
		groups = append(groups, global)
	}
	config["proxy-groups"] = groups
	if len(proxies) != 0 {
		config["proxies"] = proxies
	}
	for _, n := range c.pool {
		result.Report.Nodes = append(result.Report.Nodes, c.poolNode(n))
	}
	return result, nil
}

func (c *composer) poolNode(n *node) *controlpb.PoolNode {
	server, port := endpoint(n.mapping)
	return &controlpb.PoolNode{
		Server:       server,
		Port:         port,
		Name:         n.name,
		OriginalName: n.original,
		SourceId:     c.sources[n.source].ID,
		Type:         n.kind,
		Region:       n.region,
	}
}

func checkSources(sources []Source) error {
	seen := map[string]bool{}
	for _, source := range sources {
		switch {
		case source.ID == "":
			return fmt.Errorf("subscription %q has no id", source.Name)
		case seen[source.ID]:
			return fmt.Errorf("subscription id %q appears twice", source.ID)
		case strings.TrimSpace(source.Name) == "":
			return fmt.Errorf("subscription %q has no name", source.ID)
		}
		seen[source.ID] = true
	}
	return nil
}

// builtinName is the client's name for a built-in group or exit, else the Chinese or English one.
func (p *Plan) builtinName(id string) string {
	if name := strings.TrimSpace(p.Names[id]); name != "" {
		return name
	}
	names := map[string][2]string{GroupProxy: {"节点选择", "Proxy"}, GroupAuto: {"自动选择", "Auto"},
		"warp": {"WARP 出口", "WARP exit"}, "vpngate": {"VPN Gate 出口", "VPN Gate exit"}}
	if p.Locale == localeZH {
		return names[id][0]
	}
	return names[id][1]
}

func regionCode(id string) string { return strings.TrimPrefix(id, regionPrefix) }

// groupNames claims the names of the groups the composition emits: the built-in ones, the custom
// ones and the regions the nodes are in. A region's name gives way to a node's and a group's.
func (c *composer) groupNames(nodes []*node) (map[string]bool, error) {
	taken := map[string]bool{}
	for _, name := range reservedNames {
		taken[name] = true
	}
	taken[c.plan.builtinName("warp")] = true
	taken[c.plan.builtinName("vpngate")] = true
	for _, server := range c.vpnGate {
		taken[vpnGateServerName(server)] = true
	}
	claim := func(id, name string) error {
		if taken[name] {
			return fmt.Errorf("group %q: the name %q is taken", id, name)
		}
		if strings.HasPrefix(name, providerPrefix) {
			return fmt.Errorf("group %q: names starting with %q are the subscriptions'", id, providerPrefix)
		}
		taken[name] = true
		return nil
	}
	for _, id := range []string{GroupProxy, GroupAuto} {
		if err := claim(id, c.name(id)); err != nil {
			return nil, err
		}
	}
	for i := range c.plan.Groups {
		if planned := &c.plan.Groups[i]; planned.Kind == kindCustom {
			if err := claim(planned.ID, planned.Name); err != nil {
				return nil, err
			}
		}
	}
	placed := map[string]bool{}
	named := maps.Clone(taken)
	for _, n := range nodes {
		named[n.original] = true
		placed[n.region] = true
	}
	c.regionNames = map[string]string{}
	for _, region := range c.plan.regions().list {
		if !placed[region.Code] {
			continue
		}
		id := regionPrefix + region.Code
		name := region.groupName(c.plan.Locale, named)
		if planned := c.plan.group(id); planned != nil && planned.Name != "" {
			name = planned.Name
		}
		if err := claim(id, name); err != nil {
			return nil, err
		}
		named[name] = true
		c.regionNames[region.Code] = name
	}
	return taken, nil
}

func (c *composer) name(id string) string {
	if planned := c.plan.group(id); planned != nil && planned.Name != "" {
		return planned.Name
	}
	if strings.HasPrefix(id, regionPrefix) {
		return c.regionNames[regionCode(id)]
	}
	return c.plan.builtinName(id)
}

func (c *composer) layOutGroups() {
	add := func(g *group) {
		c.groups = append(c.groups, g)
		c.byID[g.id] = g
	}
	defaults := map[string]*PlanGroup{
		GroupProxy: {ID: GroupProxy, Kind: kindBuiltin, Type: "select",
			Members: &Members{Others: []string{GroupAuto, allRegions, "DIRECT"}}},
		GroupAuto: {ID: GroupAuto, Kind: kindBuiltin, Type: "url-test", Members: &Members{All: true}},
	}
	for _, id := range []string{GroupProxy, GroupAuto} {
		planned := c.plan.group(id)
		if planned == nil {
			planned = defaults[id]
		}
		if planned.Type == "" {
			planned.Type = defaults[id].Type
		}
		if planned.Members == nil {
			planned.Members = defaults[id].Members
		}
		add(&group{id: id, name: c.name(id), kind: controlpb.GroupKind_GROUP_KIND_BUILTIN, plan: planned})
	}
	for _, region := range c.plan.regions().list {
		var nodes []*node
		for _, n := range c.pool {
			if n.region == region.Code {
				nodes = append(nodes, n)
			}
		}
		if len(nodes) == 0 {
			continue
		}
		id := regionPrefix + region.Code
		planned := c.plan.group(id)
		if planned == nil {
			planned = &PlanGroup{ID: id, Kind: kindRegion}
		}
		if planned.Type == "" {
			planned.Type = "url-test"
		}
		add(&group{id: id, name: c.name(id), kind: controlpb.GroupKind_GROUP_KIND_REGION,
			region: region.Code, plan: planned, nodes: nodes})
	}
	for i := range c.plan.Groups {
		planned := &c.plan.Groups[i]
		if planned.Kind != kindCustom {
			continue
		}
		if planned.Type == "" {
			planned.Type = "select"
		}
		if planned.Members == nil {
			planned.Members = &Members{}
		}
		add(&group{id: planned.ID, name: planned.Name, kind: controlpb.GroupKind_GROUP_KIND_CUSTOM, plan: planned})
	}
}

func (c *composer) resolveMembers(g *group) {
	members := g.plan.Members
	chosen := make([]bool, len(c.pool))
	for i, n := range c.pool {
		source := c.sources[n.source].ID
		if members.All || slices.Contains(members.Regions, n.region) ||
			slices.Contains(members.Sources, source) ||
			(members.Name != nil && members.Name.matches(n.original)) {
			chosen[i] = !(members.Exclude != nil && members.Exclude.matches(n.original))
		}
	}
	for _, match := range []*NameMatch{members.Name, members.Exclude} {
		if match != nil && match.matcher.timedOut {
			c.warnings = append(c.warnings, &controlpb.CompositionWarning{Target: g.id, Reason: "name pattern timed out"})
		}
	}
	for _, ref := range members.Nodes {
		for i, n := range c.pool {
			if c.sources[n.source].ID == ref.Source && n.original == ref.Name {
				chosen[i] = true
			}
		}
	}
	for i, n := range c.pool {
		if chosen[i] {
			g.nodes = append(g.nodes, n)
		}
	}
	add := func(name string) {
		if !slices.Contains(g.others, name) {
			g.others = append(g.others, name)
		}
	}
	for _, other := range members.Others {
		switch {
		case other == allRegions:
			for _, candidate := range c.groups {
				if candidate.kind == controlpb.GroupKind_GROUP_KIND_REGION {
					add(candidate.name)
				}
			}
		case slices.Contains(outbounds, other):
			add(other)
		default:
			if member, ok := c.byID[other]; ok {
				add(member.name)
			}
		}
	}
}

// automaticTypes are the group types that pick a member by themselves.
var automaticTypes = []string{"url-test", "fallback", "load-balance"}

// oneRegion reports whether a group picks by itself among nodes of one region and nothing else.
func (g *group) oneRegion() bool {
	if !slices.Contains(automaticTypes, g.plan.Type) || len(g.others) != 0 || len(g.nodes) == 0 {
		return false
	}
	return !slices.ContainsFunc(g.nodes, func(n *node) bool { return n.region != g.nodes[0].region })
}

// spreadRegions gives each select group the nodes of its members that pick among one region's
// nodes, after its own, so a node there is picked in the select group itself.
func (c *composer) spreadRegions() {
	byName := make(map[string]*group, len(c.groups))
	for _, g := range c.groups {
		byName[g.name] = g
	}
	for _, g := range c.groups {
		if g.plan.Type != "select" {
			continue
		}
		var added []*node
		for _, other := range g.others {
			member, ok := byName[other]
			if !ok || member == g || !member.oneRegion() {
				continue
			}
			for _, n := range member.nodes {
				if !slices.Contains(g.nodes, n) && !slices.Contains(added, n) {
					added = append(added, n)
				}
			}
		}
		g.nodes = append(g.nodes, added...)
	}
}

func providerName(source Source) string { return providerPrefix + source.ID }

func (c *composer) providers() (map[string]any, []any) {
	var names []any
	providers := map[string]any{}
	for index, source := range c.sources {
		var payload []any
		for _, n := range c.pool {
			if n.source == index {
				payload = append(payload, n.mapping)
			}
		}
		if len(payload) != 0 {
			name := providerName(source)
			names = append(names, name)
			providers[name] = map[string]any{"type": "inline", "payload": payload}
		}
	}
	return providers, names
}

func exactFilter(nodes []*node) string {
	names := make([]string, len(nodes))
	for i, n := range nodes {
		names[i] = strings.ReplaceAll(regexp2.Escape(n.name), "`", `\x60`)
	}
	return "^(?:" + strings.Join(names, "|") + ")$"
}

func (g *group) ordered() bool {
	return g.plan.Members != nil && len(g.plan.Members.NodeOrder) != 0
}

func (g *group) orderedNames() []string {
	remaining := make(map[string][]string)
	for _, n := range g.nodes {
		remaining[n.original] = append(remaining[n.original], n.name)
	}
	slots := make([][]string, len(g.others)+1)
	last := 0
	for _, pos := range g.plan.Members.NodeOrder {
		last = min(max(pos.After, 0), len(g.others))
		slots[last] = append(slots[last], remaining[pos.Name]...)
		delete(remaining, pos.Name)
	}
	for _, n := range g.nodes {
		if _, ok := remaining[n.original]; ok {
			slots[last] = append(slots[last], n.name)
		}
	}
	names := make([]string, 0, len(g.nodes)+len(g.others))
	for i, other := range g.others {
		names = append(names, slots[i]...)
		names = append(names, other)
	}
	return append(names, slots[len(g.others)]...)
}

func (c *composer) groupConfigs(report *controlpb.CompositionReport, static bool) []any {
	configs := make([]any, 0, len(c.groups))
	for _, g := range c.groups {
		config := map[string]any{"name": g.name, "type": g.plan.Type}
		if len(g.others) != 0 {
			config["proxies"] = slices.Clone(g.others)
		}
		if g.ordered() {
			config["proxies"] = g.orderedNames()
		} else if static && len(g.nodes) != 0 {
			members := slices.Clone(g.others)
			for _, member := range g.nodes {
				members = append(members, member.name)
			}
			config["proxies"] = members
		} else if len(g.nodes) != 0 {
			var use []any
			for index, source := range c.sources {
				if slices.ContainsFunc(g.nodes, func(n *node) bool { return n.source == index }) {
					use = append(use, providerName(source))
				}
			}
			config["use"] = use
			if len(g.nodes) != len(c.pool) {
				config["filter"] = exactFilter(g.nodes)
			}
		}
		if g.empty() {
			config["proxies"] = []any{compatible}
		}
		if g.warp == controlpb.WarpMembership_WARP_MEMBERSHIP_MEMBER {
			members, _ := config["proxies"].([]string)
			if len(members) == 0 {
				// The core puts a provider's nodes after the members it is given.
				config["default-selected"] = g.nodes[0].name
			}
			config["proxies"] = append(slices.Clone(members), c.plan.builtinName("warp"))
		}
		if g.plan.Hidden {
			config["hidden"] = true
		}
		c.applyOptions(config, g.plan)
		configs = append(configs, config)
		composed := &controlpb.ComposedGroup{
			Id:        g.id,
			Name:      g.name,
			Kind:      g.kind,
			Region:    g.region,
			NodeCount: uint32(len(g.nodes)),
			Warp:      g.warp,
		}
		report.Groups = append(report.Groups, composed)
	}
	return configs
}

func (c *composer) applyOptions(config map[string]any, planned *PlanGroup) {
	options := planned.Options
	if planned.Type == "select" {
		if url := cmp.Or(options.URL, c.plan.TestURL); url != "" {
			config["url"] = url
		}
	}
	if planned.Type == "url-test" || planned.Type == "fallback" || planned.Type == "load-balance" {
		s := c.urlTest
		if url := cmp.Or(options.URL, s.GetUrl(), c.plan.TestURL); url != "" {
			config["url"] = url
		}
		if interval := cmp.Or(options.Interval, int(s.GetInterval())); interval > 0 {
			config["interval"] = interval
		}
		if timeout := cmp.Or(options.Timeout, int(s.GetTimeoutMs())); timeout > 0 {
			config["timeout"] = timeout
		}
		if planned.Type == "url-test" {
			if options.Tolerance != nil {
				config["tolerance"] = *options.Tolerance
			} else if s != nil {
				config["tolerance"] = int(s.GetTolerance())
			}
		}
	}
	if options.Lazy != nil {
		config["lazy"] = *options.Lazy
	}
	if options.Strategy != "" && planned.Type == "load-balance" {
		config["strategy"] = options.Strategy
	}
}

// target is the outbound of a rule's target: REJECT for one that is missing, none for an exit that is off.
func (c *composer) target(entryID, target string, report *controlpb.CompositionReport) string {
	if slices.Contains(outbounds, target) {
		return target
	}
	missing := func(reason, instead string) string {
		report.Warnings = append(report.Warnings, &controlpb.CompositionWarning{
			EntryId: entryID,
			Reason:  reason,
			Target:  target,
		})
		return instead
	}
	if target == EgressWarp {
		if !c.share && c.warp == nil {
			return missing(ReasonEgressUnavailable, "")
		}
		return c.plan.builtinName("warp")
	}
	if target == EgressVpnGate {
		switch {
		case c.share:
		case len(c.vpnGate) == 0 && c.plan.Egress.VpnGate.Via != "":
			// It is on, and its servers are listed only once the tunnel is up.
			return missing(ReasonEgressUnavailable, "REJECT")
		case len(c.vpnGate) == 0:
			return missing(ReasonEgressUnavailable, "")
		default:
			c.vpnGateUsed = true
		}
		return c.plan.builtinName("vpngate")
	}
	if strings.HasPrefix(target, meshPrefix) {
		n, ok := c.meshByID[target]
		if !ok {
			return missing(ReasonMeshMissing, "REJECT")
		}
		return n.name
	}
	g, ok := c.byID[target]
	reason := ""
	switch {
	case !ok && strings.HasPrefix(target, regionPrefix):
		reason = ReasonRegionEmpty
	case !ok, g.empty():
		reason = ReasonGroupEmpty
	}
	if reason == "" {
		return g.name
	}
	report.Warnings = append(report.Warnings, &controlpb.CompositionWarning{
		EntryId: entryID,
		Reason:  reason,
		Target:  target,
	})
	return c.byID[GroupProxy].name
}

func (c *composer) rules(result *Result) []any {
	var rules []any
	add := func(entryID, kind, payload, target, line string) {
		rules = append(rules, line)
		result.Lines = append(result.Lines, line)
		result.Report.Rules = append(result.Report.Rules, &controlpb.Rule{
			Type:    kind,
			Payload: payload,
			Proxy:   target,
			EntryId: entryID,
		})
	}
	for i := range c.plan.Rules {
		entry := &c.plan.Rules[i]
		if !entry.enabled() {
			continue
		}
		target := c.target(entry.ID, entry.Target, result.Report)
		if target == "" {
			continue
		}
		for _, item := range entry.Items {
			add(entry.ID, item.Type, item.Value, target, item.line(target))
		}
	}
	fallback := c.target(FallbackEntry, c.plan.Fallback, result.Report)
	if fallback == "" {
		fallback = c.target(FallbackEntry, GroupProxy, result.Report)
	}
	add(FallbackEntry, "MATCH", "", fallback, "MATCH,"+fallback)
	return rules
}
