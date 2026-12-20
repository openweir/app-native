package sysproxy

import (
	"maps"
	"strings"
)

func (gnome) pause(values map[string]string) (map[string]string, bool) {
	switch gvariantUnquote(values["mode"]) {
	case "manual":
		found := false
		for _, protocol := range []string{"http", "https", "socks", "ftp"} {
			if host := gvariantUnquote(values[protocol+".host"]); host != "" {
				if !loopback(host) {
					return values, false
				}
				found = true
			}
		}
		if !found {
			return values, false
		}
	case "auto":
		if !localPAC(gvariantUnquote(values["autoconfig-url"])) {
			return values, false
		}
	default:
		return values, false
	}
	return map[string]string{"mode": "'none'"}, true
}

func (kde) pause(values map[string]string) (map[string]string, bool) {
	switch values["ProxyType"] {
	case "1":
		found := false
		for _, key := range []string{"httpProxy", "httpsProxy", "socksProxy", "ftpProxy"} {
			if values[key] == "" {
				continue
			}
			host, _, ok := kdeAddress(values[key])
			if !ok || !loopback(strings.Trim(host, "[]")) {
				return values, false
			}
			found = true
		}
		if !found {
			return values, false
		}
	case "2":
		if !localPAC(values["Proxy Config Script"]) {
			return values, false
		}
	default:
		return values, false
	}
	return map[string]string{"ProxyType": "0"}, true
}

func (s Settings) ForTunnel() (Settings, bool) {
	if s.Desktop == nil {
		return s.paused()
	}
	paused := &Desktop{patch: true}
	for _, store := range stores {
		if values, ok := store.pause(store.snapshot(s.Desktop)); ok {
			store.keep(paused, values)
		}
	}
	return Settings{Flags: Direct, Desktop: paused}, paused.GNOME != nil || paused.KDE != nil
}

// Each desktop has its own settings, and another app may replace just one.
func (b Backup) Restore(current Settings) (Settings, bool) {
	if current.Desktop == nil {
		return b.restore(current)
	}
	restored := &Desktop{patch: b.Paused}
	for _, store := range stores {
		values := store.snapshot(current.Desktop)
		if values == nil {
			continue
		}
		previous := store.snapshot(b.Desktop)
		if b.Paused {
			patch, ok := store.pause(previous)
			if !ok || isOurs(store, previous) {
				continue
			}
			expected := maps.Clone(previous)
			maps.Copy(expected, patch)
			if !maps.Equal(values, expected) {
				continue
			}
			for key := range patch {
				patch[key] = previous[key]
			}
			previous = patch
		} else if port, ok := store.ours(values); !ok || b.Port != 0 && port != b.Port {
			continue
		}
		if previous == nil {
			previous = store.encode(Owned(b.Settings))
		}
		store.keep(restored, previous)
	}
	return Settings{Desktop: restored}, restored.GNOME != nil || restored.KDE != nil
}
