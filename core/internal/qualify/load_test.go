package qualify

import (
	"flag"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLoadFlags(t *testing.T) {
	required := strings.Fields("-peer peer -proxy 127.0.0.1:1080 -pid 42 -kernel go -protocol ss -out results.jsonl -label many")
	parse := func(args []string) (loadOptions, error) {
		return parseLoad(flag.NewFlagSet("load", flag.ContinueOnError), args)
	}
	o, err := parse(required)
	if err != nil || o.conns != 8 || o.seconds != 5 || o.dir != "down" || o.condition.RTT != 50 || o.label != "many" || o.target(0, "7000") != "target.qualify.test:7000" {
		t.Fatalf("defaults: %+v, %v", o, err)
	}
	for i := 0; i < len(required); i += 2 {
		if _, err := parse(append(required[:i:i], required[i+2:]...)); err == nil {
			t.Errorf("accepted missing %s", required[i])
		}
	}
	for _, extra := range []string{"-pid 0", "-conns 0", "-seconds -1", "-dir both", "-condition rtt1", "-condition rtt0-loss1", "-condition rtt0,rtt50", "-hosts a,,b", "-hosts a:80", "-label=", "extra"} {
		if _, err := parse(append(required, strings.Fields(extra)...)); err == nil {
			t.Errorf("accepted %q", extra)
		}
	}
}

func TestLoadTargets(t *testing.T) {
	args := strings.Fields("-peer peer -proxy 127.0.0.1:1080 -pid 42 -kernel go -protocol ss -out results.jsonl -label many -hosts a.test,b.test -conns 3 -seconds 2 -condition rtt200 -dir up")
	o, err := parseLoad(flag.NewFlagSet("load", flag.ContinueOnError), args)
	if err != nil || o.conns != 3 || o.seconds != 2 || o.dir != "up" || o.condition.RTT != 200 {
		t.Fatalf("options: %+v, %v", o, err)
	}
	for i, want := range []string{"a.test:8123", "b.test:8123", "a.test:8123"} {
		if got := o.target(i, "8123"); got != want {
			t.Errorf("connection %d: got %s, want %s", i, got, want)
		}
	}
}

func TestLoadCondition(t *testing.T) {
	p := &peer{relays: map[string]*relay{"ss": {}, "hy2": {}}}
	handler := p.control()
	set := func(path, body string) {
		t.Helper()
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("POST", path, strings.NewReader(body)))
		if w.Code != 200 {
			t.Fatalf("%s: %d", path, w.Code)
		}
	}
	set("/condition", `{"rtt_ms":50}`)
	set("/condition?protocol=ss", `{"rtt_ms":200}`)
	if p.relays["ss"].current.Load().RTT != 200 || p.relays["hy2"].current.Load().RTT != 50 {
		t.Fatal("condition should change only for ss")
	}
}

func TestMeasurementConditionIsolation(t *testing.T) {
	p := &peer{relays: map[string]*relay{"a+b": {}, "other": {}}}
	server := httptest.NewServer(p.control())
	defer server.Close()
	m := measurement{Options: Options{Protocol: "a+b"}}
	m.info.Control = server.Listener.Addr().String()
	p.relays["other"].current.Store(&condition{RTT: 50})
	for _, c := range []condition{{RTT: 200, Loss: 1}, {}} {
		if err := m.setCondition(c); err != nil {
			t.Fatal(err)
		}
		if *p.relays["a+b"].current.Load() != c || p.relays["other"].current.Load().RTT != 50 {
			t.Fatalf("conditions leaked while setting %+v", c)
		}
	}
	p.relays["a+b"].up.bytes.Store(123)
	p.relays["other"].up.bytes.Store(456)
	if counts, err := m.counts(); err != nil || counts.Up != 123 {
		t.Fatalf("read counters: %+v, %v", counts, err)
	}
	if err := m.reset(); err != nil {
		t.Fatal(err)
	}
	if p.relays["a+b"].up.bytes.Load() != 0 || p.relays["other"].up.bytes.Load() != 456 {
		t.Fatal("reset affected the wrong relay")
	}
}
