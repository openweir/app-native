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
