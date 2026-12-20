package engine

import (
	"errors"

	"github.com/metacubex/mihomo/config"
	C "github.com/metacubex/mihomo/constant"

	"github.com/openweir/app-native/core/internal/admission"
)

type udpRule struct {
	C.Rule
	proxies map[string]C.Proxy
}

func (r *udpRule) Match(m *C.Metadata, helper C.RuleMatchHelper) (bool, string) {
	matched, name := r.Rule.Match(m, helper)
	if matched && m.NetWork == C.UDP {
		if proxy := r.proxies[name]; proxy != nil && !proxy.SupportUDP() {
			return true, "REJECT"
		}
	}
	return matched, name
}

func configureUDP(cfg *config.Config, prepared *admission.Prepared) error {
	first := ipStackRules(prepared.IPVersion)
	if prepared.UDPRules < 0 || prepared.UDPRules > len(cfg.Rules)-first {
		return errors.New("invalid UDP rule count")
	}
	end := first + prepared.UDPRules
	filters := cfg.Rules[first:end]
	for _, rule := range filters {
		if (rule.RuleType() != C.Network && rule.RuleType() != C.AND) ||
			(rule.Adapter() != "REJECT" && rule.Adapter() != "DIRECT") {
			return errors.New("invalid UDP policy rule")
		}
	}
	for _, name := range []string{"DIRECT", "GLOBAL"} {
		guard := cfg.Proxies[name].(*guardedProxy)
		guard.udpRules = filters
		guard.direct = cfg.Proxies["DIRECT"].(*guardedProxy).Proxy
		guard.rejectUnsupported = prepared.RejectUnsupportedUDP
	}
	if prepared.RejectUnsupportedUDP {
		for i := end; i < len(cfg.Rules); i++ {
			cfg.Rules[i] = &udpRule{cfg.Rules[i], cfg.Proxies}
		}
	}
	return nil
}
