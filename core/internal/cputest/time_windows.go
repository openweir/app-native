package cputest

import (
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

func Now(t testing.TB) time.Duration {
	t.Helper()
	var creation, exit, kernel, user windows.Filetime
	if err := windows.GetProcessTimes(windows.CurrentProcess(), &creation, &exit, &kernel, &user); err != nil {
		t.Fatalf("GetProcessTimes for process CPU time: %v", err)
	}
	return filetimeDuration(user) + filetimeDuration(kernel)
}

func filetimeDuration(ft windows.Filetime) time.Duration {
	ticks := uint64(ft.HighDateTime)<<32 | uint64(ft.LowDateTime)
	return time.Duration(ticks) * 100 * time.Nanosecond
}
