package qualify

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const budgetJSON = `{
 "metrics":{"down_mbps":{"*":{">=":100},"rtt0":{">=":200},"why":"minimum rate"},"setup_ms_p50":{"*":{"<=":50}}},
 "classes":{"slow":{"protocols":["sudoku"],"metrics":{"down_mbps":{"rtt0":{">=":20}}}},"unjudged":{"protocols":["mieru-udp"],"metrics":{"down_mbps":{"rtt0":null}}}},
 "tolerance":{"higher":0.15,"lower":0.20,"floor":{"_ms":0.5,"_us":200,"_mbps":5,"threads":2,"_pct":2}}
}`

func testBudgets(t *testing.T) budgets {
	t.Helper()
	var b budgets
	if err := json.Unmarshal([]byte(budgetJSON), &b); err != nil {
		t.Fatal(err)
	}
	return b
}

func TestBudgets(t *testing.T) {
	b := testBudgets(t)
	for _, tc := range []struct {
		k    key
		v    float64
		pass bool
	}{
		{key{"ss", "down_mbps", "rtt0"}, 199, false},
		{key{"ss", "down_mbps", "rtt50"}, 100, true},
		{key{"ss", "setup_ms_p50", "rtt50"}, 51, false},
		{key{"sudoku", "down_mbps", "rtt0"}, 20, true},
		{key{"sudoku", "down_mbps", "rtt0"}, 19, false},
		{key{"sudoku", "down_mbps", "rtt50"}, 99, false},
		{key{"sudoku", "down_mbps", "rtt50"}, 100, true},
		{key{"mieru-udp", "down_mbps", "rtt0"}, 1, true},
		{key{"mieru-udp", "down_mbps", "rtt50"}, 99, false},
	} {
		_, pass, err := b.budget(tc.k, tc.v)
		if err != nil || pass != tc.pass {
			t.Errorf("%v: pass=%v err=%v", tc, pass, err)
		}
	}
}

func TestTolerance(t *testing.T) {
	b := testBudgets(t)
	for _, tc := range []struct {
		name     string
		now, old float64
		want     string
	}{
		{"down_mbps", 85, 100, "pass"}, {"up_mbps", 84, 100, "regressed"}, {"down4_mbps", 116, 100, "improved"},
		{"udp_mbps", 5, 10, "pass"}, {"setup_ms_p50", 1.5, 1, "pass"}, {"setup_ms_p99", 1.6, 1, "regressed"},
		{"rtt_us_p50", 210, 10, "pass"}, {"rtt_us_p99", 1200, 1000, "pass"}, {"rtt_us_p99", 700, 1000, "improved"},
		{"threads_idle", 3, 1, "pass"}, {"leak_threads", 3, 0, "regressed"}, {"cpu_pct_per_100mbps", 3, 1, "pass"},
	} {
		if got := b.compare(tc.name, tc.now, tc.old); got != tc.want {
			t.Errorf("%v: %s", tc, got)
		}
	}
}

func TestVerdicts(t *testing.T) {
	b := testBudgets(t)
	line := func(metrics map[string]float64) Result {
		return Result{Protocol: "ss", Condition: "rtt0", Metrics: metrics}
	}
	old := line(map[string]float64{"down_mbps": 300, "up_mbps": 100, "gone": 1, "same": 12, "latency": 100})
	now := line(map[string]float64{"down_mbps": 190, "up_mbps": 80, "same": 12, "latency": 50, "fresh": 2})
	now.Errors = []string{"udp_mbps: timeout"}
	var out bytes.Buffer
	failed, err := report(&out, b, []Result{now}, []Result{old})
	if !failed || err != nil {
		t.Fatalf("failed=%t err=%v", failed, err)
	}
	for _, want := range []string{"fail", "pass", "regressed", "improved", "new", "missing", "error"} {
		if !strings.Contains(out.String(), "| "+want+" |") {
			t.Errorf("missing %s in %s", want, out.String())
		}
	}
	for _, tc := range []struct {
		metric string
		value  float64
		fail   bool
	}{{"down_mbps", 150, true}, {"up_mbps", 80, true}, {"up_mbps", 120, false}} {
		failed, err = report(&out, b, []Result{line(map[string]float64{tc.metric: tc.value})}, []Result{old})
		if err != nil || failed != tc.fail {
			t.Errorf("%v: %t %v", tc, failed, err)
		}
	}
}

func TestUpdateBaseline(t *testing.T) {
	dir := t.TempDir()
	budget, base, file := filepath.Join(dir, "budgets.json"), filepath.Join(dir, "baseline.json"), filepath.Join(dir, "results.jsonl")
	for path, data := range map[string]string{budget: budgetJSON, file: `{"kernel":"go","protocol":"ss","condition":"rtt0","metrics":{"down_mbps":201}}`} {
		if err := os.WriteFile(path, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	var out bytes.Buffer
	for _, update := range []bool{true, false} {
		failed, err := Check(&out, budget, base, []string{file}, update, "test-version")
		if err != nil || failed {
			t.Fatalf("failed=%t err=%v", failed, err)
		}
	}
	var got baseline
	if err := readJSON(base, &got); err != nil {
		t.Fatal(err)
	}
	if got.Kernel != "go" || got.Version != "test-version" || got.Machine == "" || got.Date == "" || len(got.Results) != 1 || got.Results[0].Metrics["down_mbps"] != 201 || !strings.Contains(out.String(), "| pass |") {
		t.Fatalf("%+v\n%s", got, out.String())
	}
}
