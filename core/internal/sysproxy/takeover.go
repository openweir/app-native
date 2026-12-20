package sysproxy

import (
	"net"
	"net/url"
	"strconv"
	"strings"
)

// Backup is also readable by older hosts, which only kept the original settings.
// Port zero with Paused false identifies their snapshots.
type Backup struct {
	Settings
	Port   uint16 `json:"port,omitempty"`
	Paused bool   `json:"paused,omitempty"`
}

func loopback(host string) bool {
	return strings.EqualFold(host, "localhost") || net.ParseIP(host).IsLoopback()
}

func localPAC(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.User == nil && loopback(u.Hostname())
}

// A TUN handles direct connections, but requests to another app's loopback
// listener never reach it. Leave remote and mixed proxy configurations alone.
func (s Settings) paused() (Settings, bool) {
	if s.Flags&(Proxy|AutoProxyURL) == 0 || s.Flags&AutoProxyURL != 0 && !localPAC(s.AutoConfigURL) {
		return s, false
	}
	if s.Flags&Proxy != 0 {
		found := false
		for entry := range strings.SplitSeq(s.Server, ";") {
			if strings.TrimSpace(entry) == "" {
				continue
			}
			if _, address, ok := strings.Cut(entry, "="); ok {
				entry = address
			}
			host, port, err := net.SplitHostPort(strings.TrimSpace(entry))
			number, portErr := strconv.ParseUint(port, 10, 16)
			if err != nil || portErr != nil || number == 0 || !loopback(host) {
				return s, false
			}
			found = true
		}
		if !found {
			return s, false
		}
	}
	s.Flags = s.Flags&^(Proxy|AutoProxyURL) | Direct
	return s, true
}

func (b Backup) restore(current Settings) (Settings, bool) {
	if b.Paused {
		if paused, ok := b.Settings.paused(); !ok || current != paused {
			return current, false
		}
	} else if !Ours(current) || b.Port != 0 && current != Core(b.Port) {
		return current, false
	}
	return Owned(b.Settings), true
}
