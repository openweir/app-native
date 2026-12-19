package qualify

import (
	"bytes"
	"flag"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/metacubex/mihomo/transport/socks5"
)

func TestPercentile(t *testing.T) {
	values := []float64{8, 4, 7, 3, 6, 2, 5, 1}
	if percentile(values, 50) != 4 || percentile(values, 99) != 8 {
		t.Fatalf("nearest rank: %v", values)
	}
	values = nil
	for i := 1; i <= 500; i++ {
		values = append(values, float64(i))
	}
	if percentile(values, 99) != 495 {
		t.Fatal("wrong p99")
	}
}

func TestMetricArithmetic(t *testing.T) {
	if handshakeRTTs(473) != 2.4 || lossPercent(75, 100) != 25 {
		t.Fatal("handshake or loss calculation")
	}
	if mbps(75000000, 3*time.Second) != 200 {
		t.Fatal("UDP rate")
	}
	if overhead(1250, 1000) != 25 {
		t.Fatal("wire overhead")
	}
	if cpuCost(2, 4, 300, 100) != 25 {
		t.Fatal("normalized CPU")
	}
	s, err := linuxSample("42 (name with ) spaces) S 1 2 3 4 5 6 7 8 9 10 125 25 99", "VmRSS:\t4096 kB\nThreads:\t7\n")
	if err != nil || s != (sample{4096, 7, 1.5}) {
		t.Fatalf("linux sample: %+v %v", s, err)
	}
}

func TestConditionsOnlyFlag(t *testing.T) {
	var o Options
	flags := flag.NewFlagSet("measure", flag.ContinueOnError)
	o.MeasureFlags(flags)
	if err := flags.Parse([]string{"-conditions-only"}); err != nil || !o.ConditionsOnly {
		t.Fatalf("conditions-only: %v, %v", o.ConditionsOnly, err)
	}
}

func TestConditions(t *testing.T) {
	all, err := scenarios(DefaultConditions, false)
	if err != nil || len(all) != 6 || all[5].RTT != 200 || all[5].Loss != 1 {
		t.Fatalf("%v: %v", all, err)
	}
	m := measurement{protocol: protocol{"ss", true, "tcp"}}
	r := m.result(all[3].name)
	m.run(r, all[3])
	if len(r.Metrics) != 0 || r.Skipped["udp_mbps"] != "tcp-loss-needs-os-netem" {
		t.Fatal(r)
	}
	quick, err := scenarios(DefaultConditions, true)
	if err != nil || len(quick) != 1 || quick[0].name != "rtt0" || quick[0].setup >= 50 {
		t.Fatal(quick, err)
	}
}

func TestSOCKSDomain(t *testing.T) {
	var sent bytes.Buffer
	reply := bytes.NewReader([]byte{5, 0, 5, 0, 0, 1, 127, 0, 0, 1, 0, 80})
	rw := struct {
		io.Reader
		io.Writer
	}{reply, &sent}
	addr, err := handshake(rw, "target.qualify.test:7000", socks5.CmdConnect)
	if err != nil || addr.String() != "127.0.0.1:80" {
		t.Fatal(addr, err)
	}
	want := append([]byte{5, 1, 0, 5, 1, 0, 3, 19}, []byte("target.qualify.test")...)
	if !bytes.Equal(sent.Bytes(), append(want, 0x1b, 0x58)) {
		t.Fatalf("request %x", sent.Bytes())
	}
}

func TestProtocolTable(t *testing.T) {
	seen := map[string]bool{}
	for _, v := range variants {
		in, out, err := v.configs("127.0.0.1:12345")
		if err != nil || seen[v.name] || in["name"] != v.name || out["name"] != v.name || in["port"] != nil || out["port"] != nil || strings.Contains(v.inbound+v.outbound, "bench.local") {
			t.Fatalf("%s: %v %v %v", v.name, in, out, err)
		}
		seen[v.name] = true
	}
	if len(seen) != 42 {
		t.Fatalf("%d variants", len(seen))
	}
}
