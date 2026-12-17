package geodata

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/openweir/app-native/core/internal/geodata/geodatatest"
)

func TestDownload(t *testing.T) {
	var want []string
	for _, source := range Sources("geosite.dat") {
		want = append(want, strings.TrimPrefix(source, "https://"))
	}
	first, _, _ := strings.Cut(want[0], "/")
	all := len(want)
	for _, test := range []struct {
		name     string
		attempts int
		fail     bool
	}{
		{"first", 1, false}, {"404", 2, false}, {"stall", 2, false}, {"oversize", 2, false}, {"progress", 1, false}, {"last", all, false}, {"all", all, true}, {"deadline", 1, true},
	} {
		t.Run(test.name, func(t *testing.T) {
			dir := t.TempDir()
			target := filepath.Join(dir, "GeoSite.dat")
			if err := os.WriteFile(target, []byte("old"), 0600); err != nil {
				t.Fatal(err)
			}
			requests := make(chan string, 16)
			server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
				if strings.HasSuffix(request.URL.Path, ".sha256sum") {
					fmt.Fprint(writer, geodatatest.Checksum("geosite.dat", []byte("new")))
					return
				}
				requests <- request.Host + request.URL.Path
				if request.Host == first {
					switch test.name {
					case "stall", "deadline":
						fmt.Fprint(writer, "partial")
						writer.(http.Flusher).Flush()
						<-request.Context().Done()
						return
					case "oversize":
						writer.Header().Set("Content-Length", fmt.Sprint(MaxBytes+1))
						writer.WriteHeader(200)
						return
					case "progress":
						for _, part := range []string{"n", "e", "w"} {
							fmt.Fprint(writer, part)
							writer.(http.Flusher).Flush()
							time.Sleep(60 * time.Millisecond)
						}
						return
					}
				}
				if test.name == "all" || len(requests) < test.attempts {
					writer.WriteHeader(404)
					return
				}
				fmt.Fprint(writer, "new")
			}))
			defer server.Close()
			downloader := Downloader{Client: geodatatest.Client(server), Stall: 150 * time.Millisecond, Timeout: 3 * time.Second}
			if test.name == "deadline" {
				downloader.Timeout = 60 * time.Millisecond
			}
			err := downloader.Download(t.Context(), "geosite.dat", target, func(ctx context.Context, path string) error {
				if data, err := os.ReadFile(target); err != nil || string(data) != "old" {
					t.Fatalf("before rename: %q %v", data, err)
				}
				return os.Rename(path, target)
			})
			if (err != nil) != test.fail {
				t.Fatalf("download: %v", err)
			}
			var seen []string
			for len(requests) > 0 {
				seen = append(seen, <-requests)
			}
			if !slices.Equal(seen, want[:test.attempts]) {
				t.Fatalf("sources: %v", seen)
			}
			expected := "new"
			if test.fail {
				expected = "old"
			}
			if data, err := os.ReadFile(target); err != nil || string(data) != expected {
				t.Fatalf("after download: %q %v", data, err)
			}
			if entries, err := os.ReadDir(dir); err != nil || len(entries) != 1 {
				t.Fatalf("temp files: %v %v", entries, err)
			}
		})
	}
}

func TestDownloadChecksum(t *testing.T) {
	const (
		jsdelivr = "cdn.jsdelivr.net"
		mirror   = "cdn.jsdmirror.com"
		raw      = "raw.githubusercontent.com"
		release  = "github.com"
	)
	good := geodatatest.Checksum("geosite.dat", []byte("new"))
	jsDelivr := func(host string) bool { return strings.HasSuffix(host, "jsdelivr.net") }
	gitHub := func(host string) bool { return host == raw || host == release }
	for _, test := range []struct {
		name string
		// serve answers a request for the database (sum false) or its checksum (sum true); "" is a 404.
		serve     func(host string, sum bool) string
		installed bool
		files     []string
		sums      []string
	}{
		{
			name:      "match",
			serve:     func(string, bool) string { return "new" },
			installed: true, files: []string{jsdelivr}, sums: []string{mirror},
		},
		{
			name: "mismatch",
			serve: func(_ string, sum bool) string {
				if sum {
					return geodatatest.Checksum("geosite.dat", []byte("other"))
				}
				return "new"
			},
		},
		{
			name: "another file",
			serve: func(_ string, sum bool) string {
				if sum {
					return strings.Replace(good, "geosite.dat", "geoip.dat", 1)
				}
				return "new"
			},
		},
		{
			name: "same operator",
			serve: func(host string, _ bool) string {
				if gitHub(host) {
					return "new"
				}
				return ""
			},
			files: []string{jsdelivr, mirror, "cdn.jsdmirror.cn", "fastly.jsdelivr.net", "gcore.jsdelivr.net", "testingcf.jsdelivr.net", raw, release, "gh-proxy.com"},
			sums:  []string{jsdelivr, mirror, "cdn.jsdmirror.cn", "fastly.jsdelivr.net", "gcore.jsdelivr.net", "testingcf.jsdelivr.net", "gh-proxy.com"},
		},
		{
			name: "next source",
			serve: func(host string, sum bool) string {
				if jsDelivr(host) || host == raw && !sum {
					return "new"
				}
				return ""
			},
			installed: true,
			files:     []string{jsdelivr, mirror, "cdn.jsdmirror.cn", "fastly.jsdelivr.net", "gcore.jsdelivr.net", "testingcf.jsdelivr.net", raw},
			sums:      []string{mirror, "cdn.jsdmirror.cn", raw, release, "gh-proxy.com", jsdelivr},
		},
		{
			name: "checksum stall",
			serve: func(host string, sum bool) string {
				if sum && host == mirror {
					return "stall"
				}
				return "new"
			},
			installed: true, files: []string{jsdelivr}, sums: []string{mirror, "cdn.jsdmirror.cn"},
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			dir := t.TempDir()
			target := filepath.Join(dir, "GeoSite.dat")
			if err := os.WriteFile(target, []byte("old"), 0600); err != nil {
				t.Fatal(err)
			}
			files, sums := make(chan string, 32), make(chan string, 32)
			server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
				sum := strings.HasSuffix(request.URL.Path, ".sha256sum")
				if sum {
					sums <- request.Host
				} else {
					files <- request.Host
				}
				switch body := test.serve(request.Host, sum); {
				case body == "":
					writer.WriteHeader(404)
				case body == "stall":
					<-request.Context().Done()
				case sum && body == "new":
					fmt.Fprint(writer, good)
				default:
					fmt.Fprint(writer, body)
				}
			}))
			defer server.Close()
			downloader := Downloader{Client: geodatatest.Client(server), Stall: 150 * time.Millisecond, Timeout: 3 * time.Second}
			installs := 0
			err := downloader.Download(t.Context(), "geosite.dat", target, func(ctx context.Context, path string) error {
				installs++
				return os.Rename(path, target)
			})
			expected, want := "old", 0
			if test.installed {
				expected, want = "new", 1
			}
			if (err == nil) != test.installed || installs != want {
				t.Fatalf("download: %v, %d installs", err, installs)
			}
			if data, err := os.ReadFile(target); err != nil || string(data) != expected {
				t.Fatalf("after download: %q %v", data, err)
			}
			if test.files == nil {
				return
			}
			for _, want := range []struct {
				requests chan string
				hosts    []string
			}{{files, test.files}, {sums, test.sums}} {
				var seen []string
				for len(want.requests) > 0 {
					seen = append(seen, <-want.requests)
				}
				if !slices.Equal(seen, want.hosts) {
					t.Fatalf("requests: %v, want %v", seen, want.hosts)
				}
			}
		})
	}
}
