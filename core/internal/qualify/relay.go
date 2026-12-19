package qualify

import (
	"encoding/binary"
	"math/rand"
	"net"
	"net/netip"
	"sync"
	"sync/atomic"
	"time"
)

type condition struct {
	RTT  float64 `json:"rtt_ms"`
	Loss float64 `json:"loss_pct"`
	Rate float64 `json:"rate_mbps"`
}

func (c condition) delay() time.Duration { return time.Duration(c.RTT * float64(time.Millisecond) / 2) }
func (c condition) capacity() int {
	rate := c.Rate
	if rate == 0 {
		rate = 1000
	}
	return max(256<<10, int(rate*c.RTT*125))
}

type direction struct {
	bytes  atomic.Int64
	mu     sync.Mutex
	next   time.Time
	rng    *rand.Rand
	seed   int64
	bucket bucket
}

type bucket struct {
	last   time.Time
	tokens float64
	rate   float64
}

// Negative tokens are bytes waiting for transmission.
func (b *bucket) reserve(now time.Time, c condition, n int) (time.Time, bool) {
	if b.rate != c.Rate || b.last.IsZero() {
		*b = bucket{last: now, rate: c.Rate}
	}
	bytesPerSecond := c.Rate * 125000
	b.tokens = min(float64(n), b.tokens+now.Sub(b.last).Seconds()*bytesPerSecond)
	b.last = now
	if float64(n)-b.tokens > c.Rate*125*max(c.RTT, 10) {
		return time.Time{}, false
	}
	b.tokens -= float64(n)
	return now.Add(time.Duration(-b.tokens * 1e9 / bytesPerSecond)), true
}

func (d *direction) schedule(now time.Time, c condition, n int, udp bool) (time.Time, bool) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if udp && c.Loss > 0 {
		if d.rng == nil {
			d.rng = rand.New(rand.NewSource(d.seed))
		}
		if d.rng.Float64()*100 < c.Loss {
			return time.Time{}, false
		}
	}
	if c.Rate == 0 {
		d.next = time.Time{}
		d.bucket = bucket{}
	} else if udp {
		at, ok := d.bucket.reserve(now, c, n)
		if !ok {
			return time.Time{}, false
		}
		now = at
	} else {
		if d.next.After(now) {
			now = d.next
		}
		now = now.Add(time.Duration(float64(n) * 8000 / c.Rate))
		d.next = now
	}
	return now.Add(c.delay()), true
}

type relay struct {
	current   *atomic.Pointer[condition]
	up, down  direction
	server    string
	socksPort int
}

type chunk struct {
	at   time.Time
	data []byte
}

var buffers = sync.Pool{New: func() any { return new([64 << 10]byte) }}

func (r *relay) pipe(dst, src *net.TCPConn, d *direction) {
	queue := make(chan chunk, 512)
	done := make(chan struct{})
	var inFlight int
	space := sync.NewCond(new(sync.Mutex))
	go func() {
		defer close(done)
		failed := false
		for item := range queue {
			if !failed {
				time.Sleep(time.Until(item.at))
				if _, err := dst.Write(item.data); err != nil {
					failed = true
					src.Close()
					dst.Close()
				}
			}
			buffers.Put((*[64 << 10]byte)(item.data[:cap(item.data)]))
			space.L.Lock()
			inFlight -= len(item.data)
			space.Signal()
			space.L.Unlock()
		}
		dst.CloseWrite()
	}()
	offset := 0
	for {
		space.L.Lock()
		for inFlight >= r.current.Load().capacity() {
			space.Wait()
		}
		size := min(64<<10, r.current.Load().capacity()-inFlight)
		space.L.Unlock()
		if size <= 0 {
			continue
		}
		buf := buffers.Get().(*[64 << 10]byte)
		n, err := src.Read(buf[:size])
		if n > 0 {
			// The authenticated SOCKS inbound advertises its own port in BND.PORT.
			if d == &r.down && r.socksPort != 0 && offset < 14 {
				var port [2]byte
				binary.BigEndian.PutUint16(port[:], uint16(r.socksPort))
				for i := max(12, offset); i < min(14, offset+n); i++ {
					buf[i-offset] = port[i-12]
				}
				offset += n
			}
			d.bytes.Add(int64(n))
			at, _ := d.schedule(time.Now(), *r.current.Load(), n, false)
			space.L.Lock()
			inFlight += n
			space.L.Unlock()
			queue <- chunk{at, buf[:n]}
		} else {
			buffers.Put(buf)
		}
		if err != nil {
			break
		}
	}
	close(queue)
	<-done
}

func (r *relay) tcp(c net.Conn) {
	server, err := net.Dial("tcp4", r.server)
	if err != nil {
		return
	}
	defer server.Close()
	a, b := c.(*net.TCPConn), server.(*net.TCPConn)
	done := make(chan struct{})
	go func() { r.pipe(b, a, &r.up); close(done) }()
	r.pipe(a, b, &r.down)
	<-done
}

type datagram struct {
	chunk
	socket *net.UDPConn
	to     netip.AddrPort
}

func deliver(q <-chan datagram) {
	for p := range q {
		time.Sleep(time.Until(p.at))
		send(p.socket, p.data, p.to)
	}
}

func (r *relay) enqueue(q chan<- datagram, d *direction, b []byte, c *net.UDPConn, to netip.AddrPort) {
	d.bytes.Add(int64(len(b)))
	at, ok := d.schedule(time.Now(), *r.current.Load(), len(b), true)
	if ok {
		q <- datagram{chunk{at, append([]byte(nil), b...)}, c, to}
	}
}

func send(c *net.UDPConn, b []byte, to netip.AddrPort) {
	if to.IsValid() {
		c.WriteToUDPAddrPort(b, to)
	} else {
		c.Write(b)
	}
}

// udpBuffer keeps bursts at loopback speed from turning into loss the condition did not ask for.
const udpBuffer = 4 << 20

func (r *relay) udp(front *net.UDPConn) {
	front.SetReadBuffer(udpBuffer)
	front.SetWriteBuffer(udpBuffer)
	addr, _ := net.ResolveUDPAddr("udp4", r.server)
	up, down := make(chan datagram, 16384), make(chan datagram, 16384)
	go deliver(up)
	go deliver(down)
	var mu sync.Mutex
	var readers sync.WaitGroup
	sessions := map[netip.AddrPort]*net.UDPConn{}
	defer func() {
		mu.Lock()
		for _, c := range sessions {
			c.Close()
		}
		mu.Unlock()
		readers.Wait()
		close(up)
		close(down)
	}()
	b := make([]byte, 65535)
	for {
		n, client, err := front.ReadFromUDPAddrPort(b)
		if err != nil {
			return
		}
		mu.Lock()
		c := sessions[client]
		if c == nil {
			c, err = net.DialUDP("udp4", nil, addr)
			if err != nil {
				mu.Unlock()
				continue
			}
			c.SetReadBuffer(udpBuffer)
			c.SetWriteBuffer(udpBuffer)
			sessions[client] = c
			readers.Go(func() {
				defer c.Close()
				defer func() { mu.Lock(); delete(sessions, client); mu.Unlock() }()
				buf := make([]byte, 65535)
				for {
					size, err := c.Read(buf)
					if err != nil {
						return
					}
					r.enqueue(down, &r.down, buf[:size], front, client)
				}
			})
		}
		mu.Unlock()
		c.SetReadDeadline(time.Now().Add(2 * time.Minute))
		r.enqueue(up, &r.up, b[:n], c, netip.AddrPort{})
	}
}
