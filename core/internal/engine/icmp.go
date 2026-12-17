package engine

import (
	"context"
	"net"
	"net/netip"

	"github.com/metacubex/mihomo/component/dialer"
	"github.com/metacubex/mihomo/component/resolver"
	C "github.com/metacubex/mihomo/constant"
)

func dialICMP(ctx context.Context, node C.Proxy) uint32 {
	host, _, err := net.SplitHostPort(node.Addr())
	if err != nil {
		return 0
	}
	ips, err := resolver.LookupIPWithResolver(ctx, host, resolver.ProxyServerHostResolver.Load())
	if err != nil || len(ips) == 0 {
		return 0
	}
	info := node.ProxyInfo()
	ip := ips[0].Unmap()
	return echo(ctx, ip, probeInterface(ip, info.Interface), info.RoutingMark)
}

func probeInterface(ip netip.Addr, name string) string {
	if ip.IsLoopback() {
		return ""
	}
	if name == "" {
		name = dialer.DefaultInterface.Load()
	}
	if name == "" {
		if finder := dialer.DefaultInterfaceFinder.Load(); finder != nil {
			name = finder.FindInterfaceName(ip)
		}
	}
	return name
}
