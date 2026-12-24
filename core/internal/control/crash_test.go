package control

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"google.golang.org/protobuf/proto"

	"github.com/openweir/app-native/core/internal/controlpb"
	"github.com/openweir/app-native/core/internal/peer"
)

func listCrashReports(r *controlpb.Request) {
	r.Method = &controlpb.Request_ListCrashReports{ListCrashReports: &controlpb.ListCrashReportsRequest{}}
}

func clearCrashReports(r *controlpb.Request) {
	r.Method = &controlpb.Request_ClearCrashReports{ClearCrashReports: &controlpb.ClearCrashReportsRequest{}}
}

func TestCrashReportsAreTheOwners(t *testing.T) {
	directory := t.TempDir()
	path := filepath.Join(directory, "go-1-2.log")
	if err := os.WriteFile(path, []byte("panic: boom"), 0o600); err != nil {
		t.Fatal(err)
	}
	stamp := time.UnixMilli(1_700_000_000_000)
	if err := os.Chtimes(path, stamp, stamp); err != nil {
		t.Fatal(err)
	}
	dispatcher := New(Options{
		Engine: unlinked{}, HostMethods: true, Host: &fakeHost{owner: "S-1-5-21-1"}, CrashDir: directory,
	})
	t.Cleanup(dispatcher.Close)
	owner, other, idle := peer.Identity{UserID: "S-1-5-21-1"}, peer.Identity{UserID: "S-1-5-21-2"}, peer.Identity{UserID: "idle"}
	ctx := context.Background()
	for id, method := range []func(*controlpb.Request){listCrashReports, clearCrashReports} {
		expectError(t, callAs(t, dispatcher, ctx, other, request(uint64(1+id), method)), uint64(1+id), CodeOwnedByOtherUser)
		expectError(t, callAs(t, dispatcher, ctx, idle, request(uint64(5+id), method)), uint64(5+id), CodeNotClaimed)
	}
	list := func(id uint64) []*controlpb.CrashReport {
		response := callAs(t, dispatcher, ctx, owner, request(id, listCrashReports))
		expectOK(t, response)
		return response.GetListCrashReports().GetReports()
	}
	want := &controlpb.CrashReport{Name: "go-1-2.log", ModifiedUnixMs: stamp.UnixMilli(), Size: 11, Text: "panic: boom"}
	if reports := list(10); len(reports) != 1 || !proto.Equal(reports[0], want) {
		t.Fatalf("reports = %v", reports)
	}
	expectOK(t, callAs(t, dispatcher, ctx, owner, request(11, clearCrashReports)))
	if reports := list(12); len(reports) != 0 {
		t.Fatalf("after clearing: %v", reports)
	}
}

func TestCrashReportsThatCannotBeRead(t *testing.T) {
	dispatcher := New(Options{Engine: unlinked{}, CrashDir: "a\x00b"})
	t.Cleanup(dispatcher.Close)
	for id, method := range []func(*controlpb.Request){listCrashReports, clearCrashReports} {
		expectError(t, call(t, dispatcher, request(uint64(1+id), method)), uint64(1+id), CodeCrashReportsFailed)
	}
}
