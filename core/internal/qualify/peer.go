package qualify

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/metacubex/mihomo/listener"
	"github.com/metacubex/mihomo/log"
	"go.yaml.in/yaml/v3"
)

type protocol struct {
	Name    string `json:"name"`
	UDP     bool   `json:"udp"`
	Carrier string `json:"carrier"`
}
type sink struct {
	Name   string `json:"name"`
	Server string `json:"server"`
	Port   int    `json:"port"`
}
type unsupported struct {
	Name   string `json:"name"`
	Reason string `json:"reason"`
}
type manifest struct {
	Control   string        `json:"control"`
	Target    string        `json:"target"`
	UDPTarget string        `json:"udp_target"`
	Protocols []protocol    `json:"protocols"`
	Unserved  []unsupported `json:"unserved"`
	Sinks     []sink        `json:"sinks"`
}

type peer struct {
	tcp, dest string
	udp       *net.UDPAddr
	current   atomic.Pointer[condition]
	relays    map[string]*relay
	listeners []io.Closer
	mu        sync.Mutex
	closed    bool
	sessions  map[sessionKey]*net.UDPConn
	flows     map[uint32]flow
	routes    []routeRun
}

func (p *peer) close() {
	p.mu.Lock()
	p.closed = true
	for _, c := range p.sessions {
		c.Close()
	}
	p.mu.Unlock()
	for i := len(p.listeners) - 1; i >= 0; i-- {
		p.listeners[i].Close()
	}
}

func (p *peer) listen() (net.Listener, error) {
	l, err := net.Listen("tcp4", local)
	if err == nil {
		p.listeners = append(p.listeners, l)
	}
	return l, err
}

func sockets(tcp, udp bool) (net.Listener, *net.UDPConn, int, error) {
	for range 20 {
		var l net.Listener
		var u *net.UDPConn
		var err error
		addr := local
		if tcp {
			l, err = net.Listen("tcp4", local)
			if err != nil {
				return nil, nil, 0, err
			}
			addr = l.Addr().String()
		}
		if udp {
			a, _ := net.ResolveUDPAddr("udp4", addr)
			u, err = net.ListenUDP("udp4", a)
			if err != nil {
				if l == nil {
					return nil, nil, 0, err
				}
				l.Close()
				continue
			}
			return l, u, u.LocalAddr().(*net.UDPAddr).Port, nil
		}
		return l, nil, l.Addr().(*net.TCPAddr).Port, nil
	}
	return nil, nil, 0, errors.New("no shared TCP/UDP port")
}

func (p *peer) inbound(in map[string]any, tcp, udp bool) (int, error) {
	l, u, port, err := sockets(tcp, udp)
	if err != nil {
		return 0, err
	}
	if l != nil {
		l.Close()
	}
	if u != nil {
		u.Close()
	}
	in["port"] = port
	server, err := listener.ParseListener(in)
	if err != nil {
		return 0, err
	}
	if err = server.Listen(p); err != nil {
		return 0, err
	}
	p.listeners = append(p.listeners, server)
	return port, nil
}

func (p *peer) serve(v variant, cert, key string) (map[string]any, error) {
	in, out, err := v.configs(p.dest)
	if err != nil {
		return nil, err
	}
	if in["certificate"] != nil {
		in["certificate"], in["private-key"] = cert, key
	}
	tcp, udp := v.dual || v.carrier == "tcp", v.dual || v.carrier == "udp"
	port, err := p.inbound(in, tcp, udp)
	if err != nil {
		return nil, err
	}
	l, u, front, err := sockets(tcp, udp)
	if err != nil {
		return nil, err
	}
	r := &relay{current: &p.current, server: fmt.Sprintf("127.0.0.1:%d", port)}
	r.up.seed, r.down.seed = 42, 43
	if v.name == "socks5" {
		r.socksPort = front
	}
	p.relays[v.name] = r
	if l != nil {
		p.listeners = append(p.listeners, l)
		go accept(l, r.tcp)
	}
	if u != nil {
		p.listeners = append(p.listeners, u)
		go r.udp(u)
	}
	out["port"] = front
	return out, nil
}

func writeNodes(dir, file string, nodes []map[string]any) error {
	data, err := yaml.Marshal(map[string]any{"proxies": nodes})
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, file), data, 0600)
}

func Peer(ctx context.Context, dir, names string) error {
	defer log.SetLevel(log.Level())
	log.SetLevel(log.SILENT)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	pair, err := certificate(dir)
	if err != nil {
		return err
	}
	cert := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: pair.Certificate[0]})
	key, err := os.ReadFile(filepath.Join(dir, "key.pem"))
	if err != nil {
		return err
	}
	p := &peer{sessions: map[sessionKey]*net.UDPConn{}, flows: map[uint32]flow{}, relays: map[string]*relay{}, routes: []routeRun{}}
	defer p.close()
	p.current.Store(&condition{})
	tcp, err := p.listen()
	if err != nil {
		return err
	}
	p.tcp = tcp.Addr().String()
	go accept(tcp, target)
	_, u, _, err := sockets(false, true)
	if err != nil {
		return err
	}
	p.listeners = append(p.listeners, u)
	p.udp = u.LocalAddr().(*net.UDPAddr)
	go p.udpTarget(u)
	dest, err := p.listen()
	if err != nil {
		return err
	}
	p.dest = dest.Addr().String()
	go accept(tls.NewListener(dest, &tls.Config{Certificates: []tls.Certificate{pair}, NextProtos: []string{"h2", "http/1.1"}}), func(c net.Conn) {
		c.SetDeadline(time.Now().Add(15 * time.Second))
		c.(*tls.Conn).Handshake()
		io.Copy(io.Discard, c)
	})
	info := manifest{Target: "target.qualify.test:7000", UDPTarget: "target.qualify.test:7001", Protocols: []protocol{}}
	for _, name := range strings.Fields("ssr hysteria wireguard naive nowhere ssh masque openvpn tailscale zerotier easytier gost-relay") {
		info.Unserved = append(info.Unserved, unsupported{name, "no mihomo inbound"})
	}
	var nodes, sinks []map[string]any
	selected := strings.Split(names, ",")
	for _, v := range variants {
		if names != "" && !slices.Contains(selected, v.name) {
			continue
		}
		out, err := p.serve(v, string(cert), string(key))
		if err != nil {
			return fmt.Errorf("%s: %w", v.name, err)
		}
		nodes = append(nodes, out)
		info.Protocols = append(info.Protocols, protocol{v.name, v.udp, v.carrier})
	}
	for _, letter := range "abcdef" {
		name := "sink-" + string(letter)
		port, err := p.inbound(map[string]any{"name": name, "type": "socks", "listen": "127.0.0.1", "udp": true}, true, true)
		if err != nil {
			return err
		}
		info.Sinks = append(info.Sinks, sink{name, "127.0.0.1", port})
		sinks = append(sinks, map[string]any{"name": name, "type": "socks5", "server": "127.0.0.1", "port": port, "udp": true})
	}
	control, err := p.listen()
	if err != nil {
		return err
	}
	info.Control = control.Addr().String()
	api := &http.Server{Handler: p.control(), ReadHeaderTimeout: 5 * time.Second}
	defer api.Close()
	stopped := make(chan error, 1)
	go func() { stopped <- api.Serve(control) }()
	if err = writeNodes(dir, "proxies.yaml", nodes); err != nil {
		return err
	}
	if err = writeNodes(dir, "sinks.yaml", sinks); err != nil {
		return err
	}
	data, err := json.MarshalIndent(info, "", "  ")
	if err != nil {
		return err
	}
	if err = os.WriteFile(filepath.Join(dir, "peer.json"), data, 0600); err != nil {
		return err
	}
	fmt.Println("READY", dir)
	select {
	case <-ctx.Done():
		return nil
	case err := <-stopped:
		return err
	}
}
