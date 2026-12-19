package qualify

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"math"
	"os"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
)

type Result struct {
	Kernel    string             `json:"kernel"`
	Protocol  string             `json:"protocol"`
	Condition string             `json:"condition"`
	Metrics   map[string]float64 `json:"metrics"`
	Skipped   map[string]string  `json:"skipped"`
	Errors    []string           `json:"errors"`
}
type baseline struct {
	Kernel  string   `json:"kernel"`
	Version string   `json:"version"`
	Machine string   `json:"machine"`
	Date    string   `json:"date"`
	Results []Result `json:"results"`
}

type limits map[string]map[string]json.RawMessage
type budgets struct {
	Metrics limits
	Classes map[string]struct {
		Protocols []string
		Metrics   limits
	}
	Tolerance struct {
		Higher, Lower float64
		Floor         map[string]float64
	}
}
type key struct{ protocol, metric, condition string }
type reading struct {
	value   float64
	problem string
}

func indexed(lines []Result) map[key]reading {
	all := map[key]reading{}
	for _, line := range lines {
		for metric, v := range line.Metrics {
			all[key{line.Protocol, metric, line.Condition}] = reading{value: v}
		}
		for _, msg := range line.Errors {
			metric, _, ok := strings.Cut(msg, ":")
			if !ok {
				metric = line.Condition
			}
			all[key{line.Protocol, metric, line.Condition}] = reading{problem: msg}
		}
	}
	return all
}

func (b budgets) budget(k key, value float64) (string, bool, error) {
	var entries []map[string]json.RawMessage
	for _, name := range slices.Sorted(maps.Keys(b.Classes)) {
		class := b.Classes[name]
		if override, ok := class.Metrics[k.metric]; ok && slices.Contains(class.Protocols, k.protocol) {
			entries = append(entries, override)
		}
	}
	entries = append(entries, b.Metrics[k.metric])
	var raw json.RawMessage
	for _, condition := range []string{k.condition, "*"} {
		for _, entry := range entries {
			if raw == nil {
				raw = entry[condition]
			}
		}
	}
	if raw == nil || string(raw) == "null" {
		return "—", true, nil
	}
	var bound map[string]float64
	if err := json.Unmarshal(raw, &bound); err != nil {
		return "", false, err
	}
	if len(bound) == 1 {
		if v, ok := bound[">="]; ok {
			return fmt.Sprintf(">= %g", v), value >= v, nil
		}
		if v, ok := bound["<="]; ok {
			return fmt.Sprintf("<= %g", v), value <= v, nil
		}
	}
	return "", false, fmt.Errorf("invalid budget for %s: %s", k.metric, raw)
}

func (b budgets) compare(metric string, value, previous float64) string {
	t := b.Tolerance
	delta := value - previous
	tolerance := t.Lower
	if strings.HasSuffix(metric, "_mbps") || metric == "half_close" {
		delta = -delta
		tolerance = t.Higher
	}
	unit := metric
	for _, suffix := range []string{"_p50", "_p99", "_idle", "_load", "_per_100mbps"} {
		unit = strings.TrimSuffix(unit, suffix)
	}
	floor := 0.0
	for suffix, v := range t.Floor {
		if strings.HasSuffix(unit, suffix) {
			floor = v
			break
		}
	}
	if math.Abs(delta) <= max(floor, math.Abs(previous)*tolerance) {
		return "pass"
	}
	if delta > 0 {
		return "regressed"
	}
	return "improved"
}

func report(w io.Writer, b budgets, now, old []Result) (bool, error) {
	current, previous := indexed(now), indexed(old)
	keys := make([]key, 0, len(current))
	for k := range current {
		keys = append(keys, k)
	}
	for k, v := range previous {
		if _, ok := current[k]; !ok && v.problem == "" {
			keys = append(keys, k)
		}
	}
	sort.Slice(keys, func(i, j int) bool {
		a, c := keys[i], keys[j]
		if a.protocol != c.protocol {
			return a.protocol < c.protocol
		}
		if a.metric != c.metric {
			return a.metric < c.metric
		}
		return a.condition < c.condition
	})
	failed := false
	last := ""
	for _, k := range keys {
		if last != k.protocol {
			fmt.Fprintf(w, "\n## %s\n\n| metric | condition | value | budget | baseline | verdict |\n|---|---|---:|---:|---:|---|\n", k.protocol)
			last = k.protocol
		}
		v, ok := current[k]
		base, known := previous[k]
		known = known && base.problem == ""
		limit, pass, err := b.budget(k, v.value)
		if err != nil {
			return false, err
		}
		value, before := "—", "—"
		if ok {
			value = number(v.value)
		}
		if known {
			before = number(base.value)
		}
		var verdict string
		switch {
		case !ok:
			verdict = "missing"
		case v.problem != "":
			verdict = "error"
			failed = true
			value = strings.NewReplacer("|", "\\|", "\n", " ").Replace(v.problem)
		case !pass:
			verdict = "fail"
			failed = true
		case !known:
			verdict = "new"
		default:
			verdict = b.compare(k.metric, v.value, base.value)
			if verdict == "regressed" {
				failed = true
			}
		}
		fmt.Fprintf(w, "| %s | %s | %s | %s | %s | %s |\n", k.metric, k.condition, value, limit, before, verdict)
	}
	return failed, nil
}

func number(v float64) string {
	switch a := math.Abs(v); {
	case a >= 100 || a == math.Trunc(a):
		return strconv.FormatFloat(v, 'f', 0, 64)
	case a >= 1:
		return strconv.FormatFloat(v, 'f', 2, 64)
	}
	return strconv.FormatFloat(v, 'f', 3, 64)
}

func readJSON(path string, dst any) error {
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	if err = json.Unmarshal(data, dst); err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	return nil
}

func readResults(file string) ([]Result, error) {
	f, err := os.Open(file)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	var results []Result
	s := bufio.NewScanner(f)
	for s.Scan() {
		if strings.TrimSpace(s.Text()) == "" {
			continue
		}
		var r Result
		if err = json.Unmarshal(s.Bytes(), &r); err != nil {
			return nil, fmt.Errorf("%s: %w", file, err)
		}
		if r.Kernel == "" || r.Protocol == "" || r.Condition == "" {
			return nil, fmt.Errorf("%s: incomplete result", file)
		}
		results = append(results, r)
	}
	return results, s.Err()
}

func Check(w io.Writer, budgetPath, basePath string, files []string, update bool, version string) (bool, error) {
	var b budgets
	if err := readJSON(budgetPath, &b); err != nil {
		return false, err
	}
	var base baseline
	if err := readJSON(basePath, &base); err != nil && !errors.Is(err, os.ErrNotExist) {
		return false, err
	}
	var results []Result
	for _, file := range files {
		lines, err := readResults(file)
		if err != nil {
			return false, err
		}
		results = append(results, lines...)
	}
	if len(results) == 0 {
		return false, errors.New("no results")
	}
	kernel := results[0].Kernel
	if base.Kernel != "" && base.Kernel != kernel {
		return false, errors.New("baseline kernel mismatch")
	}
	for _, r := range results {
		if r.Kernel != kernel {
			return false, errors.New("mixed kernels")
		}
	}
	failed, err := report(w, b, results, base.Results)
	if err != nil || !update {
		return failed, err
	}
	if version == "" {
		return false, errors.New("-update-baseline requires -version")
	}
	next := baseline{kernel, version, machine(), time.Now().Format(time.DateOnly), results}
	data, err := json.MarshalIndent(next, "", "  ")
	if err != nil {
		return false, err
	}
	return failed, os.WriteFile(basePath, append(data, '\n'), 0644)
}
