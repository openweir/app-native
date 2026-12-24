package main

/*
#include <stdlib.h>
*/
import "C"

import (
	"context"
	"encoding/json"
	"path/filepath"
	"sync"
	"time"
	"unsafe"

	"github.com/openweir/subconv/rules"

	"github.com/openweir/app-native/core/internal/admission"
	"github.com/openweir/app-native/core/internal/control"
	"github.com/openweir/app-native/core/internal/crashlog"
	"github.com/openweir/app-native/core/internal/engine"
	"github.com/openweir/app-native/core/internal/frame"
	"github.com/openweir/app-native/core/internal/operation"
	"github.com/openweir/app-native/core/internal/peer"
)

var (
	lifecycle  sync.Mutex
	crashOnce  sync.Once
	tunnel     *engine.Engine
	dispatcher *control.Dispatcher
)

//export openweir_tunnel_network
func openweir_tunnel_network() *C.char {
	network := admission.FDNetwork
	data, err := json.Marshal(map[string]any{
		"ipv4_address": network.Inet4.Addr(), "ipv4_prefix_length": network.Inet4.Bits(),
		"ipv6_address": network.Inet6.Addr(), "ipv6_prefix_length": network.Inet6.Bits(),
		"dns_server": network.DNSServer(), "mtu": network.MTU,
	})
	if err != nil {
		panic(err)
	}
	return C.CString(string(data))
}

//export openweir_attach_tun
func openweir_attach_tun(fd C.int, home *C.char, includeAll C.int) *C.char {
	lifecycle.Lock()
	defer lifecycle.Unlock()
	defer operation.Guard("attach_tunnel", 50*time.Second, operation.Terminate)()
	if tunnel != nil {
		return C.CString("tunnel already attached")
	}
	directory := C.GoString(home)
	crashes := filepath.Join(directory, "crashes")
	crashOnce.Do(func() { _, _ = crashlog.Open(crashes) })
	opened, err := engine.New(engine.Options{
		HomeDir: directory, Tun: admission.TunFD, TunFD: int(fd),
		IncludeAllNetworks: includeAll != 0, TemplateHosts: rules.DefaultHosts(),
	})
	if err != nil {
		return C.CString(err.Error())
	}
	tunnel = opened
	dispatcher = control.New(control.Options{Engine: opened, CrashDir: crashes, OnUnresponsive: operation.Terminate})
	return nil
}

//export openweir_detach_tun
func openweir_detach_tun() {
	lifecycle.Lock()
	defer lifecycle.Unlock()
	if tunnel == nil {
		return
	}
	dispatcher.Close()
	dispatcher.Wait()
	defer operation.Guard("detach_tunnel", 20*time.Second, operation.Terminate)()
	_ = tunnel.Close()
	tunnel, dispatcher = nil, nil
}

//export openweir_handle_message
func openweir_handle_message(data unsafe.Pointer, size C.size_t, length *C.size_t) unsafe.Pointer {
	lifecycle.Lock()
	defer lifecycle.Unlock()
	var response []byte
	switch {
	case size > frame.MaxRequestBytes:
		response = control.EncodeFailure(0, control.CodeInvalidRequest, "request exceeds the size limit")
	case dispatcher == nil:
		response = control.EncodeFailure(0, control.CodeNotRunning, "no tunnel attached")
	default:
		response = dispatcher.Handle(context.Background(), peer.Identity{}, C.GoBytes(data, C.int(size)))
	}
	*length = C.size_t(len(response))
	return C.CBytes(response)
}

//export openweir_free
func openweir_free(buffer unsafe.Pointer) { C.free(buffer) }

func main() {}
