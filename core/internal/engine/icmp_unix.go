//go:build !windows

package engine

import (
	"bytes"
	"context"
	"crypto/rand"
	"net"
	"net/netip"
	"os"
	"time"

	"github.com/metacubex/mihomo/component/dialer"
	"golang.org/x/net/icmp"
	"golang.org/x/net/ipv4"
	"golang.org/x/net/ipv6"
	"golang.org/x/sys/unix"
)

func echo(ctx context.Context, ip netip.Addr, iface string, mark int) uint32 {
	family, proto, network := unix.AF_INET, 1, "ip4"
	var request, reply icmp.Type = ipv4.ICMPTypeEcho, ipv4.ICMPTypeEchoReply
	if ip.Is6() {
		family, proto, network = unix.AF_INET6, 58, "ip6"
		request, reply = ipv6.ICMPTypeEchoRequest, ipv6.ICMPTypeEchoReply
	}
	fd, err := unix.Socket(family, unix.SOCK_DGRAM, proto)
	var dst net.Addr = &net.UDPAddr{IP: ip.AsSlice()}
	if err != nil {
		fd, err = unix.Socket(family, unix.SOCK_RAW, proto)
		dst = &net.IPAddr{IP: ip.AsSlice()}
	}
	if err != nil {
		return 0
	}
	file := os.NewFile(uintptr(fd), "icmp")
	defer file.Close()
	if dialer.DefaultSocketHook != nil {
		raw, err := file.SyscallConn()
		if err != nil || dialer.DefaultSocketHook(network, ip.String(), raw) != nil {
			return 0
		}
	} else if bindProbe(fd, iface, ip.Is6(), mark) != nil {
		return 0
	}
	conn, err := net.FilePacketConn(file)
	if err != nil {
		return 0
	}
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	if deadline, ok := ctx.Deadline(); ok {
		conn.SetDeadline(deadline)
	}
	token := make([]byte, 16)
	rand.Read(token)
	message := icmp.Message{Type: request, Body: &icmp.Echo{ID: os.Getpid() & 65535, Seq: 1, Data: token}}
	packet, err := message.Marshal(nil)
	if err != nil {
		return 0
	}
	start := time.Now()
	if _, err = conn.WriteTo(packet, dst); err != nil {
		return 0
	}
	buf := make([]byte, 1500)
	for {
		n, _, err := conn.ReadFrom(buf)
		if err != nil {
			return 0
		}
		if echoReply(buf[:n], proto, reply, token) {
			return uint32(max(time.Since(start).Milliseconds(), 1))
		}
	}
}

func echoReply(data []byte, proto int, reply icmp.Type, token []byte) bool {
	if proto == 1 && len(data) >= 20 && data[0]>>4 == 4 {
		size := int(data[0]&15) * 4
		if size < 20 || size > len(data) {
			return false
		}
		data = data[size:]
	}
	m, err := icmp.ParseMessage(proto, data)
	if err != nil || m.Type != reply || m.Code != 0 {
		return false
	}
	body, ok := m.Body.(*icmp.Echo)
	return ok && bytes.Equal(body.Data, token)
}
