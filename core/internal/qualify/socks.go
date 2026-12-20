package qualify

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"io"
	"net"
	"net/netip"
	"sync/atomic"
	"time"

	"github.com/metacubex/mihomo/transport/socks5"
)

type proxy struct {
	address string
	reached atomic.Bool
}

func loopback(addr string) bool {
	a, err := netip.ParseAddrPort(addr)
	return err == nil && a.Addr().IsLoopback() && a.Port() != 0
}

func (p *proxy) open(target string, cmd byte) (*net.TCPConn, socks5.Addr, error) {
	conn, err := net.DialTimeout("tcp", p.address, 5*time.Second)
	if err != nil {
		return nil, nil, err
	}
	p.reached.Store(true)
	c := conn.(*net.TCPConn)
	c.SetDeadline(time.Now().Add(10 * time.Second))
	addr, err := handshake(c, target, cmd)
	if err != nil {
		c.Close()
		return nil, nil, err
	}
	return c, addr, nil
}

func handshake(c io.ReadWriter, target string, cmd byte) (socks5.Addr, error) {
	var header [3]byte
	if _, err := c.Write([]byte{5, 1, 0}); err != nil {
		return nil, err
	}
	if _, err := io.ReadFull(c, header[:2]); err != nil {
		return nil, err
	}
	if header[0] != 5 || header[1] != 0 {
		return nil, fmt.Errorf("SOCKS5 no-auth refused")
	}
	addr := socks5.ParseAddr(target)
	if addr == nil {
		return nil, fmt.Errorf("bad SOCKS address %q", target)
	}
	if _, err := c.Write(append([]byte{5, cmd, 0}, addr...)); err != nil {
		return nil, err
	}
	if _, err := io.ReadFull(c, header[:]); err != nil {
		return nil, err
	}
	if header != [3]byte{5, 0, 0} {
		return nil, fmt.Errorf("SOCKS5 reply %v", header)
	}
	return socks5.ReadAddr0(c)
}

func (m *measurement) echo() (*net.TCPConn, error) {
	return m.openEcho('E')
}

func (m *measurement) openEcho(mode byte) (*net.TCPConn, error) {
	c, _, err := m.proxy.open(m.info.Target, socks5.CmdConnect)
	if err != nil {
		return nil, err
	}
	if err = roundTrip(c, []byte{mode, 'x'}, make([]byte, 1)); err != nil {
		c.Close()
		return nil, err
	}
	return c, nil
}

func roundTrip(c io.ReadWriter, data, reply []byte) error {
	if _, err := c.Write(data); err != nil {
		return err
	}
	if _, err := io.ReadFull(c, reply); err != nil {
		return err
	}
	if !bytes.Equal(reply, data[len(data)-len(reply):]) {
		return fmt.Errorf("echo mismatch")
	}
	return nil
}

func (m *measurement) associate() (*net.TCPConn, *net.UDPConn, error) {
	ctrl, bound, err := m.proxy.open("0.0.0.0:0", socks5.CmdUDPAssociate)
	if err != nil {
		return nil, nil, err
	}
	addr := bound.UDPAddr()
	if addr == nil || addr.Port == 0 {
		ctrl.Close()
		return nil, nil, fmt.Errorf("bad UDP bind address")
	}
	if addr.IP.IsUnspecified() {
		addr.IP = ctrl.RemoteAddr().(*net.TCPAddr).IP
	}
	if !addr.IP.IsLoopback() {
		ctrl.Close()
		return nil, nil, fmt.Errorf("non-loopback UDP relay")
	}
	c, err := net.DialUDP("udp", nil, addr)
	if err != nil {
		ctrl.Close()
		return nil, nil, err
	}
	return ctrl, c, nil
}

func udpEcho(c *net.UDPConn, packet, body, buf []byte, id uint32) (float64, error) {
	body[0] = 'E'
	binary.BigEndian.PutUint32(body[5:], id)
	start := time.Now()
	c.SetDeadline(start.Add(time.Second))
	if _, err := c.Write(packet); err != nil {
		return 0, err
	}
	for {
		n, err := c.Read(buf)
		if err != nil {
			return 0, err
		}
		_, payload, err := socks5.DecodeUDPPacket(buf[:n])
		if err != nil {
			return 0, err
		}
		if bytes.Equal(payload, body) {
			return float64(time.Since(start)) / 1e3, nil
		}
	}
}
