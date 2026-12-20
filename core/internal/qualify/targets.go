package qualify

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/binary"
	"encoding/pem"
	"io"
	"math/big"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"

	N "github.com/metacubex/mihomo/common/net"
	C "github.com/metacubex/mihomo/constant"
)

const local = "127.0.0.1:0"

func certificate(dir string) (tls.Certificate, error) {
	var zero tls.Certificate
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return zero, err
	}
	template := &x509.Certificate{
		SerialNumber: big.NewInt(1),
		DNSNames:     []string{"qualify.test"},
		IPAddresses:  []net.IP{net.IPv4(127, 0, 0, 1)},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(24 * time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, template, template, &k.PublicKey, k)
	if err != nil {
		return zero, err
	}
	raw, err := x509.MarshalECPrivateKey(k)
	if err != nil {
		return zero, err
	}
	cert := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	key := pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: raw})
	if err = os.WriteFile(filepath.Join(dir, "cert.pem"), cert, 0644); err != nil {
		return zero, err
	}
	if err = os.WriteFile(filepath.Join(dir, "key.pem"), key, 0600); err != nil {
		return zero, err
	}
	return tls.X509KeyPair(cert, key)
}

func accept(l net.Listener, handle func(net.Conn)) {
	for {
		c, err := l.Accept()
		if err != nil {
			return
		}
		go func() { defer c.Close(); handle(c) }()
	}
}

type zeros struct{}

func (zeros) Read(b []byte) (int, error) { clear(b); return len(b), nil }

func target(c net.Conn) {
	var mode [1]byte
	if _, err := io.ReadFull(c, mode[:]); err != nil {
		return
	}
	switch mode[0] {
	case 'D':
		var n uint64
		if binary.Read(c, binary.BigEndian, &n) == nil {
			io.CopyN(c, zeros{}, int64(n))
		}
	case 'U':
		upload(c)
	case 'R':
		// Resource probes exchange two bytes. The second ends the session
		// even on transports that cannot signal a TCP half-close.
		io.CopyN(c, c, 2)
	case 'E':
		io.Copy(c, c)
	}
}

// upload reports the bytes received every 20 ms, so the sender needs no half-close to learn the total.
func upload(c net.Conn) {
	var count atomic.Int64
	var mu sync.Mutex
	report := func(n int64) error {
		mu.Lock()
		defer mu.Unlock()
		return binary.Write(c, binary.BigEndian, uint64(n))
	}
	done := make(chan struct{})
	defer close(done)
	go func() {
		tick := time.NewTicker(20 * time.Millisecond)
		defer tick.Stop()
		var last int64
		for {
			select {
			case <-done:
				return
			case <-tick.C:
			}
			if n := count.Load(); n != last {
				last = n
				if report(n) != nil {
					return
				}
			}
		}
	}()
	buf := make([]byte, 64<<10)
	for {
		n, err := c.Read(buf)
		count.Add(int64(n))
		if err != nil {
			break
		}
	}
	report(count.Load())
}

type flow struct {
	Datagrams int64 `json:"datagrams"`
	Bytes     int64 `json:"bytes"`
}

func (p *peer) udpTarget(c *net.UDPConn) {
	b := make([]byte, 65535)
	for {
		n, a, err := c.ReadFromUDPAddrPort(b)
		if err != nil {
			return
		}
		if n == 0 {
			continue
		}
		if b[0] == 'E' {
			c.WriteToUDPAddrPort(b[:n], a)
		}
		if b[0] == 'S' && n >= 5 {
			id := binary.BigEndian.Uint32(b[1:5])
			p.mu.Lock()
			f := p.flows[id]
			f.Datagrams++
			f.Bytes += int64(n)
			p.flows[id] = f
			p.mu.Unlock()
		}
	}
}

func (p *peer) NatTable() C.NatTable { return nil }
func (p *peer) HandleTCPConn(c net.Conn, m *C.Metadata) {
	defer c.Close()
	addr := p.tcp
	if m.Type == C.INNER && m.RemoteAddress() == p.dest {
		addr = p.dest
	} else {
		p.record(m, "tcp")
	}
	remote, err := net.Dial("tcp4", addr)
	if err == nil {
		N.Relay(c, remote)
	}
}

type sessionKey struct{ in, src, local, dst string }

func (p *peer) HandleUDPPacket(packet C.UDPPacket, m *C.Metadata) {
	defer packet.Drop()
	p.record(m, "udp")
	key := sessionKey{m.InName, m.SourceAddress(), packet.LocalAddr().String(), m.RemoteAddress()}
	p.mu.Lock()
	c := p.sessions[key]
	if c == nil && !p.closed {
		var err error
		c, err = net.DialUDP("udp4", nil, p.udp)
		if err == nil {
			p.sessions[key] = c
			ip := m.DstIP.Unmap()
			if !ip.IsValid() {
				ip = netip.MustParseAddr("127.0.0.1")
			}
			from := net.UDPAddrFromAddrPort(netip.AddrPortFrom(ip, m.DstPort))
			go func() {
				defer c.Close()
				defer func() { p.mu.Lock(); delete(p.sessions, key); p.mu.Unlock() }()
				b := make([]byte, 65535)
				for {
					n, err := c.Read(b)
					if err != nil {
						return
					}
					packet.WriteBack(b[:n], from)
				}
			}()
		}
	}
	p.mu.Unlock()
	if c != nil {
		c.SetReadDeadline(time.Now().Add(time.Minute))
		c.Write(packet.Data())
	}
}
