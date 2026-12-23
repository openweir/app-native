package compose

import (
	"cmp"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/openweir/app-native/core/internal/controlpb"
	"github.com/openweir/app-native/core/internal/warp"
)

var warpDNS = []any{"1.1.1.1", "2606:4700:4700::1111"}

// offerWarp makes the WARP exit a member of every select group but the regions' and those its own
// connection may run through. The groups that pick by themselves keep to the nodes.
func (c *composer) offerWarp() {
	if c.warp == nil {
		return
	}
	via := c.via(EgressWarp, c.plan.Egress.Warp.Via, GroupAuto, &c.warnings)
	if c.warpExit, c.warpErr = c.warpOutbound(via.name); c.warpErr != nil {
		c.warnings = append(c.warnings, &controlpb.CompositionWarning{EntryId: EgressWarp, Reason: ReasonEgressUnavailable})
		return
	}
	loops := c.reachable(via)
	for _, g := range c.groups {
		switch {
		case g.plan.Type != "select", g.kind == controlpb.GroupKind_GROUP_KIND_REGION, g.empty():
		case loops[g]:
			g.warp = controlpb.WarpMembership_WARP_MEMBERSHIP_LOOP
		default:
			g.warp = controlpb.WarpMembership_WARP_MEMBERSHIP_MEMBER
		}
	}
}

// reachable is a group and every group its traffic may go on to, as a member or as what a node dials through.
func (c *composer) reachable(from *group) map[*group]bool {
	nodes := make(map[string]*node, len(c.pool))
	for _, n := range c.pool {
		nodes[n.name] = n
	}
	dialer := func(n *node) string {
		for range c.pool {
			name, _ := n.mapping["dialer-proxy"].(string)
			next := nodes[name]
			if next == nil {
				return name
			}
			n = next
		}
		return ""
	}
	seen := map[*group]bool{from: true}
	for queue := []*group{from}; len(queue) != 0; queue = queue[1:] {
		next := slices.Clone(queue[0].others)
		for _, n := range queue[0].nodes {
			next = append(next, dialer(n))
		}
		for _, g := range c.groups {
			if !seen[g] && slices.Contains(next, g.name) {
				seen[g] = true
				queue = append(queue, g)
			}
		}
	}
	return seen
}

func (c *composer) warpOutbound(via string) (map[string]any, error) {
	account := c.warp
	server, port, err := warp.SplitEndpoint(account.GetEndpoint())
	if err != nil {
		return nil, err
	}
	switch {
	case account.GetPrivateKey() == "" || account.GetPeerPublicKey() == "":
		return nil, errors.New("the device has no keys")
	case account.GetAddressV4() == "" && account.GetAddressV6() == "":
		return nil, errors.New("the device has no addresses")
	}
	outbound := map[string]any{
		"name":               c.plan.builtinName("warp"),
		"type":               "masque",
		"server":             server,
		"port":               port,
		"private-key":        account.GetPrivateKey(),
		"public-key":         account.GetPeerPublicKey(),
		"mtu":                1280,
		"udp":                true,
		"remote-dns-resolve": true,
		"dns":                warpDNS,
		"dialer-proxy":       via,
	}
	if v4 := account.GetAddressV4(); v4 != "" {
		outbound["ip"] = v4
	}
	if v6 := account.GetAddressV6(); v6 != "" {
		outbound["ipv6"] = v6
	}
	switch account.GetProtocol() {
	case controlpb.WarpProtocol_WARP_PROTOCOL_UNSPECIFIED, controlpb.WarpProtocol_WARP_PROTOCOL_MASQUE_H2:
		outbound["network"] = "h2"
	case controlpb.WarpProtocol_WARP_PROTOCOL_MASQUE_H3:
	case controlpb.WarpProtocol_WARP_PROTOCOL_WIREGUARD:
		outbound["type"] = "wireguard"
		if clientID := account.GetClientId(); clientID != "" {
			reserved, err := warp.Reserved(clientID)
			if err != nil {
				return nil, err
			}
			outbound["reserved"] = []any{reserved[0], reserved[1], reserved[2]}
		}
	default:
		return nil, errors.New("unknown protocol " + account.GetProtocol().String())
	}
	return outbound, nil
}

// via is the group an exit connects through: the plan's, else the exit's usual one.
func (c *composer) via(exit, id, usual string, warnings *[]*controlpb.CompositionWarning) *group {
	id = cmp.Or(id, usual)
	if g, ok := c.byID[id]; ok && !g.empty() {
		return g
	}
	*warnings = append(*warnings, &controlpb.CompositionWarning{
		EntryId: exit,
		Reason:  ReasonViaEmpty,
		Target:  id,
	})
	if g := c.byID[usual]; !g.empty() {
		return g
	}
	return c.byID[GroupProxy]
}

var vpnGateDNS = []any{"1.1.1.1", "8.8.8.8"}

const (
	vpnGateInterval         = 120
	vpnGateTimeout          = 5000
	vpnGateMaxFailedTimes   = 2
	vpnGateHandshakeTimeout = 15
	vpnGatePing             = 10
	vpnGatePingRestart      = 60
)

func vpnGateServerName(server *controlpb.VpnGateServer) string {
	return "VPN Gate " + server.GetCountry() + " " + server.GetHostName()
}

func checkVpnGate(servers []*controlpb.VpnGateServer) error {
	seen := map[string]bool{}
	for _, server := range servers {
		host := server.GetHostName()
		switch {
		case host == "" || strings.ContainsAny(host, ", \r\n") || strings.ContainsAny(server.GetCountry(), ", \r\n"):
			return fmt.Errorf("server %q has no usable name", host)
		case seen[host]:
			return fmt.Errorf("server %q appears twice", host)
		case server.GetOpenvpn() == nil:
			return fmt.Errorf("server %q has no OpenVPN options", host)
		}
		seen[host] = true
	}
	return nil
}

func (c *composer) vpnGateExit(report *controlpb.CompositionReport) ([]any, map[string]any) {
	settings := c.plan.Egress.VpnGate
	via := c.via(EgressVpnGate, settings.Via, GroupProxy, &report.Warnings).name
	outbounds := make([]any, 0, len(c.vpnGate))
	names := make([]any, 0, len(c.vpnGate))
	for _, server := range c.vpnGate {
		options := server.GetOpenvpn()
		outbound := map[string]any{
			"name":               vpnGateServerName(server),
			"type":               "openvpn",
			"server":             options.GetServer(),
			"port":               int(options.GetPort()),
			"proto":              cmp.Or(options.GetProto(), "tcp"),
			"cipher":             options.GetCipher(),
			"auth":               options.GetAuth(),
			"ca":                 options.GetCa(),
			"handshake-timeout":  vpnGateHandshakeTimeout,
			"ping":               vpnGatePing,
			"ping-restart":       vpnGatePingRestart,
			"udp":                true,
			"remote-dns-resolve": true,
			"dns":                vpnGateDNS,
			"dialer-proxy":       via,
		}
		if ciphers := options.GetDataCiphers(); len(ciphers) != 0 {
			list := make([]any, len(ciphers))
			for i, cipher := range ciphers {
				list[i] = cipher
			}
			outbound["data-ciphers"] = list
		}
		for key, value := range map[string]string{
			"comp-lzo":      options.GetCompLzo(),
			"cert":          options.GetCert(),
			"key":           options.GetKey(),
			"tls-auth":      options.GetTlsAuth(),
			"key-direction": options.GetKeyDirection(),
		} {
			if value != "" {
				outbound[key] = value
			}
		}
		outbounds = append(outbounds, outbound)
		names = append(names, outbound["name"])
	}
	group := map[string]any{
		"name":             c.plan.builtinName("vpngate"),
		"type":             "load-balance",
		"strategy":         "consistent-hashing",
		"proxies":          names,
		"max-failed-times": vpnGateMaxFailedTimes,
		"lazy":             true,
	}
	if settings.Mode == VpnGateSingle {
		group["type"] = "fallback"
		delete(group, "strategy")
	}
	c.applyOptions(group, &PlanGroup{
		Type:    group["type"].(string),
		Options: GroupOptions{Interval: vpnGateInterval, Timeout: vpnGateTimeout},
	})
	return outbounds, group
}
