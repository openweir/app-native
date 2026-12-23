package engine

import (
	"fmt"
	"net/netip"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync/atomic"
	"time"

	"github.com/metacubex/mihomo/common/orderedmap"
	geo "github.com/metacubex/mihomo/component/geodata"
	"github.com/metacubex/mihomo/component/mmdb"
	"github.com/metacubex/mihomo/config"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/dns"
	"github.com/metacubex/mihomo/log"

	"github.com/openweir/app-native/core/internal/geodata"
)

type geoFile struct {
	name, remote, path string
	modified           time.Time
}

var geoClause = regexp.MustCompile(`(?i)(?:^|\()\s*(?:SRC-)?(GEOSITE|GEOIP|IP-ASN)\s*[,:]\s*([^,():]*)`)

type geoFiles map[string]geoFile

func (files geoFiles) need(kind string, dat bool) bool {
	if file, ok := files[kind]; ok {
		return file.modified.IsZero()
	}
	var file geoFile
	switch kind {
	case "GEOSITE":
		file = geoFile{name: "GeoSite.dat", remote: "geosite.dat", path: C.Path.GeoSite()}
	case "GEOIP":
		if dat {
			file = geoFile{name: "GeoIP.dat", remote: "geoip.dat", path: C.Path.GeoIP()}
		} else {
			file = geoFile{name: "geoip.metadb", remote: "geoip.metadb", path: C.Path.MMDB()}
		}
	case "IP-ASN":
		file = geoFile{name: "ASN.mmdb", remote: "GeoLite2-ASN.mmdb", path: C.Path.ASN()}
	}
	if info, err := os.Stat(file.path); err == nil && info.Mode().IsRegular() && info.Size() > 0 && info.Size() <= geodata.MaxBytes {
		file.modified = info.ModTime()
	}
	files[kind] = file
	return file.modified.IsZero()
}

type geoDomains struct {
	matchers atomic.Pointer[[]C.DomainMatcher]
}

func (d *geoDomains) MatchDomain(domain string) bool {
	if list := d.matchers.Load(); list != nil {
		for _, matcher := range *list {
			if matcher.MatchDomain(domain) {
				return true
			}
		}
	}
	return false
}

type geoIPFilter struct {
	matcher atomic.Pointer[C.IpMatcher]
}

func (f *geoIPFilter) MatchIp(ip netip.Addr) bool {
	m := f.matcher.Load()
	return m != nil && (*m).MatchIp(ip)
}

type geoFakeRule struct {
	C.Rule
	active atomic.Pointer[C.Rule]
}

func (r *geoFakeRule) Match(m *C.Metadata, helper C.RuleMatchHelper) (bool, string) {
	if rule := r.active.Load(); rule != nil {
		return (*rule).Match(m, helper)
	}
	return false, ""
}

type geoPolicies map[int]*geoDomains

func (slots geoPolicies) bind(policies []dns.Policy) {
	for i, slot := range slots {
		policies[i].Domain = ""
		policies[i].Matcher = slot
	}
}

func (slots geoPolicies) publish(policies []dns.Policy) {
	for i, slot := range slots {
		slot.matchers.Store(&[]C.DomainMatcher{policies[i].Matcher})
	}
}

type geoActivation struct {
	full, rules, sniffer    bool
	policy, proxyPolicy     geoPolicies
	filter, fallbackDomains *geoDomains
	fallbackIP              *geoIPFilter
	fakeRules               map[int]*geoFakeRule
}

func (a geoActivation) bind(dns *config.DNS) {
	a.policy.bind(dns.NameServerPolicy)
	a.proxyPolicy.bind(dns.ProxyServerPolicy)
	for i, slot := range a.fakeRules {
		slot.Rule = dns.FakeIPSkipper.Rules[i]
		dns.FakeIPSkipper.Rules[i] = slot
	}
	if a.filter != nil {
		host := dns.FakeIPSkipper.Host
		a.filter.matchers.Store(&host)
		dns.FakeIPSkipper.Host = []C.DomainMatcher{a.filter}
	}
	if a.fallbackIP != nil {
		dns.FallbackIPFilter = slices.Insert(dns.FallbackIPFilter, 0, C.IpMatcher(a.fallbackIP))
	}
	if a.fallbackDomains != nil {
		domains := dns.FallbackDomainFilter
		a.fallbackDomains.matchers.Store(&domains)
		dns.FallbackDomainFilter = []C.DomainMatcher{a.fallbackDomains}
	}
}

func (a geoActivation) publish(dns *config.DNS) bool {
	if a.filter == nil && a.fallbackIP == nil && a.fallbackDomains == nil && len(a.policy)+len(a.proxyPolicy)+len(a.fakeRules) == 0 {
		return false
	}
	a.policy.publish(dns.NameServerPolicy)
	a.proxyPolicy.publish(dns.ProxyServerPolicy)
	for i, slot := range a.fakeRules {
		slot.active.Store(&dns.FakeIPSkipper.Rules[i])
	}
	if a.filter != nil {
		host := dns.FakeIPSkipper.Host
		a.filter.matchers.Store(&host)
	}
	if a.fallbackIP != nil {
		a.fallbackIP.matcher.Store(&dns.FallbackIPFilter[0])
	}
	if a.fallbackDomains != nil {
		domains := dns.FallbackDomainFilter
		a.fallbackDomains.matchers.Store(&domains)
	}
	return true
}

func (a *geoActivation) deferPolicies(policy *orderedmap.OrderedMap[string, any], missing func(string) bool) geoPolicies {
	if policy == nil {
		return nil
	}
	slots := make(geoPolicies)
	index := 0
	for pair := policy.Oldest(); pair != nil; {
		next := pair.Next()
		key := strings.ToLower(pair.Key)
		site := strings.HasPrefix(key, "geosite:")
		ruleSet := strings.HasPrefix(key, "rule-set:")
		if a.rules && ruleSet {
			a.full = true
		}
		// Mirror parseNameServerPolicy's expansion of comma-separated categories.
		if site || ruleSet {
			key = strings.Split(key, ":")[1]
		}
		count := 1 + strings.Count(key, ",")
		if site && missing("GEOSITE") {
			for i := range count {
				slot := index + i
				slots[slot] = &geoDomains{}
				name := fmt.Sprintf("pending-%d.invalid", slot)
				for {
					if _, exists := policy.Get(name); !exists {
						break
					}
					name = "x." + name
				}
				policy.Set(name, pair.Value)
				policy.MoveBefore(name, pair.Key)
			}
			policy.Delete(pair.Key)
		}
		index += count
		pair = next
	}
	return slots
}

func (files geoFiles) deferGeo(raw *config.RawConfig) geoActivation {
	var activation geoActivation
	raw.GeoAutoUpdate = false
	missing := func(kind string) bool { return files.need(kind, raw.GeodataMode) }
	deferRule := func(line string) bool {
		keyword, _, _ := strings.Cut(line, ",")
		switch strings.ToUpper(strings.TrimSpace(keyword)) {
		case "AND", "OR", "NOT", "SUB-RULE":
		default:
			line, _, _ = strings.Cut(line, "(")
		}
		skip := false
		for _, clause := range geoClause.FindAllStringSubmatch(line, -1) {
			kind := strings.ToUpper(clause[1])
			if kind == "GEOIP" && strings.EqualFold(strings.TrimSpace(clause[2]), "lan") && !strings.Contains(strings.ToLower(line), "geoip:lan,") {
				continue
			}
			if missing(kind) {
				skip = true
			}
		}
		return skip
	}
	deferRoute := func(line string) bool {
		skip := deferRule(line)
		activation.rules = activation.rules || skip
		return skip
	}
	raw.Rule = slices.DeleteFunc(raw.Rule, deferRoute)
	for name, lines := range raw.SubRules {
		raw.SubRules[name] = slices.DeleteFunc(lines, deferRoute)
	}
	deferRuntime := func(line string) bool {
		// DNS and sniffer rule sets read the live provider map outside the routing lock.
		if activation.rules && strings.Contains(strings.ToLower(line), "rule-set") {
			activation.full = true
		}
		return deferRule(line)
	}
	for _, provider := range raw.RuleProvider {
		if provider["behavior"] == "classical" {
			if lines, ok := provider["payload"].([]any); ok {
				provider["payload"] = slices.DeleteFunc(lines, func(value any) bool {
					line, _ := value.(string)
					skip := deferRuntime(line)
					activation.full = activation.full || skip
					return skip
				})
			}
		}
	}
	dns := &raw.DNS
	if dns.EnhancedMode == C.DNSFakeIP {
		if dns.FakeIPFilterMode == C.FilterRule {
			for i, line := range dns.FakeIPFilter {
				if deferRuntime(line) {
					if activation.fakeRules == nil {
						activation.fakeRules = make(map[int]*geoFakeRule)
					}
					activation.fakeRules[i] = &geoFakeRule{}
					dns.FakeIPFilter[i] = "MATCH,fake-ip"
				}
			}
		} else {
			before := len(dns.FakeIPFilter)
			dns.FakeIPFilter = slices.DeleteFunc(dns.FakeIPFilter, deferRuntime)
			if len(dns.FakeIPFilter) != before {
				activation.filter = &geoDomains{}
			}
			dns.FakeIPFilter = knownSites(dns.FakeIPFilter)
		}
	}
	activation.policy = activation.deferPolicies(dns.NameServerPolicy, missing)
	activation.proxyPolicy = activation.deferPolicies(dns.ProxyServerNameserverPolicy, missing)
	if len(dns.Fallback) > 0 {
		filter := &dns.FallbackFilter
		if filter.GeoIP && !strings.EqualFold(filter.GeoIPCode, "lan") && missing("GEOIP") {
			activation.fallbackIP = &geoIPFilter{}
			filter.GeoIP = false
		}
		if len(filter.GeoSite) > 0 && missing("GEOSITE") {
			activation.fallbackDomains = &geoDomains{}
			filter.GeoSite = nil
		}
	}
	sniff := &raw.Sniffer
	for _, list := range []*[]string{&sniff.ForceDomain, &sniff.SkipDomain, &sniff.SkipSrcAddress, &sniff.SkipDstAddress} {
		before := len(*list)
		*list = slices.DeleteFunc(*list, deferRuntime)
		activation.sniffer = activation.sniffer || len(*list) != before
	}
	return activation
}

// knownSites leaves out of a fake-ip-filter the categories GeoSite.dat does not have, which would refuse
// the whole configuration. A file without cn is broken, and that is for markInvalid to find.
func knownSites(filter []string) []string {
	var known []string
	for _, entry := range filter {
		if !strings.HasPrefix(strings.ToLower(entry), "geosite:") {
			known = append(known, entry)
			continue
		}
		for category := range strings.SplitSeq(strings.Split(entry, ":")[1], ",") {
			if _, err := geo.LoadGeoSiteMatcher(category); err != nil && geo.Verify(C.GeositeName) == nil {
				log.Warnln("[engine] GeoSite.dat has no category %q; leaving it out of fake-ip-filter", category)
				continue
			}
			known = append(known, "geosite:"+category)
		}
	}
	return known
}

func (files geoFiles) markInvalid() bool {
	invalid := false
	for kind, file := range files {
		if file.modified.IsZero() {
			continue
		}
		switch file.name {
		case "GeoSite.dat", "GeoIP.dat":
			data, err := os.ReadFile(file.path)
			if err == nil && validateDAT(file.name, data) == nil {
				continue
			}
		default:
			if mmdb.Verify(file.path) {
				continue
			}
		}
		file.modified = time.Time{}
		files[kind] = file
		invalid = true
	}
	return invalid
}
