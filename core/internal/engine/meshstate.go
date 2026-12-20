package engine

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/metacubex/mihomo/adapter/outbound"

	"github.com/openweir/app-native/core/internal/controlpb"
)

const meshProbeTimeout = 2 * time.Second

const meshLoginTimeout = 20 * time.Second

func (e *Engine) MeshStatus(ctx context.Context) ([]*controlpb.MeshStatus, error) {
	if !e.running() {
		return nil, ErrNotRunning
	}
	outbounds := e.meshOutbounds()
	statuses := make([]*controlpb.MeshStatus, len(outbounds))
	var wait sync.WaitGroup
	for i, mesh := range outbounds {
		wait.Go(func() {
			probeCtx, cancel := context.WithTimeout(ctx, meshProbeTimeout)
			defer cancel()
			statuses[i] = mesh.status(probeCtx)
		})
	}
	wait.Wait()
	return statuses, nil
}

func (e *Engine) LoginMesh(ctx context.Context, name string) (string, error) {
	if !e.running() {
		return "", ErrNotRunning
	}
	network := e.meshOutbound(name)
	if network == nil {
		return "", fmt.Errorf("%w: the running configuration has no mesh outbound %q", ErrInvalidArgument, name)
	}
	ctx, cancel := context.WithTimeout(ctx, meshLoginTimeout)
	defer cancel()
	url, err := network.mesh.MeshLogin(ctx)
	if errors.Is(err, outbound.ErrMeshNoLogin) {
		return "", fmt.Errorf("%w: %s: %w", ErrInvalidArgument, name, err)
	}
	return url, err
}

func (m *meshOutbound) status(ctx context.Context) *controlpb.MeshStatus {
	status := m.mesh.MeshStatus(ctx)
	return &controlpb.MeshStatus{
		Name:        m.name,
		Id:          m.id,
		Type:        m.adapter.Type().String(),
		State:       meshState(status.State),
		Error:       status.Error,
		LoginUrl:    status.LoginURL,
		NodeId:      status.NodeID,
		NetworkName: status.NetworkName,
		Addresses:   status.Addresses,
		PeerCount:   uint32(status.PeerCount),
	}
}

func meshState(state outbound.MeshState) controlpb.MeshState {
	switch state {
	case outbound.MeshStarting:
		return controlpb.MeshState_MESH_STATE_STARTING
	case outbound.MeshNeedsLogin:
		return controlpb.MeshState_MESH_STATE_NEEDS_LOGIN
	case outbound.MeshWaiting:
		return controlpb.MeshState_MESH_STATE_WAITING
	case outbound.MeshOnline:
		return controlpb.MeshState_MESH_STATE_ONLINE
	case outbound.MeshFailed:
		return controlpb.MeshState_MESH_STATE_FAILED
	default:
		return controlpb.MeshState_MESH_STATE_UNSPECIFIED
	}
}
