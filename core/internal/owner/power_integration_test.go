package owner

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"testing"
	"time"

	"google.golang.org/protobuf/proto"

	"github.com/openweir/app-native/core/internal/admission"
	"github.com/openweir/app-native/core/internal/control"
	"github.com/openweir/app-native/core/internal/controlpb"
	"github.com/openweir/app-native/core/internal/engine"
	"github.com/openweir/app-native/core/internal/geodata/geodatatest"
	"github.com/openweir/app-native/core/internal/porttest"
	"github.com/openweir/app-native/core/internal/power"
	"github.com/openweir/app-native/core/internal/product"
)

func TestWakeRestoresSelectionWithTheRealCore(t *testing.T) {
	const childHome = "OPENWEIR_OWNER_POWER_TEST_HOME"
	root := os.Getenv(childHome)
	if root == "" {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		command := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestWakeRestoresSelectionWithTheRealCore$")
		command.Env = append(os.Environ(), childHome+"="+t.TempDir())
		if output, err := command.CombinedOutput(); err != nil {
			t.Fatalf("real-core recovery: %v\n%s", err, output)
		}
		return
	}
	machine := newMachine()
	machine.sessions[1] = alice
	if err := SaveRecord(root, Record{SID: alice, Session: 1}); err != nil {
		t.Fatal(err)
	}
	host, home, err := Open(context.Background(), root, machine, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	if err := geodatatest.Write(home); err != nil {
		t.Fatal(err)
	}
	core, err := engine.New(engine.Options{HomeDir: home, Tun: admission.TunNone})
	if err != nil {
		t.Fatal(err)
	}
	dispatcher := control.New(control.Options{Engine: core, Host: host, HostMethods: true})
	defer func() { host.Close(); dispatcher.Close(); _ = core.Close() }()
	host.Attach(dispatcher)
	settle(t, host)
	port := porttest.Free(t)
	config := fmt.Sprintf(`mixed-port: %d
mode: rule
proxies:
  - {name: direct-a, type: direct}
  - {name: direct-b, type: direct}
proxy-groups:
  - {name: OUT, type: select, proxies: [direct-a, direct-b]}
rules: ["MATCH,OUT"]
`, port)
	send := func(request *controlpb.Request) {
		t.Helper()
		request.ProtocolVersion = product.ProtocolVersion
		encoded, err := proto.Marshal(request)
		if err != nil {
			t.Fatal(err)
		}
		response := &controlpb.Response{}
		if err := proto.Unmarshal(dispatcher.Handle(context.Background(), as(alice, 1), encoded), response); err != nil {
			t.Fatal(err)
		}
		if response.GetError() != nil {
			t.Fatal(response.GetError())
		}
	}
	send(&controlpb.Request{Id: 1, Method: &controlpb.Request_Start{Start: &controlpb.StartRequest{
		Source:  &controlpb.StartRequest_ConfigYaml{ConfigYaml: config},
		Options: &controlpb.RunOptions{MixedPort: uint32(port), SystemProxyEnabled: true},
	}}})
	send(&controlpb.Request{Id: 3, Method: &controlpb.Request_SelectProxy{SelectProxy: &controlpb.SelectProxyRequest{Group: "OUT", Proxy: "direct-b"}}})
	host.mu.Lock()
	keptMember := host.profile.GetOptions().GetSelections()["OUT"]
	host.mu.Unlock()
	if keptMember != "direct-b" {
		t.Fatalf("kept member = %q", keptMember)
	}
	send(&controlpb.Request{Id: 2, Method: &controlpb.Request_SetMode{SetMode: &controlpb.SetModeRequest{Mode: controlpb.Mode_MODE_GLOBAL}}})
	host.PowerChanged(power.Event{Cycle: 1, Sleeping: true})
	eventually(t, func() bool { return !dispatcher.Running() && !host.SystemProxyEnabled() })
	send(&controlpb.Request{Id: 4, Method: &controlpb.Request_Reload{Reload: &controlpb.ReloadRequest{
		Source:  &controlpb.ReloadRequest_ConfigYaml{ConfigYaml: config},
		Options: &controlpb.RunOptions{MixedPort: uint32(port)},
	}}})
	send(&controlpb.Request{Id: 5, Method: &controlpb.Request_SelectProxy{SelectProxy: &controlpb.SelectProxyRequest{Group: "OUT", Proxy: "direct-a"}}})
	send(&controlpb.Request{Id: 6, Method: &controlpb.Request_SetMode{SetMode: &controlpb.SetModeRequest{Mode: controlpb.Mode_MODE_DIRECT}}})
	send(&controlpb.Request{Id: 7, Method: &controlpb.Request_SetSystemProxy{SetSystemProxy: &controlpb.SetSystemProxyRequest{Enabled: true}}})
	if host.SystemProxyEnabled() {
		t.Fatal("enabled the proxy before wake")
	}
	host.PowerChanged(power.Event{Cycle: 1})
	eventually(t, func() bool {
		state, _ := host.RecoveryStatus()
		return dispatcher.Running() && state == controlpb.RecoveryState_RECOVERY_STATE_NONE && host.SystemProxyEnabled()
	})
	group, err := core.GetGroup("OUT", controlpb.GroupSort_GROUP_SORT_UNSPECIFIED)
	if err != nil || group.GetNow() != "direct-a" {
		t.Fatalf("selection after wake: %v, %v", group, err)
	}
	if mode := core.Status().GetMode(); mode != controlpb.Mode_MODE_DIRECT {
		t.Fatalf("mode after wake: %v", mode)
	}
	if (kept{home}).resumeInterrupted() {
		t.Fatal("successful wake retained its crash-loop guard")
	}
}
