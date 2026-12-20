package cputest

import (
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

func TestFiletimeDuration(t *testing.T) {
	ft := windows.Filetime{HighDateTime: 1, LowDateTime: 10_000_000}
	want := (1<<32)*100*time.Nanosecond + time.Second
	if got := filetimeDuration(ft); got != want {
		t.Fatalf("filetimeDuration(%v) = %s, want %s", ft, got, want)
	}
}
