package qualify

import (
	"bytes"
	"encoding/binary"
	"errors"
	"io"
	"net"
	"strings"
	"testing"
	"time"
)

func TestUploadRequiresProgressAndValidCounts(t *testing.T) {
	for _, tc := range []struct {
		name       string
		counts     []uint64
		incomplete bool
	}{
		{"no feedback", nil, true},
		{"missing final count", []uint64{1024}, true},
		{"regressing count", []uint64{1024, 512}, false},
		{"more than sent", []uint64{1 << 32}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var feedback, sent bytes.Buffer
			if err := binary.Write(&feedback, binary.BigEndian, tc.counts); err != nil {
				t.Fatal(err)
			}
			rw := struct {
				io.Reader
				io.Writer
			}{&feedback, &sent}
			start := time.Now()
			n, err := uploadBytes(rw, start, start.Add(time.Second))
			if n != 0 || err == nil {
				t.Fatalf("incomplete transfer reported %d bytes, %v", n, err)
			}
			if len(tc.counts) == 0 && sent.Len() != 32<<10 {
				t.Fatalf("queued %d bytes without feedback", sent.Len())
			}
			if tc.incomplete {
				if !errors.Is(err, io.EOF) {
					t.Fatal(err)
				}
			} else if !strings.Contains(err.Error(), "invalid upload count") {
				t.Fatal(err)
			}
		})
	}
}

func TestUploadDrainsTargetFeedback(t *testing.T) {
	c, peer := net.Pipe()
	defer c.Close()
	defer peer.Close()
	go upload(peer)
	start := time.Now()
	c.SetDeadline(start.Add(3 * time.Second))
	n, err := uploadBytes(c, start, start.Add(100*time.Millisecond))
	if err != nil || n < 32<<10 {
		t.Fatalf("confirmed %d bytes, %v", n, err)
	}
}

func TestResourceProbeClosesWithoutHalfClose(t *testing.T) {
	c, peer := net.Pipe()
	defer c.Close()
	defer peer.Close()
	done := make(chan struct{})
	go func() {
		target(peer)
		close(done)
	}()
	deadline := time.Now().Add(3 * time.Second)
	c.SetDeadline(deadline)
	if err := roundTrip(c, []byte("Rx"), make([]byte, 1)); err != nil {
		t.Fatal(err)
	}
	if err := roundTrip(c, []byte("y"), make([]byte, 1)); err != nil {
		t.Fatal(err)
	}
	select {
	case <-done:
	case <-time.After(time.Until(deadline)):
		t.Fatal("probe still waiting for EOF")
	}
}
