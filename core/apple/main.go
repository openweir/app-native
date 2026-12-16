package main

/*
#include <stdbool.h>
#include <stdlib.h>
*/
import "C"

import (
	"path/filepath"
	"sync"
	"unsafe"

	"github.com/openweir/app-native/core/internal/control"
	"github.com/openweir/app-native/core/internal/crashlog"
	"github.com/openweir/app-native/core/internal/frame"
)

var crashOnce sync.Once

//export openweir_crash_logs
func openweir_crash_logs(home *C.char) {
	crashOnce.Do(func() { _, _ = crashlog.Open(filepath.Join(C.GoString(home), "crashes")) })
}

//export openweir_tunnel_network
func openweir_tunnel_network(length *C.size_t) unsafe.Pointer {
	data := networkJSON()
	*length = C.size_t(len(data))
	return C.CBytes(data)
}

//export openweir_attach_tun
func openweir_attach_tun(fd C.int, home *C.char, resources *C.char, include_all_networks C.bool) *C.char {
	if err := attach(int(fd), C.GoString(home), bool(include_all_networks)); err != nil {
		return C.CString(err.Error())
	}
	return nil
}

//export openweir_detach_tun
func openweir_detach_tun() {
	detach()
}

//export openweir_handle_message
func openweir_handle_message(request unsafe.Pointer, requestLength C.size_t, responseLength *C.size_t) unsafe.Pointer {
	var response []byte
	if requestLength > frame.MaxRequestBytes {
		response = control.EncodeFailure(0, control.CodeInvalidRequest, "request exceeds the size limit")
	} else {
		response = handle(C.GoBytes(request, C.int(requestLength)))
	}
	*responseLength = C.size_t(len(response))
	return C.CBytes(response)
}

//export openweir_free
func openweir_free(buffer unsafe.Pointer) {
	C.free(buffer)
}

func main() {}
