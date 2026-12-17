package engine

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"time"

	C "github.com/metacubex/mihomo/constant"
)

// FetchRequest is one HTTP request to send through a node.
type FetchRequest struct {
	Proxy    string
	Method   string
	URL      string
	Headers  map[string]string
	Body     []byte
	Timeout  time.Duration
	MaxBytes int
}

// FetchResponse holds header names lower-cased, the first value of each, and the body cut at
// the request's MaxBytes.
type FetchResponse struct {
	Status  int
	Headers map[string]string
	Body    []byte
}

const maxFetchBytes = 1 << 20

// Fetch sends one request through a node, not following redirects; it stops when ctx ends.
func (e *Engine) Fetch(ctx context.Context, request FetchRequest) (FetchResponse, error) {
	if !e.lifecycle.TryRLock() {
		return FetchResponse{}, ErrBusy
	}
	if !e.running() {
		e.lifecycle.RUnlock()
		return FetchResponse{}, ErrNotRunning
	}
	proxy, ok := findProxy(request.Proxy)
	e.lifecycle.RUnlock()
	if !ok || !leaf(proxy) {
		return FetchResponse{}, fmt.Errorf("%w: no node named %q", ErrInvalidArgument, request.Proxy)
	}
	timeout := request.Timeout
	if timeout <= 0 {
		timeout = defaultDelayTimeout
	}
	ctx, cancel := context.WithTimeout(ctx, min(timeout, maxDelayTimeout))
	defer cancel()
	method := request.Method
	if method == "" {
		method = http.MethodGet
	}
	req, err := http.NewRequestWithContext(ctx, method, request.URL, bytes.NewReader(request.Body))
	if err != nil {
		return FetchResponse{}, fmt.Errorf("%w: %v", ErrInvalidArgument, err)
	}
	for name, value := range request.Headers {
		req.Header.Set(name, value)
	}
	transport := &http.Transport{
		DisableKeepAlives: true,
		DialContext: func(ctx context.Context, _, address string) (net.Conn, error) {
			var metadata C.Metadata
			if err := metadata.SetRemoteAddress(address); err != nil {
				return nil, err
			}
			return proxy.DialContext(ctx, &metadata)
		},
	}
	defer transport.CloseIdleConnections()
	resp, err := transport.RoundTrip(req)
	if err != nil {
		return FetchResponse{}, err
	}
	defer resp.Body.Close()
	limit := request.MaxBytes
	if limit <= 0 || limit > maxFetchBytes {
		limit = maxFetchBytes
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, int64(limit)))
	if err != nil {
		return FetchResponse{}, err
	}
	headers := make(map[string]string, len(resp.Header))
	for name, values := range resp.Header {
		if len(values) != 0 {
			headers[strings.ToLower(name)] = values[0]
		}
	}
	return FetchResponse{Status: resp.StatusCode, Headers: headers, Body: body}, nil
}

// leaf reports whether a proxy is a node of its own rather than a group or a built-in outbound.
func leaf(proxy C.Proxy) bool {
	switch proxy.Type() {
	case C.Selector, C.URLTest, C.Fallback, C.LoadBalance, C.Relay,
		C.Direct, C.Reject, C.RejectDrop, C.Compatible, C.Pass, C.PassRule, C.Rematch, C.Dns, C.Nowhere:
		return false
	}
	return proxy.Type().String() != "Unknown"
}
