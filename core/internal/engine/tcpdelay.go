package engine

import (
	"context"
	"net"
	"sync"
	"time"

	"github.com/metacubex/mihomo/component/dialer"
	"github.com/metacubex/mihomo/component/resolver"
	C "github.com/metacubex/mihomo/constant"
	"github.com/openweir/app-native/core/internal/controlpb"
)

const (
	probeConcurrency = 8
	maxGroupNesting  = 8
)

var tcpTypes = map[C.AdapterType]bool{
	C.Shadowsocks:  true,
	C.ShadowsocksR: true,
	C.Snell:        true,
	C.Socks5:       true,
	C.Http:         true,
	C.Vmess:        true,
	C.Vless:        true,
	C.Trojan:       true,
	C.Ssh:          true,
	C.AnyTLS:       true,
	C.Sudoku:       true,
}

type probeKey struct {
	name string
	test controlpb.DelayTest
}
type probeResult struct {
	at    time.Time
	addr  string
	delay uint32
}

func tcpNode(proxy C.Proxy) (C.Proxy, bool) {
	for range maxGroupNesting {
		group, ok := groupOf(proxy)
		if !ok {
			return proxy, tcpTypes[proxy.Type()] && proxy.Addr() != "" && proxy.ProxyInfo().DialerProxy == ""
		}
		now := group.Now()
		proxy = nil
		for _, member := range group.Proxies() {
			if member.Name() == now {
				proxy = member
				break
			}
		}
		if proxy == nil {
			return nil, false
		}
	}
	return nil, false
}

func (e *Engine) clearProbeResults() {
	e.probeMu.Lock()
	e.probeResults = nil
	e.probeMu.Unlock()
}

func (e *Engine) recordProbe(node C.Proxy, test controlpb.DelayTest, delay uint32) {
	e.probeMu.Lock()
	defer e.probeMu.Unlock()
	if e.probeResults == nil {
		e.probeResults = make(map[probeKey]probeResult)
	}
	e.probeResults[probeKey{node.Name(), test}] = probeResult{time.Now(), node.Addr(), delay}
}

func (e *Engine) probe(node C.Proxy, test controlpb.DelayTest) (probeResult, bool) {
	e.probeMu.Lock()
	result, ok := e.probeResults[probeKey{node.Name(), test}]
	e.probeMu.Unlock()
	return result, ok && result.addr == node.Addr()
}

func (e *Engine) probeNode(ctx context.Context, node C.Proxy, test controlpb.DelayTest) uint32 {
	var delay uint32
	if test == controlpb.DelayTest_DELAY_TEST_ICMP {
		delay = dialICMP(ctx, node)
	} else {
		delay = dialTCP(ctx, node)
	}
	e.recordProbe(node, test, delay)
	return delay
}

func (e *Engine) testNodes(ctx context.Context, groups []C.Proxy, test controlpb.DelayTest) {
	seen := map[string]bool{}
	var nodes []C.Proxy
	for _, proxy := range groups {
		group, _ := groupOf(proxy)
		for _, member := range group.Proxies() {
			if node, ok := tcpNode(member); ok && !seen[node.Name()] {
				seen[node.Name()] = true
				nodes = append(nodes, node)
			}
		}
	}
	slots := make(chan struct{}, probeConcurrency)
	var wg sync.WaitGroup
	for _, node := range nodes {
		select {
		case slots <- struct{}{}:
		case <-ctx.Done():
		}
		if ctx.Err() != nil {
			break
		}
		wg.Go(func() {
			defer func() { <-slots }()
			e.probeNode(ctx, node, test)
		})
	}
	wg.Wait()
}

func dialTCP(ctx context.Context, node C.Proxy) uint32 {
	addr := node.Addr()
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return 0
	}
	if _, err := resolver.LookupIPWithResolver(ctx, host, resolver.ProxyServerHostResolver.Load()); err != nil {
		return 0
	}
	info := node.ProxyInfo()
	var options []dialer.Option
	if info.Interface != "" {
		options = append(options, dialer.WithInterface(info.Interface))
	}
	if info.RoutingMark != 0 {
		options = append(options, dialer.WithRoutingMark(info.RoutingMark))
	}
	start := time.Now()
	conn, err := dialer.DialContext(ctx, "tcp", addr, options...)
	if err != nil {
		return 0
	}
	elapsed := time.Since(start)
	_ = conn.Close()
	return uint32(max(elapsed.Milliseconds(), 1))
}
