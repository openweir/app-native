package qualify

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strconv"
	"time"

	C "github.com/metacubex/mihomo/constant"
)

type route struct {
	Inbound     string `json:"inbound"`
	Network     string `json:"network"`
	Destination string `json:"destination"`
}

type routeRun struct {
	entry route
	count int
}

func (p *peer) record(m *C.Metadata, network string) {
	entry := route{m.InName, network, m.RemoteAddress()}
	p.mu.Lock()
	if n := len(p.routes); n > 0 && p.routes[n-1].entry == entry {
		p.routes[n-1].count++
	} else {
		p.routes = append(p.routes, routeRun{entry, 1})
	}
	p.mu.Unlock()
}

type counters struct {
	Up   int64 `json:"up"`
	Down int64 `json:"down"`
}

func (p *peer) control() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /condition", func(w http.ResponseWriter, r *http.Request) {
		var c condition
		if json.NewDecoder(r.Body).Decode(&c) != nil || c.RTT < 0 || c.Loss < 0 || c.Loss > 100 || c.Rate < 0 {
			http.Error(w, "invalid condition", 400)
			return
		}
		if name := r.URL.Query().Get("protocol"); name != "" {
			relay := p.relays[name]
			if relay == nil {
				http.NotFound(w, r)
				return
			}
			relay.current.Store(&c)
			return
		}
		for _, relay := range p.relays {
			relay.current.Store(&c)
		}
	})
	counts := func(w http.ResponseWriter, r *http.Request) {
		relay := p.relays[r.URL.Query().Get("protocol")]
		if relay == nil {
			http.NotFound(w, r)
			return
		}
		if r.Method == "POST" {
			relay.up.bytes.Store(0)
			relay.down.bytes.Store(0)
			return
		}
		json.NewEncoder(w).Encode(counters{relay.up.bytes.Load(), relay.down.bytes.Load()})
	}
	mux.HandleFunc("GET /counters", counts)
	mux.HandleFunc("POST /counters/reset", counts)
	mux.HandleFunc("GET /udp", func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseUint(r.URL.Query().Get("flow"), 10, 32)
		if err != nil {
			http.Error(w, "invalid flow", 400)
			return
		}
		p.mu.Lock()
		f := p.flows[uint32(id)]
		p.mu.Unlock()
		json.NewEncoder(w).Encode(f)
	})
	mux.HandleFunc("GET /routes", func(w http.ResponseWriter, r *http.Request) {
		p.mu.Lock()
		routes := slices.Clone(p.routes)
		p.mu.Unlock()
		out := bufio.NewWriter(w)
		defer out.Flush()
		out.WriteByte('[')
		for i, run := range routes {
			data, _ := json.Marshal(run.entry)
			for j := range run.count {
				if i+j > 0 {
					out.WriteByte(',')
				}
				if _, err := out.Write(data); err != nil {
					return
				}
			}
		}
		out.WriteByte(']')
	})
	mux.HandleFunc("POST /routes/reset", func(w http.ResponseWriter, r *http.Request) {
		p.mu.Lock()
		p.routes = nil
		p.mu.Unlock()
	})
	return mux
}

var client = &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func (m *measurement) request(path string, in, out any) error {
	method := "GET"
	var b bytes.Buffer
	if in != nil {
		method = "POST"
		if err := json.NewEncoder(&b).Encode(in); err != nil {
			return err
		}
	}
	req, err := http.NewRequest(method, "http://"+m.info.Control+path, &b)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("%s: %s", path, resp.Status)
	}
	if out != nil {
		return json.NewDecoder(resp.Body).Decode(out)
	}
	_, err = io.Copy(io.Discard, resp.Body)
	return err
}
