package engine

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/netip"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/metacubex/mihomo/component/process"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/listener"
	"github.com/metacubex/mihomo/transport/socks5"
	"github.com/metacubex/mihomo/tunnel"
	"github.com/miekg/dns"
	"google.golang.org/protobuf/proto"

	"github.com/openweir/app-native/core/internal/admission"
	"github.com/openweir/app-native/core/internal/controlpb"
	"github.com/openweir/app-native/core/internal/cputest"
	"github.com/openweir/app-native/core/internal/frame"
	"github.com/openweir/app-native/core/internal/geodata/geodatatest"
	"github.com/openweir/app-native/core/internal/porttest"
)

type qualifyCase struct {
	Rule, Network, Host string
	Port                uint16
	Expect              string
	Traffic             bool
}

type qualifyInbound struct {
	*nodeTunnel
	name string
	seen chan<- string
}

func (s *qualifyInbound) HandleTCPConn(c net.Conn, _ *C.Metadata) {
	defer c.Close()
	var b [1]byte
	if _, err := io.ReadFull(c, b[:]); err == nil {
		s.seen <- s.name
		_, _ = c.Write(b[:])
	}
}

func (s *qualifyInbound) HandleUDPPacket(p C.UDPPacket, m *C.Metadata) {
	defer p.Drop()
	s.seen <- s.name
	_, _ = p.WriteBack(p.Data(), net.UDPAddrFromAddrPort(netip.AddrPortFrom(m.DstIP, m.DstPort)))
}

func qualifyListener(t *testing.T, name string, handler C.Tunnel) (map[string]any, func()) {
	t.Helper()
	port := porttest.Free(t)
	in, err := listener.ParseListener(map[string]any{"name": name, "type": "socks", "listen": "127.0.0.1", "port": port, "udp": true})
	if err != nil {
		t.Fatal(err)
	}
	if err := in.Listen(handler); err != nil {
		t.Fatal(err)
	}
	stop := sync.OnceFunc(func() {
		if err := in.Close(); err != nil {
			t.Error(err)
		}
	})
	t.Cleanup(stop)
	return map[string]any{"name": name, "type": "socks5", "server": "127.0.0.1", "port": port, "udp": true}, stop
}

func TestQualifyRouting(t *testing.T) {
	var fixture struct {
		Outbounds, Rules []string
		Providers        map[string]map[string]any `json:"rule_providers"`
		Cases            []qualifyCase
	}
	data, err := os.ReadFile("../../qualify/routing-cases.json")
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(data, &fixture); err != nil {
		t.Fatal(err)
	}
	for _, provider := range fixture.Providers {
		provider["type"] = "inline"
	}
	seen := make(chan string, 64)
	var nodes []any
	for _, name := range fixture.Outbounds {
		if name == "DIRECT" || name == "REJECT" {
			continue
		}
		node, _ := qualifyListener(t, name, &qualifyInbound{&nodeTunnel{}, name, seen})
		nodes = append(nodes, node)
	}
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	binary := filepath.Base(exe)
	if len(fixture.Rules) == 0 || fixture.Rules[len(fixture.Rules)-1] != "MATCH,sink-f" || len(fixture.Cases) == 0 {
		t.Fatal("incomplete routing fixture")
	}
	last := len(fixture.Rules) - 1
	fixture.Rules = append(fixture.Rules[:last], "GEOIP,cn,sink-a,no-resolve", "GEOSITE,cn,sink-b",
		"AND,((DST-PORT,8888),(PROCESS-NAME,"+binary+")),sink-c", fixture.Rules[last])
	for _, network := range []string{"tcp", "udp"} {
		fixture.Cases = append(fixture.Cases,
			qualifyCase{"GEOIP", network, netip.MustParsePrefix(geodatatest.IPs["cn"][0]).Addr().Next().String(), 443, "sink-a", true},
			qualifyCase{"GEOSITE", network, geodatatest.Sites["cn"][0], 443, "sink-b", true},
			qualifyCase{"PROCESS-NAME", network, "process.qualify.test", 8888, "sink-c", true})
	}
	for _, tc := range fixture.Cases {
		if tc.Traffic && tc.Network == "tcp" {
			switch tc.Rule {
			case "DOMAIN-KEYWORD", "DOMAIN-REGEX", "OR", "NOT", "RULE-SET ipcidr", "IP-CIDR6":
				tc.Network = "udp"
				fixture.Cases = append(fixture.Cases, tc)
			}
		}
	}
	directTCP := target(t).Listener.Addr().String()
	directUDP := udpEcho(t)
	fixture.Cases = append(fixture.Cases,
		qualifyCase{"DIRECT", "tcp", "x.direct.qualify.test", netip.MustParseAddrPort(directTCP).Port(), "DIRECT", true},
		qualifyCase{"DIRECT", "udp", "x.direct.qualify.test", directUDP.Port(), "DIRECT", true})
	hosts := map[string]string{}
	for _, tc := range fixture.Cases {
		if net.ParseIP(tc.Host) == nil {
			hosts[tc.Host] = "127.0.0.1"
		}
	}
	port := porttest.Free(t)
	engine := openEngine(t, admission.TunNone)
	profile := qualifyProfile(t, port, map[string]any{
		"proxies": nodes, "rule-providers": fixture.Providers, "rules": fixture.Rules, "hosts": hosts,
		"geodata-mode": true, "find-process-mode": "strict", "ipv6": true,
	})
	if _, err := engine.Start(profile); err != nil {
		t.Fatal(err)
	}
	for _, tc := range fixture.Cases {
		t.Run(tc.Rule+"/"+tc.Network+"/"+tc.Host, func(t *testing.T) {
			m := &C.Metadata{NetWork: C.TCP, DstPort: tc.Port, Process: binary}
			if tc.Network == "udp" {
				m.NetWork = C.UDP
			}
			if ip, err := netip.ParseAddr(tc.Host); err == nil {
				m.DstIP = ip
			} else {
				m.Host = tc.Host
			}
			_, rule := matchRules(tunnel.Rules(), tunnel.Proxies(), m, &controlpb.MatchRuleResponse{})
			if rule == nil {
				t.Fatal("no matching rule")
			}
			if got := rule.Adapter(); got != tc.Expect {
				t.Fatalf("matched %q, want %q", got, tc.Expect)
			}
			if !tc.Traffic {
				return
			}
			address := net.JoinHostPort(tc.Host, strconv.Itoa(int(tc.Port)))
			checkProcess := func(addr net.Addr) {
				if tc.Rule != "PROCESS-NAME" {
					return
				}
				ap := netip.MustParseAddrPort(addr.String())
				_, path, err := process.FindProcessName(tc.Network, ap.Addr(), int(ap.Port()))
				if err != nil || path == "" {
					t.Skipf("process lookup unavailable for %s: %v", addr, err)
				}
				if filepath.Base(path) != binary {
					t.Fatalf("process %q, want %q", path, binary)
				}
			}
			if tc.Network == "udp" {
				a := associate(t, port)
				checkProcess(a.conn.LocalAddr())
				if err := a.exchange(address, 64, 1); err != nil {
					t.Fatal(err)
				}
			} else if tc.Expect == "DIRECT" {
				qualifyFirstByte(t, port, address)
			} else {
				c := qualifyConnect(t, port, address, checkProcess)
				_, err := c.Write([]byte{'x'})
				if err != nil && tc.Expect != "REJECT" {
					t.Fatal(err)
				}
				var b [1]byte
				n, err := c.Read(b[:])
				if tc.Expect == "REJECT" {
					if n != 0 || err == nil || isTimeout(err) {
						t.Fatalf("rejected read = %d, %v", n, err)
					}
					select {
					case name := <-seen:
						t.Errorf("rejected traffic reached %s", name)
					default:
					}
					return
				}
				if err != nil || b[0] != 'x' {
					t.Fatalf("echo = %q, %v", b, err)
				}
			}
			if tc.Expect == "DIRECT" {
				select {
				case name := <-seen:
					t.Errorf("direct traffic reached %s", name)
				default:
				}
				return
			}
			select {
			case name := <-seen:
				if name != tc.Expect {
					t.Errorf("received by %s, want %s", name, tc.Expect)
				}
			case <-time.After(time.Second):
				t.Fatal("no sink received traffic")
			}
		})
	}
}

func qualifyConnect(t *testing.T, port int, dest string, check func(net.Addr)) net.Conn {
	t.Helper()
	c, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), time.Second)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { c.Close() })
	_ = c.SetDeadline(time.Now().Add(3 * time.Second))
	if check != nil {
		check(c.LocalAddr())
	}
	if _, err := socks5.ClientHandshake(c, socks5.ParseAddr(dest), socks5.CmdConnect, nil); err != nil {
		t.Fatal(err)
	}
	return c
}

func qualifyDNS(t *testing.T, count *atomic.Int64, octet byte) string {
	t.Helper()
	pc, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	server := &dns.Server{PacketConn: pc, Handler: dns.HandlerFunc(func(w dns.ResponseWriter, r *dns.Msg) {
		count.Add(1)
		reply := new(dns.Msg).SetReply(r)
		q := r.Question[0]
		if q.Qtype == dns.TypeA {
			reply.Answer = []dns.RR{&dns.A{Hdr: dns.RR_Header{Name: q.Name, Rrtype: q.Qtype, Class: dns.ClassINET, Ttl: 60}, A: net.IPv4(127, 0, 0, octet)}}
		}
		_ = w.WriteMsg(reply)
	})}
	ready := make(chan struct{})
	server.NotifyStartedFunc = func() { close(ready) }
	done := make(chan error, 1)
	go func() { done <- server.ActivateAndServe() }()
	select {
	case <-ready:
	case err := <-done:
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = server.Shutdown()
		if err := <-done; err != nil {
			t.Error(err)
		}
	})
	return pc.LocalAddr().String()
}

func TestQualifyDNS(t *testing.T) {
	t.Setenv("SKIP_SYSTEM_IPV6_CHECK", "true")
	for _, ipv6 := range []bool{false, true} {
		t.Run(fmt.Sprintf("ipv6=%t", ipv6), func(t *testing.T) {
			var main, policy, bootstrap atomic.Int64
			primary := qualifyDNS(t, &main, 1)
			alternate := qualifyDNS(t, &policy, 2)
			fallback := qualifyDNS(t, &bootstrap, 3)
			listen := fmt.Sprintf("127.0.0.1:%d", porttest.Free(t))
			profile := directProfile(porttest.Free(t), target(t).URL+"/generate_204", fmt.Sprintf(`ipv6: %t
dns:
  enable: true
  ipv6: %t
  listen: %s
  enhanced-mode: fake-ip
  fake-ip-range: 198.18.0.1/16
  fake-ip-range6: fd00:1234::1/64
  fake-ip-filter: [primary.qualify.test, policy.qualify.test]
  default-nameserver: [%s]
  nameserver: [%s]
  nameserver-policy:
    policy.qualify.test: %s`, ipv6, ipv6, listen, fallback, primary, alternate))
			engine := openEngine(t, admission.TunNone)
			if _, err := engine.Start(profile); err != nil {
				t.Fatal(err)
			}
			query := func(name string, kind uint16, want string) {
				t.Helper()
				msg := new(dns.Msg).SetQuestion(name+".qualify.test.", kind)
				reply, _, err := (&dns.Client{Timeout: 2 * time.Second}).Exchange(msg, listen)
				if err != nil {
					t.Fatal(err)
				}
				if reply.Rcode != dns.RcodeSuccess {
					t.Fatalf("DNS response: %v", reply)
				}
				if want == "" && len(reply.Answer) == 0 {
					return
				}
				if want == "" || len(reply.Answer) != 1 {
					t.Fatalf("want %q, got %v", want, reply.Answer)
				}
				var ip net.IP
				switch rr := reply.Answer[0].(type) {
				case *dns.A:
					ip = rr.A
				case *dns.AAAA:
					ip = rr.AAAA
				}
				addr, ok := netip.AddrFromSlice(ip)
				if !ok || reply.Answer[0].Header().Rrtype != kind || !netip.MustParsePrefix(want).Contains(addr.Unmap()) {
					t.Errorf("%s: got %s, want %s", name, ip, want)
				}
			}
			query("fake", dns.TypeA, "198.18.0.0/16")
			v6 := ""
			if ipv6 {
				v6 = "fd00:1234::/64"
			}
			query("fake", dns.TypeAAAA, v6)
			if main.Load()+policy.Load()+bootstrap.Load() != 0 {
				t.Error("fake-IP query escaped to upstream")
			}
			query("primary", dns.TypeA, "127.0.0.1/32")
			if main.Load() != 1 || policy.Load() != 0 {
				t.Errorf("primary queries = %d, policy = %d", main.Load(), policy.Load())
			}
			query("policy", dns.TypeA, "127.0.0.2/32")
			if main.Load() != 1 || policy.Load() != 1 || bootstrap.Load() != 0 {
				t.Errorf("primary queries = %d, policy = %d, bootstrap = %d", main.Load(), policy.Load(), bootstrap.Load())
			}
		})
	}
}

func qualifyFirstByte(t *testing.T, port int, dest string) time.Duration {
	t.Helper()
	c := qualifyConnect(t, port, dest, nil)
	defer c.Close()
	if _, err := fmt.Fprintf(c, "GET / HTTP/1.1\r\nHost: %s\r\nConnection: close\r\n\r\n", dest); err != nil {
		t.Fatal(err)
	}
	var b [1]byte
	if _, err := io.ReadFull(c, b[:]); err != nil {
		t.Fatal(err)
	}
	end := cputest.Now(t)
	if b[0] != 'H' {
		t.Fatalf("first HTTP byte = %q", b)
	}
	return end
}

func TestQualifySwitch(t *testing.T) {
	const interval = 2 * time.Second
	const timeout = 5 * time.Second
	const budget = interval + 2*timeout
	for _, kind := range []string{"url-test", "fallback"} {
		t.Run(kind, func(t *testing.T) {
			server := target(t)
			url := server.URL + "/generate_204"
			dest := server.Listener.Addr().String()
			a, stopA := qualifyListener(t, "a", &nodeTunnel{})
			b, stopB := qualifyListener(t, "b", &nodeTunnel{})
			port := porttest.Free(t)
			name := "QUALIFY-" + kind
			profile := qualifyProfile(t, port, map[string]any{
				"proxies": []any{a, b}, "rules": []string{"MATCH," + name},
				"proxy-groups": []any{map[string]any{
					"type": kind, "name": name, "proxies": []string{"a", "b"},
					"url": url, "lazy": false, "interval": int(interval / time.Second), "timeout": timeout.Milliseconds(),
				}},
			})
			engine := openEngine(t, admission.TunNone)
			if _, err := engine.Start(profile); err != nil {
				t.Fatal(err)
			}
			proxies := tunnel.Proxies()
			if proxies[name] == nil || proxies["a"] == nil || proxies["b"] == nil {
				t.Fatal("missing switch group or nodes")
			}
			group, ok := groupOf(proxies[name])
			if !ok {
				t.Fatal("missing switch group")
			}
			if !eventually(func() bool {
				for _, name := range []string{"a", "b"} {
					p := proxies[name]
					if len(p.DelayHistory()) == 0 || !p.AliveForTestUrl(url) {
						return false
					}
				}
				return true
			}) {
				t.Fatal("both nodes did not pass initial health checks")
			}
			selected := group.Now()
			other, stop := "b", stopA
			if selected == "b" {
				other, stop = "a", stopB
			} else if selected != "a" {
				t.Fatalf("selected %q", selected)
			}
			qualifyFirstByte(t, port, dest)
			deadline := time.Now().Add(budget)
			start := cputest.Now(t)
			stop()
			for group.Now() != other {
				if time.Now().After(deadline) {
					t.Fatalf("still on %s after %s", selected, budget)
				}
				time.Sleep(10 * time.Millisecond)
			}
			qualifyBudget(t, qualifyFirstByte(t, port, dest)-start, budget)
		})
	}
}

func qualifyBudget(t *testing.T, elapsed, limit time.Duration) {
	t.Helper()
	t.Logf("process CPU time %s, budget %s", elapsed, limit)
	if elapsed > limit {
		t.Errorf("process CPU time %s exceeds budget %s", elapsed, limit)
	}
}

func qualifyLocalProfile(t *testing.T, port int) admission.Profile {
	t.Helper()
	node := startNode(t, vlessNode(), &nodeTunnel{})
	return qualifyProfile(t, port, map[string]any{"proxies": []any{node}, "rules": []string{"MATCH,node"}})
}

func TestQualifyColdStart(t *testing.T) {
	dest := target(t).Listener.Addr().String()
	port := porttest.Free(t)
	profile := qualifyLocalProfile(t, port)
	engine := openEngine(t, admission.TunNone)
	start := cputest.Now(t)
	if _, err := engine.Start(profile); err != nil {
		t.Fatal(err)
	}
	qualifyBudget(t, qualifyFirstByte(t, port, dest)-start, 500*time.Millisecond)
}

func TestQualifyCrashRecovery(t *testing.T) {
	const child = "OPENWEIR_QUALIFY_RESTART"
	const crashed = 42
	if phase := os.Getenv(child); phase != "" {
		home := os.Getenv("OPENWEIR_QUALIFY_HOME")
		port, err := strconv.Atoi(os.Getenv("OPENWEIR_QUALIFY_PORT"))
		if err != nil {
			t.Fatal(err)
		}
		data, err := os.ReadFile(filepath.Join(home, "profile.yaml"))
		if err != nil {
			t.Fatal(err)
		}
		engine, err := New(Options{HomeDir: home, Tun: admission.TunNone})
		if err != nil {
			t.Fatal(err)
		}
		defer engine.Close()
		profile := admission.Profile{Config: data, Options: admission.RunOptions{MixedPort: uint16(port)}}
		start := cputest.Now(t)
		if _, err := engine.Start(profile); err != nil {
			t.Fatal(err)
		}
		elapsed := qualifyFirstByte(t, port, os.Getenv("OPENWEIR_QUALIFY_DEST")) - start
		if phase == "crash" {
			os.Exit(crashed)
		}
		qualifyBudget(t, elapsed, 500*time.Millisecond)
		return
	}
	home := t.TempDir()
	port := porttest.Free(t)
	dest := target(t).Listener.Addr().String()
	profile := qualifyLocalProfile(t, port)
	if err := os.WriteFile(filepath.Join(home, "profile.yaml"), profile.Config, 0600); err != nil {
		t.Fatal(err)
	}
	for _, phase := range []string{"crash", "restart"} {
		cmd := exec.Command(os.Args[0], "-test.run=^TestQualifyCrashRecovery$", "-test.v")
		cmd.Env = append(os.Environ(), child+"="+phase, "OPENWEIR_QUALIFY_HOME="+home, "OPENWEIR_QUALIFY_PORT="+strconv.Itoa(port), "OPENWEIR_QUALIFY_DEST="+dest, "TMPDIR="+home)
		output, err := cmd.CombinedOutput()
		var exit *exec.ExitError
		if phase == "crash" && errors.As(err, &exit) && exit.ExitCode() == crashed {
			continue
		}
		if err != nil || phase == "crash" {
			t.Fatalf("%s: %v\n%s", phase, err, output)
		}
		t.Logf("%s", output)
	}
}

func qualifyLargeProfile(port, nodes int) admission.Profile {
	var buf bytes.Buffer
	fmt.Fprintf(&buf, "mixed-port: %d\nproxies:\n", port)
	for i := range nodes {
		fmt.Fprintf(&buf, "  - {name: node-%d, type: socks5, server: 127.0.0.1, port: %d}\n", i, 10000+i)
	}
	buf.WriteString("rules:\n")
	for i := range 49_999 {
		fmt.Fprintf(&buf, "  - DOMAIN,d%d.qualify.test,node-%d\n", i, i%nodes)
	}
	buf.WriteString("  - MATCH,node-0\n")
	return admission.Profile{Config: buf.Bytes()}
}

func qualifyHeap() runtime.MemStats {
	var m runtime.MemStats
	runtime.GC()
	runtime.GC()
	runtime.ReadMemStats(&m)
	return m
}

func TestQualifyReload(t *testing.T) {
	port := porttest.Free(t)
	engine := openEngine(t, admission.TunNone)
	if _, err := engine.Start(directProfile(port, target(t).URL+"/generate_204")); err != nil {
		t.Fatal(err)
	}
	profile := qualifyLargeProfile(port, 1)
	before := qualifyHeap()
	start := cputest.Now(t)
	if _, err := engine.Reload(profile); err != nil {
		t.Fatal(err)
	}
	qualifyBudget(t, cputest.Now(t)-start, 2*time.Second)
	if got := len(tunnel.Rules()); got != 50_000 {
		t.Errorf("loaded %d rules, want 50000", got)
	}
	profile = admission.Profile{}
	after := qualifyHeap()
	kept := (int64(after.HeapInuse) - int64(before.HeapInuse)) >> 20
	t.Logf("heap kept %d MiB; taken from the OS while loading %d MiB", kept, (int64(after.Sys)-int64(before.Sys))>>20)
	// 50,000 rules must fit next to the idle service on a 256 MiB router.
	if kept > 32 {
		t.Errorf("reload kept %d MiB of heap, want at most 32 MiB", kept)
	}
}

func TestQualifyConfigSize(t *testing.T) {
	t.Run("large", func(t *testing.T) {
		profile := qualifyLargeProfile(porttest.Free(t), 20_000)
		engine := openEngine(t, admission.TunNone)
		start := cputest.Now(t)
		if _, err := engine.Start(profile); err != nil {
			t.Fatal(err)
		}
		qualifyBudget(t, cputest.Now(t)-start, 20*time.Second)
		if got := len(tunnel.Rules()); got != 50_000 {
			t.Errorf("loaded %d rules, want 50000", got)
		}
		proxies := tunnel.Proxies()
		for i := range 20_000 {
			if proxies[fmt.Sprintf("node-%d", i)] == nil {
				t.Fatalf("missing node-%d", i)
			}
		}
	})
	t.Run("oversized", func(t *testing.T) {
		config := "rules: ['MATCH,DIRECT']\n#" + strings.Repeat("x", frame.MaxRequestBytes)
		start := &controlpb.StartRequest{Source: &controlpb.StartRequest_ConfigYaml{ConfigYaml: config}}
		request := &controlpb.Request{Method: &controlpb.Request_Start{Start: start}}
		data, err := proto.Marshal(request)
		if err != nil {
			t.Fatal(err)
		}
		if err := frame.Write(io.Discard, frame.KindRequest, data); err == nil || !strings.Contains(err.Error(), "bytes is out of range") {
			t.Fatalf("oversized Start request: %v", err)
		}
	})
}
