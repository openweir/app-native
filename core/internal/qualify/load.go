package qualify

import (
	"encoding/json"
	"errors"
	"flag"
	"net"
	"net/url"
	"os"
	"strings"
	"time"
)

func (o *Options) Flags(flags *flag.FlagSet) {
	flags.StringVar(&o.Peer, "peer", "", "peer directory")
	flags.StringVar(&o.Proxy, "proxy", "", "loopback SOCKS5 address")
	flags.IntVar(&o.PID, "pid", 0, "kernel process ID")
	flags.StringVar(&o.Kernel, "kernel", "", "kernel name recorded in the results")
	flags.StringVar(&o.Protocol, "protocol", "", "protocol name")
	flags.StringVar(&o.Out, "out", "", "append JSON lines to file")
}

func (o Options) Valid() bool {
	return o.Peer != "" && o.Proxy != "" && o.PID > 0 && o.Kernel != "" && o.Protocol != "" && o.Out != ""
}

type loadOptions struct {
	Options
	hosts          []string
	conns, seconds int
	label, dir     string
	condition      condition
}

func parseLoad(flags *flag.FlagSet, args []string) (loadOptions, error) {
	var o loadOptions
	o.Flags(flags)
	hosts := flags.String("hosts", "target.qualify.test", "comma-separated destination hosts")
	flags.IntVar(&o.conns, "conns", 8, "concurrent transfers")
	name := flags.String("condition", "rtt50", "rtt0, rtt50 or rtt200")
	flags.IntVar(&o.seconds, "seconds", 5, "seconds per transfer")
	flags.StringVar(&o.label, "label", "", "load result label")
	flags.StringVar(&o.dir, "dir", "down", "down or up")
	if err := flags.Parse(args); err != nil {
		return o, err
	}
	if flags.NArg() != 0 || !o.Valid() || strings.TrimSpace(o.label) == "" {
		return o, errors.New("usage: qualify load -peer DIR -proxy HOST:PORT -pid PID -kernel NAME -protocol NAME -out FILE -label NAME [-hosts LIST] [-conns N] [-condition RTT] [-seconds S] [-dir down|up]")
	}
	if o.conns <= 0 || o.seconds <= 0 || int64(o.seconds) > (1<<63-1)/int64(time.Second) {
		return o, errors.New("invalid connection count or duration")
	}
	if o.dir != "down" && o.dir != "up" {
		return o, errors.New("expected -dir down or up")
	}
	list, err := scenarios(*name, false)
	if *name == "" || err != nil || len(list) != 1 || list[0].Loss != 0 {
		return o, errors.New("expected -condition rtt0, rtt50 or rtt200")
	}
	o.condition = list[0].condition
	o.hosts = strings.Split(*hosts, ",")
	for i, host := range o.hosts {
		host = strings.TrimSpace(host)
		if host == "" || len(host) > 255 || strings.ContainsAny(host, " \t\r\n/:") {
			return o, errors.New("expected comma-separated host names")
		}
		o.hosts[i] = host
	}
	return o, nil
}

func (o loadOptions) target(i int, port string) string {
	return net.JoinHostPort(o.hosts[i%len(o.hosts)], port)
}

func Load(flags *flag.FlagSet, args []string) (err error) {
	o, err := parseLoad(flags, args)
	if err != nil {
		return err
	}
	m := &measurement{Options: o.Options}
	if err = m.prepare(); err != nil {
		return err
	}
	_, port, err := net.SplitHostPort(m.info.Target)
	if err != nil {
		return err
	}
	f, err := os.OpenFile(o.Out, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0644)
	if err != nil {
		return err
	}
	defer f.Close()
	path := "/condition?protocol=" + url.QueryEscape(o.Protocol)
	if err = m.request(path, o.condition, nil); err != nil {
		return err
	}
	defer func() {
		err = errors.Join(err, m.request(path, condition{}, nil))
	}()
	r := m.result("load-" + o.label)
	if idle, e := process(o.PID); e != nil {
		r.fail(e, "footprint_idle_mib", "threads_idle")
	} else {
		r.Metrics["footprint_idle_mib"] = idle.rss / 1024
		r.Metrics["threads_idle"] = idle.threads
	}

	done := make(chan transfer, o.conns)
	stop := m.samplePeak(r, 100*time.Millisecond, "footprint_peak_mib", "threads_peak")
	for i := range o.conns {
		go func() {
			done <- m.transferTo(o.target(i, port), o.dir == "up", time.Duration(o.seconds)*time.Second)
		}()
	}
	var rate, completed float64
	var failures []error
	for range o.conns {
		t := <-done
		if t.err != nil {
			failures = append(failures, t.err)
			continue
		}
		rate += mbps(t.bytes, t.duration)
		completed++
	}
	stop()
	for _, e := range failures {
		r.fail(e, "load_mbps")
	}
	r.Metrics["load_mbps"] = rate
	r.Metrics["load_conns"] = completed
	time.Sleep(time.Second)
	if after, e := process(o.PID); e != nil {
		r.fail(e, "footprint_after_mib")
	} else {
		r.Metrics["footprint_after_mib"] = after.rss / 1024
	}
	write := json.NewEncoder(f).Encode
	return write(r)
}
