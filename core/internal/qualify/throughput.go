package qualify

import (
	"bufio"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"net"
	"os"
	"sync"
	"time"

	"github.com/metacubex/mihomo/transport/socks5"
)

func mbps(n int64, elapsed time.Duration) float64 { return float64(n) * 8 / elapsed.Seconds() / 1e6 }
func lossPercent(received, sent int64) float64    { return (1 - float64(received)/float64(sent)) * 100 }
func overhead(wire, payload int64) float64        { return (float64(wire)/float64(payload) - 1) * 100 }
func cpuCost(cpu, seconds, down, up float64) float64 {
	return cpu / seconds * 100 / ((down + up) / 200)
}

type transfer struct {
	bytes    int64
	duration time.Duration
	err      error
}

func (m *measurement) span(rtt float64) time.Duration {
	switch {
	case m.Quick:
		return time.Second
	case rtt == 0:
		return 3 * time.Second
	}
	return 5 * time.Second
}

func (m *measurement) transfer(upload bool, span time.Duration) (t transfer) {
	return m.transferTo(m.info.Target, upload, span)
}

// Bound queued data by roughly one second of delivered traffic. Unbounded
// loopback writes can otherwise leave many seconds of data in the proxy after
// the measurement ends, especially when multiple streams share a lossy link.
func uploadBytes(c io.ReadWriter, start, stop time.Time) (int64, error) {
	const minFlight, maxFlight = 32 << 10, 64 << 20
	buf := make([]byte, 64<<10)
	r := bufio.NewReader(c)
	var sent, acked int64
	flight := int64(minFlight)
	for {
		if room := flight - (sent - acked); room > 0 && time.Now().Before(stop) {
			n, err := c.Write(buf[:min(room, int64(len(buf)))])
			sent += int64(n)
			if err != nil {
				return 0, err
			}
			if n == 0 {
				return 0, io.ErrNoProgress
			}
			continue
		}
		if acked == sent {
			return acked, nil
		}
		var count uint64
		if err := binary.Read(r, binary.BigEndian, &count); err != nil {
			return 0, fmt.Errorf("upload confirmed %d/%d bytes: %w", acked, sent, err)
		}
		if count < uint64(acked) || count > uint64(sent) {
			return 0, fmt.Errorf("invalid upload count %d (confirmed %d, sent %d)", count, acked, sent)
		}
		acked = int64(count)
		elapsed := time.Since(start)
		window := float64(acked) / elapsed.Seconds()
		// The initial average includes connection setup and the first RTT.
		// Allow faster growth during startup on high-bandwidth paths.
		if elapsed < time.Second {
			window *= 4
		}
		flight = min(maxFlight, max(minFlight, int64(window)))
	}
}

func (m *measurement) transferTo(target string, upload bool, span time.Duration) (t transfer) {
	c, _, err := m.proxy.open(target, socks5.CmdConnect)
	if err != nil {
		t.err = err
		return
	}
	defer c.Close()
	start := time.Now()
	stop := start.Add(span)
	if upload {
		c.SetDeadline(stop.Add(10 * time.Second))
		if _, t.err = c.Write([]byte{'U'}); t.err != nil {
			return
		}
		t.bytes, t.err = uploadBytes(c, start, stop)
		t.duration = time.Since(start)
	} else {
		c.SetDeadline(stop)
		var request [9]byte
		request[0] = 'D'
		binary.BigEndian.PutUint64(request[1:], 1<<40)
		if _, t.err = c.Write(request[:]); t.err != nil {
			return
		}
		t.bytes, t.err = io.Copy(io.Discard, c)
		t.duration = time.Since(start)
		if errors.Is(t.err, os.ErrDeadlineExceeded) {
			t.err = nil
		}
	}
	if t.err == nil && t.bytes == 0 {
		t.err = io.ErrNoProgress
	}
	return
}

func (m *measurement) samplePeak(r *Result, interval time.Duration, memory, threads string) func() {
	stop, done := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		var peak sample
		var err error
		for {
			s, e := process(m.PID)
			if e == nil {
				peak.rss = max(peak.rss, s.rss)
				peak.threads = max(peak.threads, s.threads)
			} else {
				err = e
			}
			select {
			case <-stop:
				if peak.rss == 0 {
					r.fail(err, memory, threads)
				} else {
					r.Metrics[memory] = peak.rss / 1024
					r.Metrics[threads] = peak.threads
				}
				return
			case <-ticker.C:
			}
		}
	}()
	return func() { close(stop); <-done }
}

func (m *measurement) throughput(r *Result, s scenario) {
	span := m.span(s.RTT)
	cold := r.Condition == "rtt0"
	var before sample
	var sampleErr error
	if cold && !m.ConditionsOnly {
		stop := m.samplePeak(m.resources, 200*time.Millisecond, "rss_load_mib", "threads_load")
		defer stop()
		before, sampleErr = process(m.PID)
	}
	start := time.Now()
	for _, dir := range []string{"down", "up"} {
		upload := dir == "up"
		var resetErr error
		if cold {
			resetErr = m.reset()
		}
		t := m.transfer(upload, span)
		metric := dir + "_mbps"
		wire := "wire_overhead_" + dir + "_pct"
		if t.err != nil {
			r.fail(t.err, metric)
			if cold {
				r.fail(t.err, wire)
			}
			continue
		}
		r.Metrics[metric] = mbps(t.bytes, t.duration)
		if cold {
			counts, err := m.counts()
			if err = errors.Join(resetErr, err); err != nil {
				r.fail(err, wire)
				continue
			}
			n := counts.Down
			if upload {
				n = counts.Up
			}
			r.Metrics[wire] = overhead(n, t.bytes)
		}
	}
	if cold && !m.ConditionsOnly {
		elapsed := time.Since(start)
		after, err := process(m.PID)
		const metric = "cpu_pct_per_100mbps"
		down, up := r.Metrics["down_mbps"], r.Metrics["up_mbps"]
		if e := errors.Join(sampleErr, err); e != nil {
			m.resources.fail(e, metric)
		} else if down == 0 || up == 0 {
			m.resources.fail(errors.New("incomplete single throughput"), metric)
		} else {
			m.resources.Metrics[metric] = cpuCost(after.cpu-before.cpu, elapsed.Seconds(), down, up)
		}
	}
	for _, dir := range []string{"down", "up"} {
		var group sync.WaitGroup
		var transfers [4]transfer
		for i := range transfers {
			group.Go(func() { transfers[i] = m.transfer(dir == "up", span) })
		}
		group.Wait()
		metric := dir + "4_mbps"
		sum := 0.0
		for _, t := range transfers {
			if t.err != nil {
				r.fail(t.err, metric)
				sum = 0
				break
			}
			sum += mbps(t.bytes, t.duration)
		}
		if sum > 0 {
			r.Metrics[metric] = sum
		}
	}
}

func finishProbe(c net.Conn, deadline time.Time) error {
	defer c.Close()
	if err := c.SetDeadline(deadline); err != nil {
		return err
	}
	return roundTrip(c, []byte{'y'}, make([]byte, 1))
}

func (m *measurement) memory() (err error) {
	n := 200
	if m.Quick {
		n = 50
	}
	time.Sleep(time.Second)
	before, err := process(m.PID)
	if err != nil {
		return err
	}
	conns := make([]net.Conn, 0, n)
	defer func() {
		deadline := time.Now().Add(10 * time.Second)
		for _, c := range conns {
			if e := finishProbe(c, deadline); err == nil {
				err = e
			}
		}
	}()
	for range n {
		c, err := m.openEcho('R')
		if err != nil {
			return err
		}
		conns = append(conns, c)
	}
	time.Sleep(time.Second)
	after, err := process(m.PID)
	if err == nil {
		m.resources.Metrics["rss_per_conn_kib"] = (after.rss - before.rss) / float64(n)
	}
	return err
}

func (m *measurement) leak() error {
	var first sample
	for round := 1; round <= 10; round++ {
		for i := range 20 {
			c, err := m.openEcho('R')
			if err == nil {
				err = finishProbe(c, time.Now().Add(10*time.Second))
			}
			if err != nil {
				return fmt.Errorf("round %d probe %d: %w", round, i+1, err)
			}
		}
		if t := m.transfer(false, 200*time.Millisecond); t.err != nil {
			return fmt.Errorf("round %d download: %w", round, t.err)
		}
		if round == 1 || round == 10 {
			time.Sleep(2 * time.Second)
			s, err := process(m.PID)
			if err != nil {
				return err
			}
			if round == 1 {
				first = s
			} else {
				m.resources.Metrics["leak_rss_mib"] = (s.rss - first.rss) / 1024
				m.resources.Metrics["leak_threads"] = s.threads - first.threads
			}
		}
	}
	return nil
}

func (m *measurement) udp(r *Result, s scenario) {
	ctrl, c, err := m.associate()
	if err != nil {
		r.fail(err, "udp_mbps", "udp_loss_pct", "udp_rtt_us_p50")
		return
	}
	defer ctrl.Close()
	defer c.Close()
	id := rand.Uint32()
	body := make([]byte, 1200)
	body[0] = 'S'
	binary.BigEndian.PutUint32(body[1:], id)
	packet := append([]byte{0, 0, 0}, socks5.ParseAddr(m.info.UDPTarget)...)
	packet = append(packet, body...)
	body = packet[len(packet)-len(body):]
	window, perMS := 3*time.Second, 25000
	if m.Quick {
		window, perMS = time.Second, 2500
	}
	start := time.Now()
	c.SetWriteDeadline(start.Add(window))
	sent := 0
	for ms := 1; ms <= int(window.Milliseconds()) && err == nil; ms++ {
		for sent < ms*perMS/len(body) {
			if _, err = c.Write(packet); err != nil {
				break
			}
			sent++
		}
		time.Sleep(time.Until(start.Add(time.Duration(ms) * time.Millisecond)))
	}
	if errors.Is(err, os.ErrDeadlineExceeded) && sent > 0 {
		err = nil
	}
	time.Sleep(time.Second)
	var received flow
	if err == nil {
		err = m.request(fmt.Sprintf("/udp?flow=%d", id), nil, &received)
	}
	if err != nil {
		r.fail(err, "udp_mbps", "udp_loss_pct")
	} else {
		r.Metrics["udp_mbps"] = mbps(received.Bytes, window)
		r.Metrics["udp_loss_pct"] = lossPercent(received.Datagrams, int64(sent))
	}
	n := s.rtt
	buf := make([]byte, 65535)
	var times []float64
	for i := range n {
		us, e := udpEcho(c, packet, body, buf, uint32(i))
		if e != nil {
			if errors.Is(e, os.ErrDeadlineExceeded) && (len(times) > 0 || i < 2) {
				continue
			}
			r.fail(e, "udp_rtt_us_p50")
			return
		}
		times = append(times, us)
	}
	r.Metrics["udp_rtt_us_p50"] = percentile(times, 50)
}
