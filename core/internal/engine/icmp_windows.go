package engine

import (
	"context"
	"encoding/binary"
	"net"
	"net/netip"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var ipHelper = windows.NewLazySystemDLL("iphlpapi.dll")

func echo(ctx context.Context, ip netip.Addr, iface string, _ int) uint32 {
	var src netip.Addr
	if iface != "" {
		nic, err := net.InterfaceByName(iface)
		if err != nil {
			return 0
		}
		addrs, err := nic.Addrs()
		if err != nil {
			return 0
		}
		for _, addr := range addrs {
			prefix, err := netip.ParsePrefix(addr.String())
			if err == nil && prefix.Addr().Is4() == ip.Is4() && prefix.Addr().IsGlobalUnicast() {
				src = prefix.Addr()
				break
			}
		}
		if !src.IsValid() {
			return 0
		}
	}
	create := "IcmpCreateFile"
	if ip.Is6() {
		create = "Icmp6CreateFile"
	}
	handle, _, _ := ipHelper.NewProc(create).Call()
	if handle == uintptr(windows.InvalidHandle) {
		return 0
	}
	defer ipHelper.NewProc("IcmpCloseHandle").Call(handle)
	deadline, ok := ctx.Deadline()
	if !ok || ctx.Err() != nil {
		return 0
	}
	timeout := uintptr(max(time.Until(deadline).Milliseconds(), 1))
	var reply [128]uint32
	var count uintptr
	data := [4]byte{'p', 'i', 'n', 'g'}
	if ip.Is6() {
		source := windows.RawSockaddrInet6{Family: windows.AF_INET6}
		if src.IsValid() {
			source.Addr = src.As16()
		}
		dest := windows.RawSockaddrInet6{Family: windows.AF_INET6, Addr: ip.As16()}
		count, _, _ = ipHelper.NewProc("Icmp6SendEcho2").Call(handle, 0, 0, 0, uintptr(unsafe.Pointer(&source)), uintptr(unsafe.Pointer(&dest)), uintptr(unsafe.Pointer(&data)), 4, 0, uintptr(unsafe.Pointer(&reply)), unsafe.Sizeof(reply), timeout)
		if count == 0 || reply[7] != 0 {
			return 0
		}
		return max(reply[8], 1)
	}
	dest := uintptr(binary.LittleEndian.Uint32(ip.AsSlice()))
	if src.IsValid() {
		count, _, _ = ipHelper.NewProc("IcmpSendEcho2Ex").Call(handle, 0, 0, 0, uintptr(binary.LittleEndian.Uint32(src.AsSlice())), dest, uintptr(unsafe.Pointer(&data)), 4, 0, uintptr(unsafe.Pointer(&reply)), unsafe.Sizeof(reply), timeout)
	} else {
		count, _, _ = ipHelper.NewProc("IcmpSendEcho").Call(handle, dest, uintptr(unsafe.Pointer(&data)), 4, 0, uintptr(unsafe.Pointer(&reply)), unsafe.Sizeof(reply), timeout)
	}
	if count == 0 || reply[1] != 0 {
		return 0
	}
	return max(reply[2], 1)
}
