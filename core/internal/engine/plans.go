package engine

import (
	"context"
	"fmt"
	"net/netip"
	"slices"
	"strings"

	"github.com/metacubex/mihomo/component/resolver"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/listener"
	T "github.com/metacubex/mihomo/tunnel"

	"github.com/openweir/app-native/core/internal/admission"
	"github.com/openweir/app-native/core/internal/compose"
	"github.com/openweir/app-native/core/internal/controlpb"
)

func (e *Engine) InspectSource(source []byte, infoFilter string) (*controlpb.InspectSourceResponse, error) {
	e.template.Refresh()
	inspection, err := compose.Inspect(source, infoFilter, e.template.Client())
	if err != nil {
		return nil, invalidConfig(err)
	}
	return inspection, nil
}

func (e *Engine) PreviewGroup(composition compose.Composition, groupID string) (*controlpb.PreviewGroupResponse, error) {
	preview, err := compose.Preview(composition, groupID)
	if err != nil {
		return nil, invalidConfig(err)
	}
	return preview, nil
}

func (e *Engine) ConvertToPlan(source []byte, options compose.Conversion) (*controlpb.ConvertToPlanResponse, error) {
	options.Categories = e.categories()
	options.Template = e.template.Client()
	converted, err := compose.Convert(source, options)
	if err != nil {
		return nil, invalidConfig(err)
	}
	return converted, nil
}

func (e *Engine) ExportPlan(profile admission.Profile, format controlpb.ExportFormat) ([]byte, error) {
	if profile.Composition == nil {
		return nil, fmt.Errorf("%w: export_plan needs a composition", ErrInvalidArgument)
	}
	switch format {
	case controlpb.ExportFormat_EXPORT_FORMAT_UNSPECIFIED, controlpb.ExportFormat_EXPORT_FORMAT_SHARE:
		exported, err := compose.Export(*profile.Composition)
		if err != nil {
			return nil, invalidConfig(err)
		}
		return exported, nil
	case controlpb.ExportFormat_EXPORT_FORMAT_GENERATED:
		if e.tunMode == admission.TunNone {
			profile.Options.TUN = false
		}
		admitted, err := e.draft(profile)
		if err != nil {
			return nil, err
		}
		reduceNodes(admitted.doc)
		generated, err := compose.MarshalOrdered(admitted.doc)
		if err != nil {
			return nil, invalidConfig(err)
		}
		return generated, nil
	}
	return nil, fmt.Errorf("%w: unknown export format %v", ErrInvalidArgument, format)
}

var shownNodeKeys = []string{"name", "type", "server", "port"}

func reduceNodes(doc map[string]any) {
	reduce := func(raw any) {
		items, _ := raw.([]any)
		for i, item := range items {
			node, ok := item.(map[string]any)
			if !ok {
				continue
			}
			shown := map[string]any{}
			for _, key := range shownNodeKeys {
				if value, ok := node[key]; ok {
					shown[key] = value
				}
			}
			items[i] = shown
		}
	}
	reduce(doc["proxies"])
	providers, _ := doc["proxy-providers"].(map[string]any)
	for _, raw := range providers {
		if provider, ok := raw.(map[string]any); ok {
			reduce(provider["payload"])
		}
	}
}

func (e *Engine) draft(profile admission.Profile) (*admittedConfig, error) {
	e.lifecycle.Lock()
	defer e.lifecycle.Unlock()
	if err := e.checkOpen(); err != nil {
		return nil, err
	}
	return e.admit(profile)
}

type MatchRequest struct {
	Draft *admission.Profile
	Host  string
	Port  uint16
	UDP   bool
}

func (e *Engine) MatchRule(request MatchRequest) (*controlpb.MatchRuleResponse, error) {
	host := strings.TrimSuffix(strings.ToLower(strings.TrimSpace(request.Host)), ".")
	if host == "" || strings.ContainsAny(host, " /,") {
		return nil, fmt.Errorf("%w: %q is neither a domain nor an IP address", ErrInvalidArgument, request.Host)
	}
	var (
		rules   []C.Rule
		proxies map[string]C.Proxy
		entries *ruleEntries
	)
	if request.Draft == nil {
		e.lifecycle.RLock()
		defer e.lifecycle.RUnlock()
		if !e.running() {
			return nil, ErrNotRunning
		}
		rules, proxies, entries = T.Rules(), T.Proxies(), e.ruleEntries()
	} else {
		admitted, err := e.draft(*request.Draft)
		if err != nil {
			return nil, err
		}
		rules, proxies, entries = admitted.cfg.Rules, admitted.cfg.Proxies, admitted.entries
		e.lifecycle.RLock()
		defer e.lifecycle.RUnlock()
	}
	metadata := &C.Metadata{NetWork: C.TCP, Type: C.HTTPS, DstPort: request.Port}
	if request.UDP {
		metadata.NetWork = C.UDP
	}
	if listener.GetTunConf().Enable {
		metadata.Type = C.TUN
	}
	if ip, err := netip.ParseAddr(host); err == nil {
		metadata.DstIP = ip.Unmap()
	} else {
		metadata.Host = host
	}
	out := &controlpb.MatchRuleResponse{}
	index, rule := matchRules(rules, proxies, metadata, out)
	if rule == nil {
		out.Chain = []string{"DIRECT"}
		return out, nil
	}
	out.Matched = true
	out.Index = uint32(index)
	out.Rule = &controlpb.Rule{
		Type:    ruleKeyword(rule.RuleType().String()),
		Payload: rule.Payload(),
		Proxy:   rule.Adapter(),
		EntryId: entries.index(index),
	}
	out.Chain = e.chain(rule.Adapter(), metadata)
	return out, nil
}

func matchRules(rules []C.Rule, proxies map[string]C.Proxy, metadata *C.Metadata, out *controlpb.MatchRuleResponse) (int, C.Rule) {
	resolved := false
	if node, ok := resolver.DefaultHosts.Load().Search(metadata.Host, false); ok {
		metadata.DstIP, _ = node.RandIP()
		resolved = true
	}
	helper := C.RuleMatchHelper{
		ResolveIP: func() {
			if resolved || metadata.Host == "" || metadata.Resolved() {
				return
			}
			resolved = true
			ctx, cancel := context.WithTimeout(context.Background(), resolver.DefaultDNSTimeout)
			defer cancel()
			if ip, err := resolver.ResolveIP(ctx, metadata.Host); err == nil {
				metadata.DstIP = ip
				out.ResolvedIp = ip.String()
			}
		},
		CheckPassRule: func(name string) bool {
			for proxy := proxies[name]; proxy != nil; proxy = proxy.Unwrap(metadata, false) {
				if proxy.Type() == C.PassRule {
					return true
				}
			}
			return false
		},
	}
next:
	for i, rule := range rules {
		matched, name := rule.Match(metadata, helper)
		if !matched {
			continue
		}
		adapter, ok := proxies[name]
		if !ok {
			continue
		}
		for proxy := adapter; proxy != nil; proxy = proxy.Unwrap(metadata, false) {
			if proxy.Type() == C.Pass {
				continue next
			}
		}
		if metadata.NetWork == C.UDP && !adapter.SupportUDP() {
			continue
		}
		return i, rule
	}
	return 0, nil
}

func (e *Engine) chain(target string, metadata *C.Metadata) []string {
	proxy, ok := T.Proxies()[target]
	if !ok || !e.running() && !slices.Contains([]string{"DIRECT", "REJECT", "REJECT-DROP"}, target) {
		return []string{target}
	}
	var chain []string
	for ; proxy != nil; proxy = proxy.Unwrap(metadata, false) {
		chain = append(chain, proxy.Name())
	}
	slices.Reverse(chain)
	return chain
}
