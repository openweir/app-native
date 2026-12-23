package engine

import (
	"net"
	"net/netip"
	"reflect"
	"slices"
	"strconv"

	"github.com/metacubex/mihomo/adapter/inbound"
	"github.com/metacubex/mihomo/component/auth"
	"github.com/metacubex/mihomo/config"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/listener"
	authStore "github.com/metacubex/mihomo/listener/auth"
	"github.com/metacubex/mihomo/tunnel"

	"github.com/openweir/app-native/core/internal/admission"
)

// shareListener is the listener of the port shared with the network. mihomo only logs that one did not
// open, and leaves the TCP port open when just the UDP one is taken.
type shareListener struct {
	C.InboundListener
	open, closed bool
}

func (l *shareListener) Listen(tunnel C.Tunnel) error {
	if err := l.InboundListener.Listen(tunnel); err != nil {
		_ = l.InboundListener.Close()
		return err
	}
	l.open = true
	return nil
}

func (l *shareListener) Close() error {
	if !l.open {
		return nil
	}
	l.open, l.closed = false, true
	return l.InboundListener.Close()
}

func (l *shareListener) Config() C.InboundConfig {
	if l.closed {
		return closedConfig{l.InboundListener.Config()}
	}
	return l.InboundListener.Config()
}

// closedConfig makes mihomo open the port again: it keeps a listener whose settings hold.
type closedConfig struct{ C.InboundConfig }

func (closedConfig) Equal(C.InboundConfig) bool { return false }

func listenerPort(inbound C.InboundListener) int {
	_, text, _ := net.SplitHostPort(inbound.RawAddress())
	port, _ := strconv.Atoi(text)
	return port
}

// prepareShare closes the ports open to the network when their login changes, as a client is asked for it
// only when it connects, and a top-level port the shared one takes over. mihomo opens its listeners before
// it moves those ports and before it knows who needs no login.
func (e *Engine) prepareShare(cfg *config.Config) {
	general := cfg.General
	changed := !reflect.DeepEqual(authStore.Default.Authenticator(), auth.NewAuthenticator(cfg.Users)) ||
		!slices.Equal(inbound.SkipAuthPrefixes(), general.SkipAuthPrefixes)
	if changed && e.share != nil {
		_ = e.share.Close()
	}
	share := 0
	if wanted := cfg.Listeners[admission.ShareListener]; wanted != nil {
		cfg.Listeners[admission.ShareListener] = &shareListener{InboundListener: wanted}
		share = listenerPort(wanted)
	}
	for _, port := range e.inboundPorts(cfg) {
		if port.recreate == nil || port.have == 0 {
			continue
		}
		open, _ := netip.ParseAddrPort(inboundAddress(listener.BindAddress(), port.have, listener.AllowLan()))
		if changed && !open.Addr().IsLoopback() || port.have == share && port.want != share {
			port.recreate(0, tunnel.Tunnel)
		}
	}
	inbound.SetAccessRules(general.SkipAuthPrefixes, general.LanAllowedIPs, general.LanDisAllowedIPs)
}

// settleShare notes the listener mihomo runs, which is the one before while the settings hold.
func (e *Engine) settleShare(cfg *config.Config) {
	wanted, _ := cfg.Listeners[admission.ShareListener].(*shareListener)
	switch {
	case wanted != nil && wanted.open:
		e.share = wanted
	case wanted == nil || e.share != nil && e.share.closed:
		e.share = nil
	}
}
