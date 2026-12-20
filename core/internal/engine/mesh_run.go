package engine

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"

	"github.com/metacubex/mihomo/adapter"
	"github.com/metacubex/mihomo/adapter/outbound"
	"github.com/metacubex/mihomo/component/proxydialer"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/log"

	"github.com/openweir/app-native/core/internal/compose"
)

var meshKinds = []string{"tailscale", "zerotier", "easytier"}

type meshOutbound struct {
	name        string
	id          string
	adapter     C.ProxyAdapter
	mesh        outbound.Mesh
	fingerprint string
}

var meshForProxy = func(proxy *adapter.Proxy) outbound.Mesh {
	mesh, _ := proxydialer.UnwrapAdapter(proxy.Adapter()).(outbound.Mesh)
	return mesh
}

func meshFingerprints(doc map[string]any) (names []string, fingerprints map[string]string) {
	fingerprints = map[string]string{}
	items, _ := doc["proxies"].([]any)
	for _, item := range items {
		proxy, ok := item.(map[string]any)
		if !ok {
			continue
		}
		name, _ := proxy["name"].(string)
		kind, _ := proxy["type"].(string)
		if name == "" || !slices.Contains(meshKinds, kind) {
			continue
		}
		data, err := json.Marshal(proxy)
		if err != nil {
			continue
		}
		names = append(names, name)
		fingerprints[name] = string(data)
	}
	return names, fingerprints
}

type meshRun struct {
	order    []string
	next     map[string]*meshOutbound
	fresh    []*meshOutbound
	replaced []C.ProxyAdapter
	networks []string
}

func (e *Engine) adoptMesh(admitted *admittedConfig) *meshRun {
	order, fingerprints := meshFingerprints(admitted.doc)
	ids := map[string]string{}
	for _, mesh := range admitted.report.GetMesh() {
		ids[mesh.GetName()] = mesh.GetId()
	}
	run := &meshRun{next: map[string]*meshOutbound{}, networks: admitted.networks}
	e.meshMu.Lock()
	running := e.mesh
	e.meshMu.Unlock()
	kept := map[string]bool{}
	for _, name := range order {
		proxy, ok := admitted.cfg.Proxies[name].(*adapter.Proxy)
		if !ok {
			continue
		}
		network := &meshOutbound{name: name, id: ids[name], fingerprint: fingerprints[name]}
		if old := running[name]; old != nil && old.fingerprint == network.fingerprint {
			parsed := proxy.ProxyAdapter
			proxy.ProxyAdapter = old.adapter
			_ = parsed.Close()
			network.mesh = old.mesh
			kept[name] = true
		} else {
			network.mesh = meshForProxy(proxy)
			if network.mesh == nil {
				continue
			}
			if _, configured := ids[name]; configured {
				run.fresh = append(run.fresh, network)
			}
		}
		network.adapter = proxy.ProxyAdapter
		run.order = append(run.order, name)
		run.next[name] = network
	}
	for name, old := range running {
		if !kept[name] {
			run.replaced = append(run.replaced, old.adapter)
		}
	}
	return run
}

func closeReplaced(run *meshRun) {
	for _, outbound := range run.replaced {
		_ = outbound.Close()
	}
}

func (e *Engine) runMesh(run *meshRun) {
	e.meshMu.Lock()
	e.mesh, e.meshOrder = run.next, run.order
	e.meshMu.Unlock()
	if run.networks != nil {
		pruneMeshState(e.home, run.networks)
	}
	for _, network := range run.fresh {
		network.mesh.StartMesh()
	}
}

func (e *Engine) closeMesh() {
	e.meshMu.Lock()
	running := e.mesh
	e.mesh, e.meshOrder = nil, nil
	e.meshMu.Unlock()
	for _, outbound := range running {
		_ = outbound.adapter.Close()
	}
}

func (e *Engine) meshOutbounds() []*meshOutbound {
	e.meshMu.Lock()
	defer e.meshMu.Unlock()
	out := make([]*meshOutbound, 0, len(e.meshOrder))
	for _, name := range e.meshOrder {
		out = append(out, e.mesh[name])
	}
	return out
}

func (e *Engine) meshOutbound(name string) *meshOutbound {
	e.meshMu.Lock()
	defer e.meshMu.Unlock()
	return e.mesh[name]
}

func pruneMeshState(home string, keep []string) {
	root := filepath.Join(home, compose.MeshStateRoot)
	entries, err := os.ReadDir(root)
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			log.Warnln("[engine] mesh state: %s", err)
		}
		return
	}
	for _, entry := range entries {
		name := entry.Name()
		if !entry.IsDir() || !compose.IsNetworkID(name) || slices.Contains(keep, name) {
			continue
		}
		if err := os.RemoveAll(filepath.Join(root, name)); err != nil {
			log.Warnln("[engine] mesh state of %s: %s", name, err)
		}
	}
}
