package engine

import (
	"github.com/metacubex/mihomo/component/dialer"
	"golang.org/x/sys/unix"
)

func bindProbe(fd int, name string, _ bool, mark int) error {
	if name != "" {
		if err := unix.BindToDevice(fd, name); err != nil {
			return err
		}
	}
	if mark == 0 {
		mark = int(dialer.DefaultRoutingMark.Load())
	}
	if mark != 0 {
		return unix.SetsockoptInt(fd, unix.SOL_SOCKET, unix.SO_MARK, mark)
	}
	return nil
}
