package sysproxy

import (
	"encoding/json"
	"testing"
)

func TestTunnelOnlyPausesLocalListeners(t *testing.T) {
	for _, settings := range []Settings{
		{Flags: Direct | Proxy, Server: "127.0.0.1:7890", Bypass: "lan.example"},
		{Flags: Direct | Proxy | AutoDetect, Server: "http=localhost:8000;https=[::1]:8001;socks=127.0.0.2:8080;"},
		{Flags: Direct | AutoProxyURL, AutoConfigURL: "http://[::1]:7890/proxy.pac"},
	} {
		paused, ok := settings.ForTunnel()
		if !ok || paused.Flags != settings.Flags&^(Proxy|AutoProxyURL) || paused.Server != settings.Server || paused.Bypass != settings.Bypass || paused.AutoConfigURL != settings.AutoConfigURL {
			t.Fatalf("pause %+v = %+v (%v)", settings, paused, ok)
		}
		backup := Backup{Settings: settings, Paused: true}
		if restored, ok := backup.Restore(paused); !ok || restored != settings {
			t.Fatalf("restore %+v = %+v (%v)", settings, restored, ok)
		}
		paused.Bypass = "other.example"
		if _, ok := backup.Restore(paused); ok {
			t.Fatal("overwrote an edit made while connected")
		}
	}
	for _, settings := range []Settings{
		{Flags: Direct, Server: "127.0.0.1:7890"},
		{Flags: Direct | Proxy, Server: "127.0.0.1:0"},
		{Flags: Direct | Proxy, Server: "http=127.0.0.1:7890;https=proxy.example:8080"},
		{Flags: Direct | Proxy, Server: "localhost.example:7890"},
		{Flags: Direct | AutoDetect},
		{Flags: Direct | AutoProxyURL, AutoConfigURL: "https://corp.example/proxy.pac"},
		{Flags: Direct | Proxy | AutoProxyURL, Server: "127.0.0.1:7890", AutoConfigURL: "https://proxy.example"},
	} {
		if paused, ok := settings.ForTunnel(); ok {
			t.Fatalf("paused unrelated %+v as %+v", settings, paused)
		}
	}
}

func TestLegacySnapshotOnlyRestoresOverOpenWeir(t *testing.T) {
	var backup Backup
	if err := json.Unmarshal([]byte(`{"flags":3,"server":"proxy.example:7890"}`), &backup); err != nil {
		t.Fatal(err)
	}
	if previous, ok := backup.Restore(Core(9347)); !ok || previous.Server != "proxy.example:7890" {
		t.Fatalf("legacy snapshot gave %+v, %v", previous, ok)
	}
	if _, ok := backup.Restore(Settings{Flags: Direct}); ok {
		t.Fatal("undid a newer change")
	}
	backup.Port = 9347
	if _, ok := backup.Restore(Core(9348)); ok {
		t.Fatal("undid a different port")
	}
}
