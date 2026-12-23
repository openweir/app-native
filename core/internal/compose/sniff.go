package compose

import "strings"

// SniffFor keeps sniffed names out of the destinations under the TUN with fake-ip. It goes by the DNS mode
// the overrides leave, and runs before them, so that their own sniffing stays.
func SniffFor(config map[string]any, overrides [][]byte, tun bool) error {
	if !tun {
		return nil
	}
	dns, _ := config["dns"].(map[string]any)
	final := map[string]any{"dns": map[string]any{"enhanced-mode": dns["enhanced-mode"]}}
	if err := ApplyOverrides(final, overrides); err != nil {
		return err
	}
	dns, _ = final["dns"].(map[string]any)
	if mode, _ := dns["enhanced-mode"].(string); !strings.EqualFold(mode, "fake-ip") {
		return nil
	}
	sniffer, _ := config["sniffer"].(map[string]any)
	sniff, _ := sniffer["sniff"].(map[string]any)
	for _, protocol := range []string{"HTTP", "TLS"} {
		if settings, ok := sniff[protocol].(map[string]any); ok {
			settings["override-destination"] = false
		}
	}
	return nil
}
