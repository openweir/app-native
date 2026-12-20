package engine

import (
	"context"
	"errors"
	"testing"

	"github.com/metacubex/mihomo/adapter"
	"github.com/metacubex/mihomo/adapter/outbound"
	C "github.com/metacubex/mihomo/constant"
	"google.golang.org/protobuf/proto"

	"github.com/openweir/app-native/core/internal/controlpb"
)

type fakeMesh struct {
	*outbound.Base
	status   outbound.MeshStatus
	loginURL string
	loginErr error
	started  bool
}

func (m *fakeMesh) StartMesh() {
	m.started = true
}

func (m *fakeMesh) MeshStatus(context.Context) outbound.MeshStatus {
	return m.status
}

func (m *fakeMesh) MeshLogin(context.Context) (string, error) {
	return m.loginURL, m.loginErr
}

func TestMeshStatusMapping(t *testing.T) {
	fake := &fakeMesh{Base: outbound.NewBase(outbound.BaseOption{Name: "lab", Type: C.EasyTier})}
	proxy := adapter.NewProxy(outbound.NewAutoCloseProxyAdapter(fake))
	network := &meshOutbound{name: proxy.Name(), id: "mesh:et", adapter: proxy.Adapter(), mesh: meshForProxy(proxy)}
	if network.mesh != fake {
		t.Fatalf("wrapped mesh = %T", network.mesh)
	}
	engine := &Engine{state: controlpb.RunState_RUN_STATE_RUNNING}
	engine.runMesh(&meshRun{
		order: []string{"lab"},
		next:  map[string]*meshOutbound{"lab": network},
		fresh: []*meshOutbound{network},
	})
	defer engine.closeMesh()
	if !fake.started {
		t.Fatal("StartMesh was not called")
	}
	for _, tc := range []struct {
		status outbound.MeshStatus
		want   *controlpb.MeshStatus
	}{
		{outbound.MeshStatus{State: outbound.MeshStarting},
			&controlpb.MeshStatus{State: controlpb.MeshState_MESH_STATE_STARTING}},
		{outbound.MeshStatus{State: outbound.MeshNeedsLogin, LoginURL: "https://example.org/login"},
			&controlpb.MeshStatus{State: controlpb.MeshState_MESH_STATE_NEEDS_LOGIN, LoginUrl: "https://example.org/login"}},
		{outbound.MeshStatus{State: outbound.MeshWaiting, Addresses: []string{"10.1.2.3/24"}},
			&controlpb.MeshStatus{State: controlpb.MeshState_MESH_STATE_WAITING, Addresses: []string{"10.1.2.3/24"}}},
		{outbound.MeshStatus{State: outbound.MeshOnline, NodeID: "a1b2c3", NetworkName: "office",
			Addresses: []string{"10.1.2.3/24", "fd00::1/128"}, PeerCount: 12},
			&controlpb.MeshStatus{State: controlpb.MeshState_MESH_STATE_ONLINE, NodeId: "a1b2c3", NetworkName: "office",
				Addresses: []string{"10.1.2.3/24", "fd00::1/128"}, PeerCount: 12}},
		{outbound.MeshStatus{State: outbound.MeshFailed, Error: "join failed"},
			&controlpb.MeshStatus{State: controlpb.MeshState_MESH_STATE_FAILED, Error: "join failed"}},
		{outbound.MeshStatus{State: "unknown"},
			&controlpb.MeshStatus{State: controlpb.MeshState_MESH_STATE_UNSPECIFIED}},
	} {
		fake.status = tc.status
		tc.want.Name, tc.want.Id, tc.want.Type = "lab", "mesh:et", "EasyTier"
		got, err := engine.MeshStatus(t.Context())
		if err != nil || len(got) != 1 || !proto.Equal(got[0], tc.want) {
			t.Errorf("%s: got %v, %v, want %v", tc.status.State, got, err, tc.want)
		}
	}
}

func TestMeshLogin(t *testing.T) {
	fake := &fakeMesh{loginURL: "https://example.org/sign-in"}
	engine := &Engine{
		state: controlpb.RunState_RUN_STATE_RUNNING,
		mesh:  map[string]*meshOutbound{"lab": {mesh: fake}},
	}
	if url, err := engine.LoginMesh(t.Context(), "lab"); err != nil || url != fake.loginURL {
		t.Fatalf("LoginMesh = %q, %v", url, err)
	}
	fake.loginURL, fake.loginErr = "", errors.New("login failed")
	if _, err := engine.LoginMesh(t.Context(), "lab"); !errors.Is(err, fake.loginErr) {
		t.Fatalf("LoginMesh error = %v", err)
	}
}
