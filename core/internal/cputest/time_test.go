package cputest

import (
	"testing"
	"testing/synctest"
	"time"
)

func TestNowExcludesSleep(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		start := Now(t)
		time.Sleep(time.Hour)
		if elapsed := Now(t) - start; elapsed < 0 || elapsed >= time.Hour {
			t.Fatalf("process CPU time during a simulated hour of sleep = %s", elapsed)
		}
	})
}

func TestNowAdvances(t *testing.T) {
	start := Now(t)
	for range 1_000_000 {
		if Now(t) > start {
			return
		}
	}
	t.Fatal("process CPU time did not advance")
}
