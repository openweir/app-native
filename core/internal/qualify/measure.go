package qualify

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"math"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

type Options struct {
	Peer, Proxy, Kernel, Protocol, Conditions, Out string
	PID                                            int
	Quick, ConditionsOnly                          bool
}

func (o *Options) MeasureFlags(flags *flag.FlagSet) {
	o.Flags(flags)
	flags.StringVar(&o.Conditions, "conditions", DefaultConditions, "comma-separated conditions")
	flags.BoolVar(&o.Quick, "quick", false, "short rtt0 run")
	flags.BoolVar(&o.ConditionsOnly, "conditions-only", false, "write only the condition rows: the kernel was started for these conditions alone")
}

type measurement struct {
	Options
	info      manifest
	protocol  protocol
	proxy     proxy
	resources *Result
}

func (m *measurement) result(name string) *Result {
	return &Result{m.Kernel, m.Protocol, name, map[string]float64{}, map[string]string{}, []string{}}
}
func (r *Result) fail(err error, metrics ...string) {
	for _, name := range metrics {
		r.Errors = append(r.Errors, name+": "+err.Error())
	}
}

func percentile(values []float64, p int) float64 {
	slices.Sort(values)
	return values[(len(values)*p+99)/100-1]
}

type scenario struct {
	name string
	condition
	setup, rtt int
}

const DefaultConditions = "rtt0,rtt50,rtt200,rtt0-loss1,rtt50-loss1,rtt200-loss1"

func scenarios(names string, quick bool) ([]scenario, error) {
	if quick {
		return []scenario{{"rtt0", condition{}, 5, 25}}, nil
	}
	if names == "" {
		names = DefaultConditions
	}
	var list []scenario
	for _, name := range strings.Split(names, ",") {
		s := scenario{name: name}
		base, loss := strings.CutSuffix(name, "-loss1")
		if loss {
			s.Loss = 1
		}
		switch base {
		case "rtt0":
			s.setup, s.rtt = 50, 500
		case "rtt50":
			s.RTT, s.setup, s.rtt = 50, 20, 50
		case "rtt200":
			s.RTT, s.setup, s.rtt = 200, 10, 20
		default:
			return nil, fmt.Errorf("unknown condition %q", name)
		}
		list = append(list, s)
	}
	return list, nil
}

func (m *measurement) reset() error {
	return m.request("/counters/reset?protocol="+url.QueryEscape(m.Protocol), struct{}{}, nil)
}

func (m *measurement) setCondition(c condition) error {
	return m.request("/condition?protocol="+url.QueryEscape(m.Protocol), c, nil)
}

func (m *measurement) counts() (counters, error) {
	var c counters
	err := m.request("/counters?protocol="+url.QueryEscape(m.Protocol), nil, &c)
	return c, err
}

func (m *measurement) handshake(r *Result) {
	const name = "handshake_bytes"
	resetErr := m.reset()
	c, err := m.echo()
	if err != nil {
		r.fail(err, name)
		return
	}
	c.Close()
	counts, err := m.counts()
	if err = errors.Join(resetErr, err); err != nil {
		r.fail(err, name)
		return
	}
	r.Metrics[name] = float64(counts.Up + counts.Down - 3)
}

// halfClose records whether a reply still arrives after the client closes its write side.
func (m *measurement) halfClose(r *Result) {
	c, err := m.echo()
	if err != nil {
		r.fail(err, "half_close")
		return
	}
	defer c.Close()
	c.SetDeadline(time.Now().Add(5 * time.Second))
	r.Metrics["half_close"] = 0
	if _, err = c.Write([]byte("y")); err != nil || c.CloseWrite() != nil {
		return
	}
	if data, err := io.ReadAll(c); err == nil && string(data) == "y" {
		r.Metrics["half_close"] = 1
	}
}

func handshakeRTTs(setupMS float64) float64 {
	return math.Round(setupMS/200*10) / 10
}

func (m *measurement) setup(r *Result, s scenario) {
	values := make([]float64, 0, s.setup)
	for range s.setup {
		start := time.Now()
		c, err := m.echo()
		if err != nil {
			r.fail(err, "setup_ms_p50", "setup_ms_p99")
			if s.name == "rtt200" {
				r.fail(err, "handshake_rtts")
			}
			return
		}
		values = append(values, float64(time.Since(start))/1e6)
		c.Close()
	}
	r.Metrics["setup_ms_p50"] = percentile(values, 50)
	r.Metrics["setup_ms_p99"] = percentile(values, 99)
	if s.name == "rtt200" {
		r.Metrics["handshake_rtts"] = handshakeRTTs(r.Metrics["setup_ms_p50"])
	}
}

func (m *measurement) latency(r *Result, s scenario) error {
	c, err := m.echo()
	if err != nil {
		return err
	}
	defer c.Close()
	data, reply := make([]byte, 64), make([]byte, 64)
	values := make([]float64, 0, s.rtt)
	for range s.rtt {
		c.SetDeadline(time.Now().Add(10 * time.Second))
		start := time.Now()
		if err = roundTrip(c, data, reply); err != nil {
			return err
		}
		values = append(values, float64(time.Since(start))/1e3)
	}
	r.Metrics["rtt_us_p50"] = percentile(values, 50)
	r.Metrics["rtt_us_p99"] = percentile(values, 99)
	r.Metrics["added_latency_us_p50"] = r.Metrics["rtt_us_p50"] - s.RTT*1000
	return nil
}

func (m *measurement) run(r *Result, s scenario) {
	metrics := []string{"setup_ms_p50", "setup_ms_p99", "rtt_us_p50", "rtt_us_p99", "added_latency_us_p50", "down_mbps", "up_mbps", "down4_mbps", "up4_mbps"}
	if m.protocol.UDP {
		metrics = append(metrics, "udp_mbps", "udp_loss_pct", "udp_rtt_us_p50")
	}
	if s.Loss > 0 && m.protocol.Carrier == "tcp" {
		for _, metric := range metrics {
			r.Skipped[metric] = "tcp-loss-needs-os-netem"
		}
		return
	}
	if s.name == "rtt200" {
		metrics = append(metrics, "handshake_rtts")
	}
	if s.name == "rtt0" {
		metrics = append(metrics, "wire_overhead_down_pct", "wire_overhead_up_pct")
	}
	if err := m.setCondition(s.condition); err != nil {
		if s.name == "rtt0" && !m.ConditionsOnly {
			m.resources.fail(err, "rss_load_mib", "threads_load", "cpu_pct_per_100mbps")
		}
		r.fail(err, metrics...)
		return
	}
	m.setup(r, s)
	if err := m.latency(r, s); err != nil {
		r.fail(err, "rtt_us_p50", "rtt_us_p99", "added_latency_us_p50")
	}
	m.throughput(r, s)
	if m.protocol.UDP {
		m.udp(r, s)
	}
}

func (m *measurement) prepare() error {
	if err := readJSON(filepath.Join(m.Peer, "peer.json"), &m.info); err != nil {
		return err
	}
	if !loopback(m.Proxy) || !loopback(m.info.Control) {
		return errors.New("expected loopback proxy and control addresses")
	}
	m.proxy.address = m.Proxy
	for _, v := range m.info.Protocols {
		if v.Name == m.Protocol {
			m.protocol = v
			break
		}
	}
	if m.protocol.Name == "" {
		return fmt.Errorf("protocol %q not served", m.Protocol)
	}
	return nil
}

func Measure(opts Options) (err error) {
	m := &measurement{Options: opts}
	if err = m.prepare(); err != nil {
		return err
	}
	list, err := scenarios(opts.Conditions, opts.Quick)
	if err != nil {
		return err
	}
	f, err := os.OpenFile(opts.Out, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0644)
	if err != nil {
		return err
	}
	defer f.Close()
	write := json.NewEncoder(f).Encode
	reset := func() error { return m.setCondition(condition{}) }
	if err = reset(); err != nil {
		return err
	}
	defer func() {
		if e := reset(); err == nil {
			err = e
		}
	}()
	cold := m.result("handshake")
	m.handshake(cold)
	if !m.proxy.reached.Load() {
		return fmt.Errorf("cannot reach proxy: %v", cold.Errors)
	}
	if !m.ConditionsOnly {
		m.halfClose(cold)
		if err = write(cold); err != nil {
			return err
		}
		m.resources = m.result("resources")
		idle, e := process(m.PID)
		if e != nil {
			m.resources.fail(e, "rss_idle_mib", "threads_idle")
		} else {
			m.resources.Metrics["rss_idle_mib"] = idle.rss / 1024
			m.resources.Metrics["threads_idle"] = idle.threads
		}
	}
	for _, s := range list {
		r := m.result(s.name)
		m.run(r, s)
		if err = write(r); err != nil {
			return err
		}
	}
	if m.ConditionsOnly {
		return nil
	}
	if err = reset(); err != nil {
		return err
	}
	if e := m.memory(); e != nil {
		m.resources.fail(e, "rss_per_conn_kib")
	}
	if !m.Quick {
		if e := m.leak(); e != nil {
			m.resources.fail(e, "leak_rss_mib", "leak_threads")
		}
	}
	return write(m.resources)
}
