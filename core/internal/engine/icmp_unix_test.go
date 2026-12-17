//go:build !windows

package engine

import (
	"testing"

	"golang.org/x/net/icmp"
	"golang.org/x/net/ipv4"
	"golang.org/x/net/ipv6"
)

func TestEchoReply(t *testing.T) {
	token := []byte("probe")
	for proto, kind := range map[int]icmp.Type{1: ipv4.ICMPTypeEchoReply, 58: ipv6.ICMPTypeEchoReply} {
		m := icmp.Message{Type: kind, Body: &icmp.Echo{ID: 42, Seq: 1, Data: token}}
		b, err := m.Marshal(nil)
		if err != nil {
			t.Fatal(err)
		}
		if !echoReply(b, proto, kind, token) || echoReply(b, proto, kind, []byte("stale")) || echoReply(b[:4], proto, kind, token) {
			t.Fatalf("bad match for %v", kind)
		}
		if proto == 1 {
			header := make([]byte, 20)
			header[0] = 0x45
			if !echoReply(append(header, b...), proto, kind, token) {
				t.Fatal("IPv4 header")
			}
		}
	}
}
