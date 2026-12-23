package engine

import (
	"bufio"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/metacubex/mihomo/adapter/inbound"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/transport/socks5"

	"github.com/openweir/app-native/core/internal/admission"
	"github.com/openweir/app-native/core/internal/controlpb"
	"github.com/openweir/app-native/core/internal/porttest"
)

const (
	testLogin = "reader:p:w"
	testUser  = "reader"
	testPass  = "p:w"
)

func sharing(mixedPort, sharePort int, settings ...string) admission.Profile {
	profile := profileOf(fmt.Sprintf("mixed-port: %d\nproxies: []\nrules: ['MATCH,DIRECT']\n", mixedPort))
	profile.Options.AllowLAN = true
	for _, setting := range append(settings, fmt.Sprintf(`{"openweir-share-port": %d}`, sharePort)) {
		profile.Overrides = append(profile.Overrides, []byte(setting))
	}
	return profile
}

func freePorts(t *testing.T, count int) []int {
	t.Helper()
	var ports []int
	for len(ports) < count {
		port := porttest.Free(t)
		if taken, err := net.Listen("tcp", fmt.Sprintf(":%d", port)); err == nil {
			taken.Close()
			ports = append(ports, port)
		}
	}
	return ports
}

// networkAddress is an address of this machine that is not loopback.
func networkAddress(t *testing.T) net.IP {
	t.Helper()
	addresses, err := net.InterfaceAddrs()
	if err != nil {
		t.Fatal(err)
	}
	for _, address := range addresses {
		network, ok := address.(*net.IPNet)
		if !ok || network.IP.To4() == nil || !network.IP.IsGlobalUnicast() {
			continue
		}
		probe, err := net.Listen("tcp", net.JoinHostPort(network.IP.String(), "0"))
		if err != nil {
			continue
		}
		port := probe.Addr().(*net.TCPAddr).Port
		open := reachable(network.IP, port)
		probe.Close()
		// The address of another VPN's TUN answers on every port.
		if open && !reachable(network.IP, port) {
			return network.IP
		}
	}
	t.Skip("this machine has only loopback addresses")
	return nil
}

func reachable(address net.IP, port int) bool {
	conn, err := net.DialTimeout("tcp", net.JoinHostPort(address.String(), fmt.Sprint(port)), time.Second)
	if err != nil {
		return false
	}
	conn.Close()
	return true
}

func TestFDModeSharesASecondPort(t *testing.T) {
	cfg := admitted(t, admission.TunFD, sharing(7890, 7899))
	general := cfg.General
	if !general.AllowLan || inboundAddress(general.BindAddress, general.MixedPort, general.AllowLan) != "127.0.0.1:7890" {
		t.Errorf("allow-lan = %v, bind-address = %q, mixed-port = %d", general.AllowLan, general.BindAddress, general.MixedPort)
	}
	share := cfg.Listeners[admission.ShareListener]
	if len(cfg.Listeners) != 1 || share == nil || share.RawAddress() != "0.0.0.0:7899" {
		t.Fatalf("listeners = %v", cfg.Listeners)
	}

	cfg = admitted(t, admission.TunFD, sharing(7890, 7890))
	general = cfg.General
	if len(cfg.Listeners) != 0 || inboundAddress(general.BindAddress, general.MixedPort, general.AllowLan) != ":7890" {
		t.Errorf("the mixed port is not the shared one: bind-address = %q, listeners = %v", general.BindAddress, cfg.Listeners)
	}

	private := sharing(7890, 7899)
	private.Options.AllowLAN = false
	if cfg = admitted(t, admission.TunFD, private); cfg.General.AllowLan || len(cfg.Listeners) != 0 {
		t.Errorf("without allow_lan: allow-lan = %v, listeners = %v", cfg.General.AllowLan, cfg.Listeners)
	}
}

func TestSharedPortFollowsReloads(t *testing.T) {
	address := networkAddress(t)
	server := target(t)
	ports := freePorts(t, 3)
	a, b, c := ports[0], ports[1], ports[2]
	engine := openEngine(t, admission.TunOwned)
	private := sharing(a, b)
	private.Options.AllowLAN = false
	apply := engine.Start
	for _, step := range []struct {
		name          string
		profile       admission.Profile
		local, shared []int
	}{
		{"shared", sharing(a, b), []int{a, b}, []int{b}},
		{"unchanged", sharing(a, b), []int{a, b}, []int{b}},
		{"shared port moved", sharing(a, c), []int{a, c}, []int{c}},
		{"both moved, the mixed port to the shared one's", sharing(c, b), []int{c, b}, []int{b}},
		{"the two exchanged", sharing(b, c), []int{b, c}, []int{c}},
		{"the mixed port shared", sharing(b, b), []int{b}, []int{b}},
		{"the mixed port left what it shared", sharing(a, b), []int{a, b}, []int{b}},
		{"the mixed port took over the shared one", sharing(b, b), []int{b}, []int{b}},
		{"shared again", sharing(a, b), []int{a, b}, []int{b}},
		{"not shared", private, []int{a}, nil},
		{"shared on the port the app had", sharing(c, a), []int{c, a}, []int{a}},
	} {
		if _, err := apply(step.profile); err != nil {
			t.Fatalf("%s: %v", step.name, err)
		}
		apply = engine.Reload
		for _, port := range ports {
			local, shared := slices.Contains(step.local, port), slices.Contains(step.shared, port)
			if listening(port) != local || reachable(address, port) != shared {
				t.Errorf("%s: port %d open to the machine %v and to the network %v, want %v and %v",
					step.name, port, listening(port), reachable(address, port), local, shared)
			}
			if local {
				if got := proxiedGet(t, port, server.URL); got != "hello through mihomo" {
					t.Errorf("%s: through port %d: %q", step.name, port, got)
				}
			}
		}
	}
	if err := engine.Stop(); err != nil {
		t.Fatal(err)
	}
	for _, port := range ports {
		if listening(port) {
			t.Errorf("port %d is open after Stop", port)
		}
	}
	if _, err := engine.Start(sharing(a, b)); err != nil || !reachable(address, b) {
		t.Errorf("a new start: %v, shared %v", err, reachable(address, b))
	}
}

func TestTakenSharedPortIsReported(t *testing.T) {
	server := target(t)
	ports := freePorts(t, 3)
	mixed, share, taken := ports[0], ports[1], ports[2]
	want := fmt.Sprintf("openweir-share-port %d", taken)
	refused := func(err error) {
		t.Helper()
		var inbound *InboundError
		if !errors.Is(err, ErrApplyFailed) || !errors.As(err, &inbound) || len(inbound.Missing) != 1 || inbound.Missing[0] != want {
			t.Errorf("a taken shared port = %v, want %s named", err, want)
		}
	}
	for network, occupy := range map[string]func() (io.Closer, error){
		"tcp": func() (io.Closer, error) { return net.Listen("tcp", fmt.Sprintf(":%d", taken)) },
		"udp": func() (io.Closer, error) { return net.ListenPacket("udp", fmt.Sprintf(":%d", taken)) },
	} {
		t.Run(network, func(t *testing.T) {
			engine := openEngine(t, admission.TunOwned)
			holder, err := occupy()
			if err != nil {
				t.Fatal(err)
			}
			defer holder.Close()
			_, err = engine.Start(sharing(mixed, taken))
			refused(err)
			if state := engine.State(); state != controlpb.RunState_RUN_STATE_FAILED || listening(mixed) {
				t.Errorf("after the refused start: state %v, mixed port open %v", state, listening(mixed))
			}
			if _, err := engine.Start(sharing(mixed, share)); err != nil {
				t.Fatal(err)
			}
			_, err = engine.Reload(sharing(mixed, taken))
			refused(err)
			if got := proxiedGet(t, share, server.URL); got != "hello through mihomo" {
				t.Errorf("through the shared port before: %q", got)
			}
			holder.Close()
			if _, err := engine.Reload(sharing(mixed, taken)); err != nil || !listening(taken) || listening(share) {
				t.Errorf("once it is free: %v, open %v, the one before open %v", err, listening(taken), listening(share))
			}
		})
	}
}

func TestSharedPortThatDidNotOpenIsNamedAndTriedAgain(t *testing.T) {
	ports := freePorts(t, 3)
	mixed, share, taken := ports[0], ports[1], ports[2]
	for network, occupy := range map[string]func() (io.Closer, error){
		"tcp": func() (io.Closer, error) { return net.Listen("tcp", fmt.Sprintf(":%d", taken)) },
		"udp": func() (io.Closer, error) { return net.ListenPacket("udp", fmt.Sprintf(":%d", taken)) },
	} {
		t.Run(network, func(t *testing.T) {
			engine := openEngine(t, admission.TunOwned)
			if _, err := engine.Start(sharing(mixed, share)); err != nil {
				t.Fatal(err)
			}
			holder, err := occupy()
			if err != nil {
				t.Fatal(err)
			}
			defer holder.Close()
			late, err := admitProfile(sharing(mixed, taken), admission.Host{Tun: admission.TunOwned})
			if err != nil {
				t.Fatal(err)
			}
			engine.applyRuntime(late, nil)
			var inbound *InboundError
			if err := engine.checkApplied(late.cfg); !errors.As(err, &inbound) || len(inbound.Missing) != 1 ||
				inbound.Missing[0] != fmt.Sprintf("openweir-share-port %d", taken) {
				t.Fatalf("checkApplied = %v", err)
			}
			if network == "udp" && listening(taken) {
				t.Error("the TCP half stayed open")
			}
			if _, err := engine.Reload(sharing(mixed, share)); err != nil || !listening(share) {
				t.Fatalf("back to the port before: %v, open %v", err, listening(share))
			}
		})
	}
}

func TestVerifyRefusesLoginsThatWereAllDropped(t *testing.T) {
	const secret = "an-entry-without-a-colon"
	login := func(settings string, allowLAN bool, mode admission.TunMode) error {
		profile := profileOf(minimal)
		profile.Overrides = [][]byte{[]byte(settings)}
		profile.Options.AllowLAN = allowLAN
		_, err := admit(profile, mode)
		return err
	}
	for _, mode := range []admission.TunMode{admission.TunFD, admission.TunOwned} {
		for _, settings := range []string{
			fmt.Sprintf(`{"authentication": [%q]}`, secret),
			fmt.Sprintf(`{"authentication": [%q, null]}`, secret),
			fmt.Sprintf(`{"authentication": "%s:x"}`, secret[:4]),
		} {
			err := login(settings, true, mode)
			if !errors.Is(err, ErrInvalidConfig) {
				t.Errorf("%v: %s = %v, want ErrInvalidConfig", mode, settings, err)
			} else if strings.Contains(err.Error(), secret[:4]) {
				t.Errorf("%v: the refusal quotes the entry", mode)
			}
		}
		for _, settings := range []string{`{}`, `{"authentication": []}`, `{"authentication": ["` + testLogin + `"]}`,
			fmt.Sprintf(`{"authentication": [%q, %q]}`, secret, testLogin)} {
			if err := login(settings, true, mode); err != nil {
				t.Errorf("%v: %s = %v", mode, settings, err)
			}
		}
		if err := login(fmt.Sprintf(`{"authentication": [%q]}`, secret), false, mode); err != nil {
			t.Errorf("%v without sharing: %v", mode, err)
		}
	}
	if err := login(fmt.Sprintf(`{"authentication": [%q]}`, secret), true, admission.TunNone); err != nil {
		t.Errorf("a host that never shares: %v", err)
	}
}

func TestSharedPortAsksTheNetworkForALogin(t *testing.T) {
	address := networkAddress(t)
	var passedOn atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Proxy-Authorization") != "" {
			passedOn.Store(true)
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer server.Close()
	ports := freePorts(t, 2)
	mixed, share := ports[0], ports[1]
	settings := `{"authentication": ["` + testLogin + `"], "skip-auth-prefixes": ["127.0.0.0/8", "::1/128"]}`

	overHTTP := func(from net.IP, port int, user *url.Userinfo) int {
		t.Helper()
		proxy := &url.URL{Scheme: "http", Host: net.JoinHostPort(from.String(), fmt.Sprint(port)), User: user}
		dialer := net.Dialer{LocalAddr: &net.TCPAddr{IP: from}, Timeout: 5 * time.Second}
		transport := &http.Transport{Proxy: func(*http.Request) (*url.URL, error) { return proxy, nil }, DialContext: dialer.DialContext}
		defer transport.CloseIdleConnections()
		request, err := http.NewRequest(http.MethodGet, server.URL, nil)
		if err != nil {
			t.Fatal(err)
		}
		response, err := transport.RoundTrip(request)
		if err != nil {
			t.Fatal(err)
		}
		response.Body.Close()
		return response.StatusCode
	}
	overSOCKS := func(from net.IP, port int, user *socks5.User) error {
		t.Helper()
		dialer := net.Dialer{LocalAddr: &net.TCPAddr{IP: from}, Timeout: 5 * time.Second}
		conn, err := dialer.Dial("tcp", net.JoinHostPort(from.String(), fmt.Sprint(port)))
		if err != nil {
			t.Fatal(err)
		}
		defer conn.Close()
		_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
		if _, err := socks5.ClientHandshake(conn, socks5.ParseAddr(server.Listener.Addr().String()), socks5.CmdConnect, user); err != nil {
			return err
		}
		if _, err := io.WriteString(conn, "GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n"); err != nil {
			t.Fatal(err)
		}
		reply, err := io.ReadAll(conn)
		if err != nil || !strings.HasPrefix(string(reply), "HTTP/1.1 204") {
			t.Fatalf("through SOCKS5: %q, %v", reply, err)
		}
		return nil
	}

	echo, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer echo.Close()
	go func() {
		buf := make([]byte, 64)
		for {
			n, from, err := echo.ReadFrom(buf)
			if err != nil {
				return
			}
			_, _ = echo.WriteTo(buf[:n], from)
		}
	}()
	// Sends a packet before the login and one after it, and returns the first that comes back.
	overUDP := func(from net.IP, port int, user *socks5.User) string {
		t.Helper()
		proxy := net.JoinHostPort(from.String(), fmt.Sprint(port))
		packets, err := net.ListenUDP("udp", &net.UDPAddr{IP: from})
		if err != nil {
			t.Fatal(err)
		}
		defer packets.Close()
		target, err := net.ResolveUDPAddr("udp", proxy)
		if err != nil {
			t.Fatal(err)
		}
		send := func(payload string) {
			packet, err := socks5.EncodeUDPPacket(socks5.ParseAddr(echo.LocalAddr().String()), []byte(payload))
			if err != nil {
				t.Fatal(err)
			}
			if _, err := packets.WriteTo(packet, target); err != nil {
				t.Fatal(err)
			}
		}
		send("before")
		dialer := net.Dialer{LocalAddr: &net.TCPAddr{IP: from}, Timeout: 5 * time.Second}
		conn, err := dialer.Dial("tcp", proxy)
		if err != nil {
			t.Fatal(err)
		}
		defer conn.Close()
		_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
		if _, err := socks5.ClientHandshake(conn, socks5.ParseAddr("0.0.0.0:0"), socks5.CmdUDPAssociate, user); err != nil {
			t.Fatal(err)
		}
		send("after")
		_ = packets.SetReadDeadline(time.Now().Add(5 * time.Second))
		buf := make([]byte, 128)
		n, _, err := packets.ReadFrom(buf)
		if err != nil {
			t.Fatal(err)
		}
		_, payload, err := socks5.DecodeUDPPacket(buf[:n])
		if err != nil {
			t.Fatal(err)
		}
		return string(payload)
	}

	engine := openEngine(t, admission.TunOwned)
	apply := engine.Start
	for _, run := range []struct {
		name  string
		mixed int
	}{{"on its own port", mixed}, {"on the mixed port", share}} {
		if _, err := apply(sharing(run.mixed, share, settings)); err != nil {
			t.Fatalf("%s: %v", run.name, err)
		}
		apply = engine.Reload
		loopback := net.IPv4(127, 0, 0, 1)
		for _, port := range []int{run.mixed, share} {
			if status := overHTTP(loopback, port, nil); status != http.StatusNoContent {
				t.Errorf("%s: HTTP from this machine without a login = %d", run.name, status)
			}
			if err := overSOCKS(loopback, port, nil); err != nil {
				t.Errorf("%s: SOCKS5 from this machine without a login = %v", run.name, err)
			}
		}
		if first := overUDP(address, share, &socks5.User{Username: testUser, Password: testPass}); first != "after" {
			t.Errorf("%s: the network's UDP packet %q came back first, want none before the login", run.name, first)
		}
		if first := overUDP(loopback, share, nil); first != "before" {
			t.Errorf("%s: this machine's first UDP packet back is %q", run.name, first)
		}
		if status := overHTTP(address, share, nil); status != http.StatusProxyAuthRequired {
			t.Errorf("%s: HTTP from the network without a login = %d, want 407", run.name, status)
		}
		if status := overHTTP(address, share, url.UserPassword(testUser, "wrong")); status == http.StatusNoContent {
			t.Errorf("%s: HTTP from the network with a wrong password = %d", run.name, status)
		}
		if status := overHTTP(address, share, url.UserPassword(testUser, testPass)); status != http.StatusNoContent || passedOn.Load() {
			t.Errorf("%s: HTTP from the network with the login = %d, login passed on to the site: %v", run.name, status, passedOn.Load())
		}
		if err := overSOCKS(address, share, nil); err == nil {
			t.Errorf("%s: SOCKS5 from the network passed without a login", run.name)
		}
		if err := overSOCKS(address, share, &socks5.User{Username: testUser, Password: "wrong"}); err == nil {
			t.Errorf("%s: SOCKS5 from the network passed with a wrong password", run.name)
		}
		if err := overSOCKS(address, share, &socks5.User{Username: testUser, Password: testPass}); err != nil {
			t.Errorf("%s: SOCKS5 from the network with the login = %v", run.name, err)
		}
		if run.mixed != share && reachable(address, run.mixed) {
			t.Errorf("%s: the app's own port is open to the network", run.name)
		}
	}
}

const (
	askNoLogin    = `{}`
	askLogin      = `{"authentication": ["` + testLogin + `"], "skip-auth-prefixes": ["127.0.0.0/8", "::1/128"]}`
	askOtherLogin = `{"authentication": ["` + testUser + `:other"], "skip-auth-prefixes": ["127.0.0.0/8", "::1/128"]}`
	askFewer      = `{"authentication": ["` + testLogin + `"], "skip-auth-prefixes": ["127.0.0.0/8", "::1/128", "192.0.2.0/24"]}`
)

// proxyClient is a connection through a proxy port that sends the same request again and again.
type proxyClient struct {
	net.Conn
	reader *bufio.Reader
	text   string
}

func (c *proxyClient) request() error {
	_ = c.SetDeadline(time.Now().Add(5 * time.Second))
	if _, err := io.WriteString(c, c.text); err != nil {
		return err
	}
	response, err := http.ReadResponse(c.reader, nil)
	if err != nil {
		return err
	}
	response.Body.Close()
	if response.StatusCode != http.StatusNoContent {
		return errors.New(response.Status)
	}
	return nil
}

func TestConnectionsToTheSharedPortEndWithItsLogin(t *testing.T) {
	address := networkAddress(t)
	server := target(t)
	host := server.Listener.Addr().String()
	ports := freePorts(t, 2)
	mixed, share := ports[0], ports[1]

	// connect opens a kept-alive HTTP connection and a SOCKS5 tunnel.
	connect := func(from net.IP, login *socks5.User) map[string]*proxyClient {
		t.Helper()
		clients := map[string]*proxyClient{}
		for _, kind := range []string{"HTTP", "SOCKS5"} {
			dialer := net.Dialer{LocalAddr: &net.TCPAddr{IP: from}, Timeout: 5 * time.Second}
			conn, err := dialer.Dial("tcp", net.JoinHostPort(from.String(), fmt.Sprint(share)))
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { conn.Close() })
			client := &proxyClient{Conn: conn, reader: bufio.NewReader(conn)}
			if kind == "HTTP" {
				client.text = fmt.Sprintf("GET %s/generate_204 HTTP/1.1\r\nHost: %s\r\nProxy-Connection: keep-alive\r\n", server.URL, host)
				if login != nil {
					credentials := base64.StdEncoding.EncodeToString([]byte(login.Username + ":" + login.Password))
					client.text += "Proxy-Authorization: Basic " + credentials + "\r\n"
				}
				client.text += "\r\n"
			} else {
				client.text = fmt.Sprintf("GET /generate_204 HTTP/1.1\r\nHost: %s\r\n\r\n", host)
				_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
				if _, err := socks5.ClientHandshake(conn, socks5.ParseAddr(host), socks5.CmdConnect, login); err != nil {
					t.Fatal(err)
				}
			}
			if err := client.request(); err != nil {
				t.Fatalf("%s from %v: %v", kind, from, err)
			}
			clients[kind] = client
		}
		return clients
	}

	for name, mixed := range map[string]int{"on its own port": mixed, "on the mixed port": share} {
		t.Run(name, func(t *testing.T) {
			engine := openEngine(t, admission.TunOwned)
			reload := func(profile admission.Profile) func() error {
				return func() error { _, err := engine.Reload(profile); return err }
			}
			off := sharing(mixed, share)
			off.Options.AllowLAN = false
			if _, err := engine.Start(sharing(mixed, share)); err != nil {
				t.Fatal(err)
			}
			for _, step := range []struct {
				name   string
				before string
				change func() error
				kept   bool
			}{
				{"no login as before", askNoLogin, reload(sharing(mixed, share, askNoLogin)), true},
				{"a login set", askNoLogin, reload(sharing(mixed, share, askLogin)), false},
				{"the login as before", askLogin, reload(sharing(mixed, share, askLogin)), true},
				{"the login changed", askLogin, reload(sharing(mixed, share, askOtherLogin)), false},
				{"others without a login", askLogin, reload(sharing(mixed, share, askFewer)), false},
				{"sharing off", askNoLogin, reload(off), false},
				{"stopped", askNoLogin, engine.Stop, false},
			} {
				if err := reload(sharing(mixed, share, step.before))(); err != nil {
					t.Fatalf("before %s: %v", step.name, err)
				}
				var login *socks5.User
				if step.before != askNoLogin {
					login = &socks5.User{Username: testUser, Password: testPass}
				}
				network, local := connect(address, login), connect(net.IPv4(127, 0, 0, 1), nil)
				if err := step.change(); err != nil {
					t.Fatalf("%s: %v", step.name, err)
				}
				for kind, client := range network {
					if err := client.request(); (err == nil) != step.kept {
						t.Errorf("%s: another request of the network's %s connection = %v, want it kept: %v", step.name, kind, err, step.kept)
					}
				}
				if step.name == "stopped" {
					break
				}
				for kind, client := range local {
					if err := client.request(); err != nil {
						t.Errorf("%s: this machine's %s connection: %v", step.name, kind, err)
					}
				}
			}
		})
	}
}

func TestSharedPortTakenDuringALoginChange(t *testing.T) {
	ports := freePorts(t, 2)
	mixed, share := ports[0], ports[1]
	for _, layout := range []struct {
		name  string
		mixed int
	}{{"openweir-share-port", mixed}, {"mixed-port", share}} {
		for network, occupy := range map[string]func() (io.Closer, error){
			"tcp": func() (io.Closer, error) { return net.Listen("tcp", fmt.Sprintf(":%d", share)) },
			"udp": func() (io.Closer, error) { return net.ListenPacket("udp", fmt.Sprintf(":%d", share)) },
		} {
			t.Run(layout.name+" "+network, func(t *testing.T) {
				engine := openEngine(t, admission.TunOwned)
				if _, err := engine.Start(sharing(layout.mixed, share)); err != nil {
					t.Fatal(err)
				}
				late, err := admitProfile(sharing(layout.mixed, share, askLogin), admission.Host{Tun: admission.TunOwned})
				if err != nil {
					t.Fatal(err)
				}
				engine.prepareShare(late.cfg)
				if layout.mixed != share && !listening(layout.mixed) {
					t.Error("the app's own port closed as well")
				}
				holder, err := occupy()
				if err != nil {
					t.Fatal(err)
				}
				defer holder.Close()
				engine.applyRuntime(late, nil)
				refused := func(err error) {
					t.Helper()
					var inbound *InboundError
					if !errors.As(err, &inbound) || !slices.Equal(inbound.Missing, []string{fmt.Sprintf("%s %d", layout.name, share)}) {
						t.Errorf("a shared port that did not open again = %v", err)
					}
				}
				refused(engine.checkApplied(late.cfg))
				_, err = engine.Reload(sharing(layout.mixed, share, askLogin))
				refused(err)
				holder.Close()
				if _, err := engine.Reload(sharing(layout.mixed, share, askLogin)); err != nil || !listening(share) {
					t.Errorf("once it is free: %v, open %v", err, listening(share))
				}
			})
		}
	}
}

// ruleRecorder notes who needs no login when mihomo opens the listener.
type ruleRecorder struct {
	C.InboundListener
	skipped []netip.Prefix
}

func (r *ruleRecorder) Listen(tunnel C.Tunnel) error {
	r.skipped = inbound.SkipAuthPrefixes()
	return r.InboundListener.Listen(tunnel)
}

func TestSharedPortOpensWithTheNewAccessRules(t *testing.T) {
	ports := freePorts(t, 2)
	engine := openEngine(t, admission.TunOwned)
	if _, err := engine.Start(sharing(ports[0], ports[1], askFewer)); err != nil {
		t.Fatal(err)
	}
	next, err := admitProfile(sharing(ports[0], ports[1], askLogin), admission.Host{Tun: admission.TunOwned})
	if err != nil {
		t.Fatal(err)
	}
	recorder := &ruleRecorder{InboundListener: next.cfg.Listeners[admission.ShareListener]}
	next.cfg.Listeners[admission.ShareListener] = recorder
	engine.applyRuntime(next, nil)
	if want := next.cfg.General.SkipAuthPrefixes; len(want) != 2 || !slices.Equal(recorder.skipped, want) {
		t.Errorf("the port opened while %v needed no login, want %v", recorder.skipped, want)
	}
}
