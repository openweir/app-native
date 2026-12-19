package qualify

import (
	"testing"
	"time"
)

func TestRelayDelay(t *testing.T) {
	now := time.Unix(100, 0)
	var d direction
	for _, udp := range []bool{false, true} {
		for _, rtt := range []float64{0, 50, 200, 0} {
			at, ok := d.schedule(now, condition{RTT: rtt}, 1200, udp)
			if !ok || at.Sub(now) != time.Duration(rtt)*time.Millisecond/2 {
				t.Fatalf("udp=%t rtt=%g: %v, %t", udp, rtt, at, ok)
			}
		}
	}
}

func TestRelayLoss(t *testing.T) {
	var a, b direction
	dropped := 0
	for range 10000 {
		c := condition{Loss: 25}
		_, ok := a.schedule(time.Time{}, c, 1200, true)
		_, again := b.schedule(time.Time{}, c, 1200, true)
		if ok != again {
			t.Fatal("non-reproducible loss")
		}
		if !ok {
			dropped++
		}
	}
	if dropped < 2300 || dropped > 2700 {
		t.Fatalf("dropped %d", dropped)
	}
	for _, udp := range []bool{false, true} {
		if _, ok := a.schedule(time.Time{}, condition{Loss: 100}, 1, udp); ok == udp {
			t.Fatalf("udp=%t delivered=%t", udp, ok)
		}
	}
}

func TestRelayRate(t *testing.T) {
	now := time.Unix(100, 0)
	for _, rtt := range []int{0, 50} {
		var d direction
		c := condition{Rate: 8, RTT: float64(rtt)}
		for i := 1; i <= max(10, rtt); i++ {
			at, ok := d.schedule(now, c, 1000, true)
			if !ok || at.Sub(now) != time.Duration(i+rtt/2)*time.Millisecond {
				t.Fatalf("packet %d: %v %v", i, at, ok)
			}
		}
		if _, ok := d.schedule(now, c, 1, true); ok {
			t.Fatal("accepted packet beyond queue capacity")
		}
		if _, ok := d.schedule(now.Add(time.Millisecond), c, 1000, true); !ok {
			t.Fatal("queue did not drain")
		}
	}
	var d direction
	for i := 1; i <= 3; i++ {
		at, ok := d.schedule(now, condition{Rate: 8}, 64000, false)
		if !ok || at.Sub(now) != time.Duration(i*64)*time.Millisecond {
			t.Fatalf("TCP chunk %d: %v", i, at)
		}
	}
	if (condition{}).capacity() != 256<<10 || (condition{RTT: 200}).capacity() != 25000000 || (condition{RTT: 50, Rate: 100}).capacity() != 625000 {
		t.Fatal("wrong TCP capacity")
	}
}
