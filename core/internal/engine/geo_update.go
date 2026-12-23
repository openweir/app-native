package engine

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"os"
	"runtime"
	"time"

	"github.com/metacubex/mihomo/component/dialer"
	geo "github.com/metacubex/mihomo/component/geodata"
	"github.com/metacubex/mihomo/component/mmdb"
	"github.com/metacubex/mihomo/component/resolver"
	"github.com/metacubex/mihomo/component/sniffer"
	"github.com/metacubex/mihomo/tunnel"

	"github.com/openweir/app-native/core/internal/admission"
	"github.com/openweir/app-native/core/internal/controlpb"
	"github.com/openweir/app-native/core/internal/geodata"
)

var geoRefresh = geoRefreshOn(runtime.GOOS)

// geoRefreshOn is how old the files may get: each refresh fetches both whole, over 20 MB, which a phone pays for in data.
func geoRefreshOn(goos string) time.Duration {
	if goos == "android" {
		return 7 * 24 * time.Hour
	}
	return 24 * time.Hour
}

type geoStatus struct {
	State    string `json:"state"`
	Age      *int64 `json:"age_seconds,omitempty"`
	Reason   string `json:"reason,omitempty"`
	modified time.Time
}

func (e *Engine) geoDiagnostic() *controlpb.Error {
	snapshot := make(map[string]geoStatus, len(e.geoStatus))
	for name, status := range e.geoStatus {
		if !status.modified.IsZero() {
			age := max(int64(0), int64(time.Since(status.modified).Seconds()))
			status.Age = &age
		}
		snapshot[name] = status
	}
	data, _ := json.Marshal(snapshot)
	return &controlpb.Error{Code: "geo_status", Message: string(data)}
}

func directGeoClient() *http.Client {
	transport := &http.Transport{DisableKeepAlives: true}
	transport.DialContext = func(ctx context.Context, network, address string) (net.Conn, error) {
		return dialer.DialContext(ctx, network, address, dialer.WithResolver(resolver.SystemResolver.Load()))
	}
	// Each file is checked against another operator's checksum, so a release host may hand it on,
	// as GitHub's latest release and gh-proxy do, as long as it stays on HTTPS.
	return &http.Client{Transport: transport, CheckRedirect: func(request *http.Request, via []*http.Request) error {
		if len(via) > 3 || request.URL.Scheme != "https" {
			return errors.New("unexpected GEO redirect")
		}
		return nil
	}}
}

func (e *Engine) stopGeo() {
	if e.geoCancel != nil {
		e.geoCancel()
		e.geoCancel = nil
	}
	e.mu.Lock()
	e.geoStatus = nil
	e.mu.Unlock()
}

func (e *Engine) startGeo(admitted *admittedConfig) {
	used := geo.Usage()
	dat := admitted.cfg.General.GeodataMode
	if used.Site != admitted.geoBefore.Site {
		admitted.files.need("GEOSITE", dat)
	}
	if used.IP != admitted.geoBefore.IP {
		admitted.files.need("GEOIP", dat)
	}
	if used.ASN != admitted.geoBefore.ASN {
		admitted.files.need("IP-ASN", dat)
	}
	if len(admitted.files) == 0 {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	e.geoCancel = cancel
	if e.geoClient == nil {
		e.geoClient = directGeoClient()
	}
	downloader := geodata.Downloader{Client: e.geoClient, Stall: 15 * time.Second, Timeout: 5 * time.Minute}
	e.mu.Lock()
	defer e.mu.Unlock()
	e.geoStatus = make(map[string]geoStatus)
	for _, file := range admitted.files {
		status := geoStatus{State: "pending"}
		if !file.modified.IsZero() {
			status = geoStatus{State: "ready", modified: file.modified}
		}
		e.geoStatus[file.name] = status
		go e.watchGeo(ctx, downloader, file, admitted.prepared, admitted.activation)
	}
}

func (e *Engine) watchGeo(ctx context.Context, downloader geodata.Downloader, file geoFile, prepared *admission.Prepared, activation geoActivation) {
	delay := min(geoRefresh, time.Until(file.modified.Add(geoRefresh)))
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(delay):
		}
		err := downloader.Download(ctx, file.remote, file.path, func(attempt context.Context, path string) error {
			e.lifecycle.Lock()
			defer e.lifecycle.Unlock()
			if attempt.Err() != nil {
				return attempt.Err()
			}
			return installGeo(attempt, file, path)
		})
		e.lifecycle.Lock()
		if ctx.Err() != nil {
			e.lifecycle.Unlock()
			return
		}
		status := geoStatus{State: "ready", modified: file.modified}
		delay = geoRefresh
		if err != nil {
			status.State = "failed"
			status.Reason = err.Error()
			delay = 15 * time.Minute
		} else if file.modified.IsZero() && e.activateGeo(prepared, activation) != nil {
			status.State = "failed"
			status.Reason = "could not activate GEO rules"
			delay = 15 * time.Minute
		} else {
			file.modified = time.Now()
			status.modified = file.modified
		}
		e.mu.Lock()
		e.geoStatus[file.name] = status
		e.mu.Unlock()
		e.lifecycle.Unlock()
	}
}

func (e *Engine) activateGeo(prepared *admission.Prepared, activation geoActivation) error {
	admitted, err := parsePrepared(prepared)
	if err != nil {
		return err
	}
	if !activation.full {
		cfg := admitted.cfg
		if activation.rules {
			if prepared.RejectUnsupportedUDP {
				for _, rule := range cfg.Rules {
					if udp, ok := rule.(*udpRule); ok {
						udp.proxies = tunnel.Proxies()
					}
				}
			}
			tunnel.UpdateRules(cfg.Rules, cfg.SubRules, tunnel.RuleProviders())
			e.setEntries(admitted.entries, admitted.builtIn)
		}
		if activation.sniffer {
			dispatcher, err := sniffer.NewDispatcher(cfg.Sniffer)
			if err != nil {
				return err
			}
			tunnel.UpdateSniffer(dispatcher)
		}
		if activation.publish(cfg.DNS) {
			resolver.ClearCache()
		}
		return nil
	}
	if err = e.prepareTUN(admitted.cfg); err != nil {
		return err
	}
	admitted.cfg.General.Mode = tunnel.Mode()
	e.applyRuntime(admitted, nil)
	return e.checkApplied(admitted.cfg)
}

func installGeo(ctx context.Context, file geoFile, path string) error {
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	persist := func() error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return os.Rename(path, file.path)
	}
	switch file.name {
	case "geoip.metadb":
		return mmdb.InstallIP(data, persist)
	case "ASN.mmdb":
		return mmdb.InstallASN(data, persist)
	}
	if err = validateDAT(file.name, data); err != nil {
		return err
	}
	if err = persist(); err != nil {
		return err
	}
	if file.name == "GeoSite.dat" {
		geo.ClearGeoSiteCache()
	} else {
		geo.ClearGeoIPCache()
	}
	return nil
}

func validateDAT(name string, data []byte) error {
	loader, err := geo.GetGeoDataLoader("standard")
	if err != nil {
		return err
	}
	if name == "GeoSite.dat" {
		sites, err := loader.LoadSiteByBytes(data, "cn")
		if err != nil || len(sites) == 0 {
			return errors.New("invalid GeoSite database")
		}
	} else {
		ips, err := loader.LoadIPByBytes(data, "cn")
		if err != nil || len(ips) == 0 {
			return errors.New("invalid GeoIP database")
		}
	}
	return nil
}
