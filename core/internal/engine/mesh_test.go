package engine

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/metacubex/mihomo/adapter"
	"github.com/metacubex/mihomo/adapter/outbound"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/constant/features"
	"github.com/metacubex/mihomo/tunnel"

	"github.com/openweir/app-native/core/internal/admission"
	"github.com/openweir/app-native/core/internal/compose"
	"github.com/openweir/app-native/core/internal/controlpb"
	"github.com/openweir/app-native/core/internal/porttest"
)

func easyTierNetwork(id, name, secret string) *controlpb.MeshNetwork {
	return &controlpb.MeshNetwork{Id: id, Name: name, Network: &controlpb.MeshNetwork_Easytier{Easytier: &controlpb.EasyTierNetwork{
		NetworkName: "lab", NetworkSecret: secret, Peers: []string{"tcp://198.51.100.1:11010"}}}}
}

func zeroTierNetwork(id, name string) *controlpb.MeshNetwork {
	return &controlpb.MeshNetwork{Id: id, Name: name, Network: &controlpb.MeshNetwork_Zerotier{Zerotier: &controlpb.ZeroTierNetwork{
		NetworkId: "8056c2e21c000001"}}}
}

func meshProfile(port int, networks ...*controlpb.MeshNetwork) admission.Profile {
	composed := composition(`{"version": 1}`)
	composed.Mesh = networks
	return admission.Profile{Composition: composed, Options: admission.RunOptions{MixedPort: uint16(port)}}
}

type fakeStarts struct {
	mu      sync.Mutex
	started []string
	failing map[string]error
	done    chan string
}

type trackedMesh struct {
	C.ProxyAdapter
	outbound.Mesh
	starts *fakeStarts
	closed atomic.Bool
}

func (m *trackedMesh) StartMesh() {
	m.starts.mu.Lock()
	m.starts.started = append(m.starts.started, m.Name())
	m.starts.mu.Unlock()
	m.starts.done <- m.Name()
}

func (m *trackedMesh) MeshStatus(ctx context.Context) outbound.MeshStatus {
	if err := m.starts.failing[m.Name()]; err != nil {
		return outbound.MeshStatus{State: outbound.MeshFailed, Error: err.Error()}
	}
	return m.Mesh.MeshStatus(ctx)
}

func (m *trackedMesh) Close() error {
	m.closed.Store(true)
	return m.ProxyAdapter.Close()
}

func replaceStartMesh(t *testing.T) *fakeStarts {
	t.Helper()
	fake := &fakeStarts{failing: map[string]error{}, done: make(chan string, 16)}
	original := meshForProxy
	meshForProxy = func(proxy *adapter.Proxy) outbound.Mesh {
		mesh := original(proxy)
		if mesh == nil {
			t.Fatalf("%T has no mesh interface", proxy.Adapter())
		}
		tracked := &trackedMesh{ProxyAdapter: proxy.Adapter(), Mesh: mesh, starts: fake}
		proxy.ProxyAdapter = tracked
		return tracked
	}
	t.Cleanup(func() { meshForProxy = original })
	return fake
}

func (f *fakeStarts) waitStarts(t *testing.T, n int) []string {
	t.Helper()
	for range n {
		<-f.done
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Sorted(slices.Values(f.started))
}

func running(name string) *trackedMesh {
	return tunnel.Proxies()[name].Adapter().(*trackedMesh)
}

func TestNetworksAreOutboundsMihomoBuilds(t *testing.T) {
	networks := []*controlpb.MeshNetwork{easyTierNetwork("et", "实验室", "s"), zeroTierNetwork("zt", "公司")}
	if features.WithGVisor {
		networks = append(networks, &controlpb.MeshNetwork{Id: "ts", Name: "家里", Via: "proxy",
			Network: &controlpb.MeshNetwork_Tailscale{Tailscale: &controlpb.TailscaleNetwork{
				AuthKey: "tskey-auth-x", ControlUrl: "https://hs.example", Hostname: "laptop"}}})
	}
	admitted, err := admitProfile(meshProfile(17890, networks...), noTUN)
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]C.AdapterType{"实验室": C.EasyTier, "公司": C.ZeroTier, "家里": C.Tailscale}
	for _, network := range networks {
		proxy, ok := admitted.cfg.Proxies[network.GetName()]
		if !ok || proxy.Type() != want[network.GetName()] {
			t.Errorf("%s: %v", network.GetName(), proxy)
		}
	}
	if !slices.Equal(admitted.networks, []string{"et", "zt", "ts"}[:len(networks)]) {
		t.Fatalf("networks = %v", admitted.networks)
	}
}

func TestMeshOutboundsStartAndCarryOver(t *testing.T) {
	starts := replaceStartMesh(t)
	engine := openEngine(t, admission.TunNone)
	port := porttest.Free(t)
	if _, err := engine.Start(meshProfile(port, easyTierNetwork("et1", "一", "s"), easyTierNetwork("et2", "二", "s"))); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = engine.Stop() })
	if got := starts.waitStarts(t, 2); !slices.Equal(got, []string{"一", "二"}) {
		t.Fatalf("started %v", got)
	}
	first, second := running("一"), running("二")

	if _, err := engine.Reload(meshProfile(port, easyTierNetwork("et1", "一", "s"), easyTierNetwork("et2", "二", "s"))); err != nil {
		t.Fatal(err)
	}
	if running("一") != first || running("二") != second {
		t.Fatal("a reload with the same settings replaced a mesh outbound")
	}
	global, _ := groupOf(tunnel.Proxies()["GLOBAL"])
	for _, member := range global.Proxies() {
		if member.Name() == "一" && member.Adapter() != first {
			t.Fatal("GLOBAL holds another outbound")
		}
	}
	if first.closed.Load() || second.closed.Load() {
		t.Fatal("a kept outbound was closed")
	}

	if _, err := engine.Reload(meshProfile(port, easyTierNetwork("et1", "一", "new"))); err != nil {
		t.Fatal(err)
	}
	if got := starts.waitStarts(t, 1); !slices.Equal(got, []string{"一", "一", "二"}) {
		t.Fatalf("started %v", got)
	}
	if running("一") == first || !first.closed.Load() || !second.closed.Load() {
		t.Fatal("the replaced outbounds still run")
	}
	if _, ok := tunnel.Proxies()["二"]; ok {
		t.Fatal("the removed network is still an outbound")
	}

	last := running("一")
	if err := engine.Stop(); err != nil {
		t.Fatal(err)
	}
	if !last.closed.Load() {
		t.Fatal("Stop left a mesh outbound running")
	}
}

func TestMeshStateOfRemovedNetworksGoes(t *testing.T) {
	replaceStartMesh(t)
	engine := openEngine(t, admission.TunNone)
	root := filepath.Join(testHome, compose.MeshStateRoot)
	for _, dir := range []string{"gone", "kept", "not a network"} {
		if err := os.MkdirAll(filepath.Join(root, dir), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	t.Cleanup(func() { _ = os.RemoveAll(root) })
	if _, err := engine.Validate(meshProfile(0, easyTierNetwork("kept", "留下", "s"))); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(root, "gone")); err != nil {
		t.Fatalf("Validate removed state: %v", err)
	}
	if _, err := engine.Start(meshProfile(porttest.Free(t), easyTierNetwork("kept", "留下", "s"))); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = engine.Stop() })
	entries, err := os.ReadDir(root)
	if err != nil {
		t.Fatal(err)
	}
	var left []string
	for _, entry := range entries {
		left = append(left, entry.Name())
	}
	if !slices.Equal(left, []string{"kept", "not a network"}) {
		t.Fatalf("left %v", left)
	}
}

func TestMeshStatus(t *testing.T) {
	starts := replaceStartMesh(t)
	starts.failing["公司"] = errors.New("configured ZeroTier identity collides")
	engine := openEngine(t, admission.TunNone)
	if _, err := engine.MeshStatus(context.Background()); !errors.Is(err, ErrNotRunning) {
		t.Fatalf("MeshStatus while stopped = %v", err)
	}
	profile := meshProfile(porttest.Free(t), easyTierNetwork("et", "实验室", "s"), zeroTierNetwork("zt", "公司"))
	if _, err := engine.Start(profile); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = engine.Stop() })
	starts.waitStarts(t, 2)
	statuses, err := engine.MeshStatus(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, status := range statuses {
		got = append(got, status.Name+" "+status.Id+" "+status.Type+" "+status.State.String()+" "+status.Error)
	}
	want := []string{
		"实验室 mesh:et EasyTier MESH_STATE_STARTING ",
		"公司 mesh:zt ZeroTier MESH_STATE_FAILED configured ZeroTier identity collides",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("statuses = %q", got)
	}

	for name, wantErr := range map[string]error{"实验室": ErrInvalidArgument, "公司": ErrInvalidArgument, "nowhere": ErrInvalidArgument} {
		if _, err := engine.LoginMesh(context.Background(), name); !errors.Is(err, wantErr) {
			t.Errorf("LoginMesh(%s) = %v", name, err)
		}
	}
}

func TestOverrideMeshOutboundsWaitForTraffic(t *testing.T) {
	starts := replaceStartMesh(t)
	engine := openEngine(t, admission.TunNone)
	profile := meshProfile(porttest.Free(t), easyTierNetwork("et", "实验室", "s"))
	profile.Overrides = [][]byte{[]byte(`prepend-proxies:
  - {name: 公司, type: zerotier, network: 8056c2e21c000001}
  - {name: 机房, type: easytier, network-name: n, network-secret: s, peers: ['tcp://198.51.100.1:11010'],
     no-listener: false, listeners: ['tcp://0.0.0.0:11010']}
`)}
	report, err := engine.Start(profile)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = engine.Stop() })
	if got := starts.waitStarts(t, 1); !slices.Equal(got, []string{"实验室"}) {
		t.Fatalf("started %v", got)
	}
	select {
	case name := <-starts.done:
		t.Fatalf("%s started without a connection", name)
	case <-time.After(200 * time.Millisecond):
	}
	var restricted []string
	for _, warning := range report.GetWarnings() {
		if warning.GetReason() == compose.ReasonMeshRestricted {
			restricted = append(restricted, warning.GetEntryId()+" "+warning.GetTarget())
		}
	}
	if want := []string{"机房 listeners", "机房 no-listener"}; !slices.Equal(restricted, want) {
		t.Fatalf("restricted %v", restricted)
	}
	statuses, err := engine.MeshStatus(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(statuses) != 3 {
		t.Fatalf("statuses = %v", statuses)
	}
}

func TestMeshStatusDuringReloads(t *testing.T) {
	replaceStartMesh(t)
	engine := openEngine(t, admission.TunNone)
	port := porttest.Free(t)
	if _, err := engine.Start(meshProfile(port, easyTierNetwork("et", "实验室", "s"))); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = engine.Stop() })
	done := make(chan struct{})
	var wait sync.WaitGroup
	wait.Go(func() {
		for {
			select {
			case <-done:
				return
			default:
				if _, err := engine.MeshStatus(context.Background()); err != nil {
					t.Error(err)
					return
				}
			}
		}
	})
	for range 5 {
		if _, err := engine.Reload(meshProfile(port, easyTierNetwork("et", "实验室", "s"))); err != nil {
			t.Fatal(err)
		}
	}
	close(done)
	wait.Wait()
}
