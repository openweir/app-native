package engine

import (
	"context"
	"encoding/json"
	"flag"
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
	"testing"
	"time"

	"github.com/metacubex/gvisor/pkg/buffer"
	"github.com/metacubex/gvisor/pkg/tcpip"
	"github.com/metacubex/gvisor/pkg/tcpip/adapters/gonet"
	"github.com/metacubex/gvisor/pkg/tcpip/header"
	"github.com/metacubex/gvisor/pkg/tcpip/link/channel"
	"github.com/metacubex/gvisor/pkg/tcpip/network/ipv4"
	"github.com/metacubex/gvisor/pkg/tcpip/stack"
	"github.com/metacubex/gvisor/pkg/tcpip/transport/tcp"
	"github.com/metacubex/mihomo/common/yaml"
	"github.com/metacubex/mihomo/transport/socks5"

	"github.com/openweir/app-native/core/internal/admission"
	"github.com/openweir/app-native/core/internal/porttest"
	"github.com/openweir/app-native/core/internal/qualify"
)

func qualifyPeer(t *testing.T) string {
	t.Helper()
	dir := os.Getenv("QUALIFY_PEER_DIR")
	if dir == "" || os.Getenv("QUALIFY_BIN") == "" {
		t.Skip("set QUALIFY_PEER_DIR and QUALIFY_BIN")
	}
	return dir
}

func qualifyFlags(t *testing.T) (qualify.Options, *flag.FlagSet) {
	t.Helper()
	var opts qualify.Options
	flags := flag.NewFlagSet("measure", flag.ContinueOnError)
	opts.MeasureFlags(flags)
	if err := flags.Parse(strings.Fields(os.Getenv("QUALIFY_FLAGS"))); err != nil {
		t.Fatal(err)
	}
	if flags.NArg() != 0 {
		t.Fatalf("unexpected measure arguments: %v", flags.Args())
	}
	return opts, flags
}

func qualifyRuns(t *testing.T) []string {
	t.Helper()
	opts, flags := qualifyFlags(t)
	if opts.Quick {
		return []string{os.Getenv("QUALIFY_FLAGS")}
	}
	if opts.Conditions == "" {
		opts.Conditions = qualify.DefaultConditions
	}
	var base []string
	flags.Visit(func(f *flag.Flag) {
		if f.Name != "conditions" && f.Name != "conditions-only" {
			base = append(base, "-"+f.Name+"="+f.Value.String())
		}
	})
	var runs []string
	for i, name := range strings.Split(opts.Conditions, ",") {
		if name == "" {
			t.Fatal("empty condition name")
		}
		args := append(base, "-conditions", name)
		if i > 0 || opts.ConditionsOnly {
			args = append(args, "-conditions-only")
		}
		runs = append(runs, strings.Join(args, " "))
	}
	return runs
}

func TestQualifyGoKernel(t *testing.T) {
	dir := qualifyPeer(t)
	var peer struct{ Protocols []struct{ Name string } }
	data, err := os.ReadFile(filepath.Join(dir, "peer.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(data, &peer); err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, p := range peer.Protocols {
		names = append(names, p.Name)
	}
	if list := os.Getenv("QUALIFY_PROTOCOLS"); list != "" {
		names = strings.Split(list, ",")
	}
	if len(names) == 0 {
		t.Fatal("no protocols in peer.json")
	}
	runs := qualifyRuns(t)
	for _, name := range names {
		name = strings.TrimSpace(name)
		t.Run(name, func(t *testing.T) {
			if name == "" {
				t.Fatal("empty protocol name")
			}
			for _, flags := range runs {
				cmd := exec.Command(os.Args[0], "-test.run=^TestQualifyChild$")
				cmd.Env = append(os.Environ(), "QUALIFY_PROTOCOL="+name, "QUALIFY_FLAGS="+flags)
				cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
				if err := cmd.Run(); err != nil {
					t.Fatal(err)
				}
			}
		})
	}
}

func qualifyResult(t *testing.T, protocol, condition string, metrics map[string]float64, failures ...string) {
	t.Helper()
	f, err := os.OpenFile(os.Getenv("QUALIFY_OUT"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		t.Fatal(err)
	}
	line := map[string]any{"kernel": "go", "protocol": protocol, "condition": condition, "metrics": metrics}
	if len(failures) > 0 {
		line["errors"] = failures
	}
	err = json.NewEncoder(f).Encode(line)
	if closeErr := f.Close(); closeErr != nil {
		t.Error(closeErr)
	}
	if err != nil {
		t.Fatal(err)
	}
}

func qualifyProfile(t *testing.T, port int, doc map[string]any) admission.Profile {
	t.Helper()
	data, err := yaml.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	return admission.Profile{Config: data, Options: admission.RunOptions{MixedPort: uint16(port)}}
}

func TestQualifyChild(t *testing.T) {
	name := os.Getenv("QUALIFY_PROTOCOL")
	if name == "" {
		t.Skip("set QUALIFY_PROTOCOL")
	}
	dir := os.Getenv("QUALIFY_PEER_DIR")
	data, err := os.ReadFile(filepath.Join(dir, "proxies.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	var source struct {
		Proxies []map[string]any `yaml:"proxies"`
	}
	if err := yaml.Unmarshal(data, &source); err != nil {
		t.Fatal(err)
	}
	var node map[string]any
	for _, p := range source.Proxies {
		if p["name"] == name {
			node = p
			break
		}
	}
	if node == nil || node["server"] != "127.0.0.1" {
		t.Fatalf("missing loopback proxy %q", name)
	}
	port := porttest.Free(t)
	profile := qualifyProfile(t, port, map[string]any{
		"proxies":      []any{node},
		"proxy-groups": []any{map[string]any{"name": "PROXY", "type": "select", "proxies": []string{name}}},
		"rules":        []string{"MATCH,PROXY"},
	})
	engine := openEngine(t, admission.TunNone)
	if _, err := engine.Start(profile); err != nil {
		t.Fatal(err)
	}
	args := []string{"measure", "-peer", dir, "-proxy", fmt.Sprintf("127.0.0.1:%d", port), "-pid", strconv.Itoa(os.Getpid()), "-kernel", "go", "-protocol", name, "-out", os.Getenv("QUALIFY_OUT")}
	cmd := exec.Command(os.Getenv("QUALIFY_BIN"), append(args, strings.Fields(os.Getenv("QUALIFY_FLAGS"))...)...)
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		t.Error(err)
	}
	opts, _ := qualifyFlags(t)
	if opts.ConditionsOnly {
		return
	}
	var peer struct{ Target string }
	if data, err = os.ReadFile(filepath.Join(dir, "peer.json")); err == nil {
		err = json.Unmarshal(data, &peer)
	}
	if err != nil {
		t.Fatal(err)
	}
	round := func() int {
		for range 20 {
			if err := qualifyEcho(port, peer.Target); err != nil {
				t.Fatal(err)
			}
		}
		time.Sleep(2 * time.Second)
		return runtime.NumGoroutine()
	}
	idle := round()
	after := round()
	qualifyResult(t, name, "go", map[string]float64{"goroutines_idle": float64(idle), "goroutines_leak": float64(after - idle)})
}

func qualifyEcho(port int, target string) error {
	c, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 5*time.Second)
	if err != nil {
		return err
	}
	defer c.Close()
	c.SetDeadline(time.Now().Add(10 * time.Second))
	if _, err = socks5.ClientHandshake(c, socks5.ParseAddr(target), socks5.CmdConnect, nil); err != nil {
		return err
	}
	if _, err = c.Write([]byte("Ex")); err != nil {
		return err
	}
	_, err = io.ReadFull(c, make([]byte, 1))
	return err
}

func qualifyClient(t *testing.T, memory *memoryTUN, mtu int) *stack.Stack {
	s := stack.New(stack.Options{
		NetworkProtocols:   []stack.NetworkProtocolFactory{ipv4.NewProtocol},
		TransportProtocols: []stack.TransportProtocolFactory{tcp.NewProtocol},
	})
	sack := tcpip.TCPSACKEnabled(true)
	s.SetTransportProtocolOption(tcp.ProtocolNumber, &sack)
	moderate := tcpip.TCPModerateReceiveBufferOption(true)
	s.SetTransportProtocolOption(tcp.ProtocolNumber, &moderate)
	s.SetTransportProtocolOption(tcp.ProtocolNumber, &tcpip.TCPReceiveBufferSizeRangeOption{Min: 4096, Default: 64 << 10, Max: 16 << 20})
	s.SetTransportProtocolOption(tcp.ProtocolNumber, &tcpip.TCPSendBufferSizeRangeOption{Min: 4096, Default: 64 << 10, Max: 16 << 20})
	ep := channel.New(4096, uint32(mtu), "")
	if err := s.CreateNIC(1, ep); err != nil {
		t.Fatal(err)
	}
	s.AddProtocolAddress(1, tcpip.ProtocolAddress{Protocol: ipv4.ProtocolNumber,
		AddressWithPrefix: tcpip.AddrFrom4(admission.FDNetwork.Inet4.Addr().As4()).WithPrefix()}, stack.AddressProperties{})
	s.SetRouteTable([]tcpip.Route{{Destination: header.IPv4EmptySubnet, NIC: 1}})
	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		for {
			pkt := ep.ReadContext(ctx)
			if pkt == nil {
				return
			}
			view := pkt.ToView()
			data := append([]byte(nil), view.AsSlice()...)
			view.Release()
			pkt.DecRef()
			select {
			case memory.in <- data:
			case <-memory.done:
				return
			}
		}
	}()
	go func() {
		for {
			select {
			case p := <-memory.out:
				pkb := stack.NewPacketBuffer(stack.PacketBufferOptions{Payload: buffer.MakeWithData(p)})
				ep.InjectInbound(ipv4.ProtocolNumber, pkb)
				pkb.DecRef()
			case <-memory.done:
				return
			}
		}
	}()
	t.Cleanup(func() { cancel(); s.Close() })
	return s
}

func qualifySink(t *testing.T, size int64) netip.AddrPort {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				defer c.Close()
				b := make([]byte, 1)
				if _, err := io.ReadFull(c, b); err != nil {
					return
				}
				if b[0] == 'd' {
					io.Copy(c, io.LimitReader(zeroes{}, size))
					return
				}
				io.Copy(io.Discard, c)
				c.Write([]byte{1})
			}(c)
		}
	}()
	return netip.MustParseAddrPort(ln.Addr().String())
}

type zeroes struct{}

func (zeroes) Read(p []byte) (int, error) { clear(p); return len(p), nil }

func TestQualifyTUN(t *testing.T) {
	qualifyPeer(t)
	const size = 64 << 20
	engine := openEngine(t, admission.TunNone)
	sink := qualifySink(t, size)
	server := target(t)
	remote := netip.MustParseAddr("203.0.113.10")
	nt := &nodeTunnel{addresses: map[netip.Addr]netip.Addr{remote: sink.Addr()}}
	node := startNode(t, vlessNode(), nt)
	port := porttest.Free(t)
	if _, err := engine.Start(udpProfiles(t, node, port, sink, server.URL+"/generate_204")["subscription"]); err != nil {
		t.Fatal(err)
	}
	defer engine.Stop()
	for _, mtu := range []int{9000, 1500} {
		condition := fmt.Sprintf("tun-mips-%d", mtu)
		t.Run(condition, func(t *testing.T) {
			memory := newMemoryTUN()
			tunStack(t, "mips", wintunDevice{memory}, uint32(mtu), false)
			client := qualifyClient(t, memory, mtu)
			to := tcpip.FullAddress{Addr: tcpip.AddrFrom4(remote.As4()), Port: sink.Port()}
			metrics := map[string]float64{}
			var failures []string
			for _, key := range []string{"down_mbps", "up_mbps"} {
				rate, err := qualifyTransfer(client, to, key == "down_mbps", size)
				if err != nil {
					failures = append(failures, key+": "+err.Error())
					continue
				}
				metrics[key] = rate
			}
			qualifyResult(t, "vless", condition, metrics, failures...)
		})
	}
}

func qualifyTransfer(client *stack.Stack, to tcpip.FullAddress, down bool, size int64) (float64, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	c, err := gonet.DialContextTCP(ctx, client, to, ipv4.ProtocolNumber)
	if err != nil {
		return 0, err
	}
	defer c.Close()
	if err := c.SetDeadline(time.Now().Add(time.Minute)); err != nil {
		return 0, err
	}
	start := time.Now()
	var n int64
	if down {
		if _, err = c.Write([]byte{'d'}); err == nil {
			n, err = io.Copy(io.Discard, c)
		}
	} else {
		if _, err = c.Write([]byte{'u'}); err == nil {
			n, err = io.Copy(c, io.LimitReader(zeroes{}, size))
		}
		if err == nil {
			err = c.CloseWrite()
		}
		if err == nil {
			_, err = io.ReadFull(c, make([]byte, 1))
		}
	}
	if err != nil {
		return 0, err
	}
	if n != size {
		return 0, fmt.Errorf("transferred %d of %d bytes", n, size)
	}
	return float64(n) * 8 / time.Since(start).Seconds() / 1e6, nil
}
