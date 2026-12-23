package engine

import (
	"fmt"
	"io"
	"net"
	"slices"
	"strconv"
	"strings"

	"github.com/metacubex/mihomo/adapter/outboundgroup"
	"github.com/metacubex/mihomo/component/profile/cachefile"
	"github.com/metacubex/mihomo/config"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/hub"
	"github.com/metacubex/mihomo/hub/executor"
	"github.com/metacubex/mihomo/listener"
	"github.com/metacubex/mihomo/log"
	"github.com/metacubex/mihomo/tunnel"
	"github.com/metacubex/mihomo/tunnel/statistic"

	"github.com/openweir/app-native/core/internal/admission"
	"github.com/openweir/app-native/core/internal/compose"
	"github.com/openweir/app-native/core/internal/controlpb"
)

func (e *Engine) Validate(profile admission.Profile) (*controlpb.CompositionReport, error) {
	e.lifecycle.Lock()
	defer e.lifecycle.Unlock()
	if err := e.checkOpen(); err != nil {
		return nil, err
	}
	admitted, err := e.admit(profile)
	if err != nil {
		return nil, err
	}
	return admitted.report, nil
}

func (e *Engine) apply(admitted *admittedConfig) {
	e.stopGeo()
	e.applyRuntime(admitted, admitted.prepared.Options.Selections)
	e.startGeo(admitted)
}

func (e *Engine) applyRuntime(admitted *admittedConfig, selections map[string]string) {
	mesh := e.adoptMesh(admitted)
	closeReplaced(mesh)
	runtimeConfig := *admitted.cfg
	if admitted.prepared.IPVersion == C.IPv4Only {
		general := *runtimeConfig.General
		general.IPv6 = false
		runtimeConfig.General = &general
	}
	e.prepareShare(admitted.cfg)
	hub.ApplyConfig(&runtimeConfig)
	e.settleShare(admitted.cfg)
	names, ids := composedGroups(admitted.report)
	e.mu.Lock()
	e.groupIDs = ids
	e.mu.Unlock()
	settleGroups(admitted.report)
	if len(selections) > 0 {
		cached := cachefile.Cache().SelectedMap()
		for group, member := range selections {
			_ = selectProxy(lookup(names, group), lookup(names, member), cached)
		}
	}
	e.settleTUN()
	e.setEntries(admitted.entries, admitted.builtIn)
	e.clearProbeResults()
	e.groupURLs.Clear()
	e.runMesh(mesh)
}

// settleGroups moves the groups off what the core falls on to when the saved member is gone, their first
// one: DIRECT in GLOBAL, and WARP in a group of a provider's nodes. The saved choice stays for its return.
func settleGroups(report *controlpb.CompositionReport) {
	saved, warp := cachefile.Cache().SelectedMap(), report.GetWarp()
	for _, composed := range report.GetGroups() {
		name := composed.GetName()
		if chosen, ok := saved["GLOBAL"]; ok && composed.GetId() == compose.GroupAuto {
			global, _, members := choices("GLOBAL")
			if slices.Contains(members, name) && !slices.Contains(members, chosen) {
				global.ForceSet(name)
			}
		}
		if composed.GetWarp() != controlpb.WarpMembership_WARP_MEMBERSHIP_MEMBER || saved[name] == warp {
			continue
		}
		group, now, members := choices(name)
		if other := slices.IndexFunc(members, func(member string) bool { return member != warp }); now == warp && other >= 0 {
			group.ForceSet(members[other])
		}
	}
}

// choices are a group chosen by hand, the member it is on and its members, or nothing.
func choices(name string) (outboundgroup.SelectAble, string, []string) {
	proxy, group, err := findGroup(name)
	if err != nil || !selectable(proxy) {
		return nil, "", nil
	}
	var members []string
	for _, member := range group.Proxies() {
		members = append(members, member.Name())
	}
	return proxy.Adapter().(outboundgroup.SelectAble), group.Now(), members
}

// composedGroups maps the IDs of a composition's groups and WARP to their names, and the names back. A
// selection is kept by the group's ID, which holds when the groups are named in another language.
func composedGroups(report *controlpb.CompositionReport) (names, ids map[string]string) {
	names, ids = map[string]string{}, map[string]string{}
	for _, group := range report.GetGroups() {
		names[group.GetId()], ids[group.GetName()] = group.GetName(), group.GetId()
	}
	if warp := report.GetWarp(); warp != "" {
		names[compose.EgressWarp], ids[warp] = warp, compose.EgressWarp
	}
	return names, ids
}

func lookup(m map[string]string, key string) string {
	if value, ok := m[key]; ok {
		return value
	}
	return key
}

// GroupKey is the ID of the running composition's group with a name, else the name.
func (e *Engine) GroupKey(name string) string {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return lookup(e.groupIDs, name)
}

func (e *Engine) prepareTUN(cfg *config.Config) error {
	if e.tun == nil {
		return nil
	}
	return e.tun.prepare(&cfg.General.Tun, listener.LastTunConf)
}

func (e *Engine) settleTUN() {
	if e.tun != nil {
		e.tun.settle(listener.LastTunConf)
	}
	enabled := listener.GetTunConf().Enable
	e.mu.Lock()
	e.tunEnabled = enabled
	e.mu.Unlock()
}

func (e *Engine) Start(profile admission.Profile) (*controlpb.CompositionReport, error) {
	e.lifecycle.Lock()
	defer e.lifecycle.Unlock()
	if err := e.checkOpen(); err != nil {
		return nil, err
	}
	if state := e.State(); state == controlpb.RunState_RUN_STATE_RUNNING {
		return nil, ErrAlreadyRunning
	}
	admitted, err := e.admit(profile)
	if err != nil {
		return nil, err
	}
	cfg := admitted.cfg
	if err := e.probePorts(cfg); err != nil {
		e.setState(controlpb.RunState_RUN_STATE_FAILED, err)
		return nil, fmt.Errorf("%w: %w", ErrApplyFailed, err)
	}
	if err := e.prepareTUN(cfg); err != nil {
		e.setState(controlpb.RunState_RUN_STATE_FAILED, err)
		return nil, fmt.Errorf("%w: %w", ErrApplyFailed, err)
	}
	e.setState(controlpb.RunState_RUN_STATE_STARTING, nil)
	e.apply(admitted)
	if err := e.checkApplied(cfg); err != nil {
		e.teardown()
		e.setState(controlpb.RunState_RUN_STATE_FAILED, err)
		return nil, fmt.Errorf("%w: %w", ErrApplyFailed, err)
	}
	e.setState(controlpb.RunState_RUN_STATE_RUNNING, nil)
	return admitted.report, nil
}

func (e *Engine) Reload(profile admission.Profile) (*controlpb.CompositionReport, error) {
	e.lifecycle.Lock()
	defer e.lifecycle.Unlock()
	if err := e.checkOpen(); err != nil {
		return nil, err
	}
	if !e.running() {
		return nil, ErrNotRunning
	}
	admitted, err := e.admit(profile)
	if err != nil {
		return nil, err
	}
	cfg := admitted.cfg
	if err := e.probePorts(cfg); err != nil {
		return nil, fmt.Errorf("%w: %w", ErrApplyFailed, err)
	}
	if err := e.prepareTUN(cfg); err != nil {
		return nil, fmt.Errorf("%w: %w", ErrApplyFailed, err)
	}
	e.apply(admitted)
	if err := e.checkApplied(cfg); err != nil {
		e.mu.Lock()
		e.lastError = err
		e.mu.Unlock()
		return nil, fmt.Errorf("%w: %w", ErrApplyFailed, err)
	}
	e.mu.Lock()
	e.lastError = nil
	e.mu.Unlock()
	return admitted.report, nil
}

func (e *Engine) Stop() error {
	e.lifecycle.Lock()
	defer e.lifecycle.Unlock()
	if err := e.checkOpen(); err != nil {
		return err
	}
	switch e.State() {
	case controlpb.RunState_RUN_STATE_STOPPED:
		return nil
	case controlpb.RunState_RUN_STATE_RUNNING:
		e.setState(controlpb.RunState_RUN_STATE_STOPPING, nil)
		e.teardown()
	}
	e.setState(controlpb.RunState_RUN_STATE_STOPPED, nil)
	return nil
}

type inboundPort struct {
	name       string
	want, have int
	udp        bool
	address    string
	recreate   func(port int, tunnel C.Tunnel)
}

type InboundError struct {
	Missing []string
	Err     error
}

func (e *InboundError) Error() string {
	if e.Err != nil {
		return e.Err.Error()
	}
	return fmt.Sprintf("could not open %s; the mihomo log has the cause", strings.Join(e.Missing, ", "))
}

func (e *InboundError) Unwrap() error { return e.Err }

func (p inboundPort) unopened(err error) error {
	return &InboundError{Missing: []string{fmt.Sprintf("%s %d", p.name, p.want)}, Err: err}
}

func (e *Engine) inboundPorts(cfg *config.Config) []inboundPort {
	general := cfg.General
	ports := listener.GetPorts()
	inbounds := []inboundPort{
		{name: "port", want: general.Port, have: ports.Port, recreate: listener.ReCreateHTTP},
		{name: "socks-port", want: general.SocksPort, have: ports.SocksPort, udp: true, recreate: listener.ReCreateSocks},
		{name: "mixed-port", want: general.MixedPort, have: ports.MixedPort, udp: true, recreate: listener.ReCreateMixed},
		{name: "redir-port", want: general.RedirPort, have: ports.RedirPort, recreate: listener.ReCreateRedir},
		{name: "tproxy-port", want: general.TProxyPort, have: ports.TProxyPort, recreate: listener.ReCreateTProxy},
	}
	for i := range inbounds {
		inbounds[i].address = inboundAddress(general.BindAddress, inbounds[i].want, general.AllowLan)
	}
	share := inboundPort{name: "openweir-share-port", udp: true}
	if e.share != nil {
		share.have = listenerPort(e.share)
	}
	if wanted := cfg.Listeners[admission.ShareListener]; wanted != nil {
		share.want, share.address = listenerPort(wanted), wanted.RawAddress()
	}
	return append(inbounds, share)
}

func (e *Engine) probePorts(cfg *config.Config) error {
	ports := e.inboundPorts(cfg)
	open := make(map[int]bool, len(ports))
	for _, port := range ports {
		open[port.have] = true
	}
	for _, port := range ports {
		if port.want == 0 || open[port.want] {
			continue
		}
		tcp, err := net.Listen("tcp", port.address)
		if err != nil {
			return port.unopened(err)
		}
		tcp.Close()
		if port.udp {
			udp, err := net.ListenPacket("udp", port.address)
			if err != nil {
				return port.unopened(err)
			}
			udp.Close()
		}
	}
	return nil
}

func inboundAddress(bindAddress string, port int, allowLAN bool) string {
	switch {
	case !allowLAN:
		bindAddress = "127.0.0.1"
	case bindAddress == "*":
		bindAddress = ""
	}
	return net.JoinHostPort(bindAddress, strconv.Itoa(port))
}

func (e *Engine) checkApplied(cfg *config.Config) error {
	general := cfg.General
	var missing []string
	for _, port := range e.inboundPorts(cfg) {
		if port.want != 0 && port.want != port.have {
			missing = append(missing, fmt.Sprintf("%s %d", port.name, port.want))
		}
	}
	if general.Tun.Enable && !listener.GetTunConf().Enable {
		missing = append(missing, "TUN")
	}
	if len(missing) != 0 {
		return &InboundError{Missing: missing}
	}
	return nil
}

func idleConfig() (*config.Config, error) {
	source := fmt.Sprintf("mode: %s\nlog-level: %s\nrules: [MATCH,DIRECT]\n", tunnel.Mode(), log.Level())
	admitted, err := admitProfile(admission.Profile{Config: []byte(source)}, admission.Host{Tun: admission.TunNone})
	if err != nil {
		return nil, err
	}
	return admitted.cfg, nil
}

func (e *Engine) teardown() {
	e.stopGeo()
	e.setEntries(nil, 0)
	e.clearProbeResults()
	e.groupURLs.Clear()
	proxies := tunnel.Proxies()
	providers := tunnel.Providers()
	ruleProviders := tunnel.RuleProviders()
	executor.Shutdown()
	closeInbounds()
	e.share = nil
	if idle, err := idleConfig(); err != nil {
		log.Errorln("[engine] idle configuration: %s", err)
	} else {
		hub.ApplyConfig(idle)
	}
	e.closeMesh()
	e.settleTUN()
	statistic.DefaultManager.Range(func(c statistic.Tracker) bool {
		_ = c.Close()
		return true
	})
	for _, proxy := range proxies {
		_ = proxy.Close()
	}
	for _, provider := range providers {
		for _, proxy := range provider.Proxies() {
			_ = proxy.Close()
		}
		closeProvider(provider)
	}
	for _, provider := range ruleProviders {
		closeProvider(provider)
	}
}

func closeInbounds() {
	listener.PatchInboundListeners(nil, tunnel.Tunnel, true)
	listener.ReCreateHTTP(0, tunnel.Tunnel)
	listener.ReCreateSocks(0, tunnel.Tunnel)
	listener.ReCreateMixed(0, tunnel.Tunnel)
}

func closeProvider(provider any) {
	if closer, ok := provider.(io.Closer); ok {
		_ = closer.Close()
	}
}
