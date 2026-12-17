package geodata

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/openweir/subconv/mirrors"
)

const MaxBytes = 256 << 20

// Sources are where a database is, in the order to try them: the files of meta-rules-dat's release
// branch on every file host, then the asset of its release on every release host.
func Sources(file string) []string {
	const repo = "MetaCubeX/meta-rules-dat"
	return append(mirrors.Files(repo, "release", file), mirrors.Releases(repo, "latest", file)...)
}

type Downloader struct {
	Client         *http.Client
	Stall, Timeout time.Duration
}

func (downloader Downloader) Download(ctx context.Context, file, target string, install func(context.Context, string) error) error {
	ctx, cancel := context.WithTimeout(ctx, downloader.Timeout)
	defer cancel()
	var last error
	for _, source := range Sources(file) {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		last = downloader.fetch(ctx, source, target, install)
		if last == nil {
			return nil
		}
	}
	return fmt.Errorf("all sources failed: %w", last)
}

func (downloader Downloader) fetch(ctx context.Context, source, target string, install func(context.Context, string) error) error {
	attempt, cancel := context.WithCancel(ctx)
	defer cancel()
	request, err := http.NewRequestWithContext(attempt, http.MethodGet, source, nil)
	if err != nil {
		return err
	}
	timer := time.AfterFunc(downloader.Stall, cancel)
	defer timer.Stop()
	response, err := downloader.Client.Do(request)
	if err != nil {
		if attempt.Err() != nil {
			return errors.New("download stalled")
		}
		return errors.New("request failed")
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("HTTP %d", response.StatusCode)
	}
	if response.ContentLength > MaxBytes {
		return errors.New("database too large")
	}
	temp, err := os.CreateTemp(filepath.Dir(target), ".geo-download-*")
	if err != nil {
		return err
	}
	defer os.Remove(temp.Name())
	body := progressReader{response.Body, timer, downloader.Stall}
	size, err := io.Copy(temp, io.LimitReader(body, MaxBytes+1))
	timer.Stop()
	if err == nil && (size == 0 || size > MaxBytes) {
		err = errors.New("invalid database size")
	}
	if err == nil {
		err = temp.Sync()
	}
	if closeErr := temp.Close(); err == nil {
		err = closeErr
	}
	if attempt.Err() != nil {
		return errors.New("download stalled")
	}
	if err != nil {
		return err
	}
	return install(ctx, temp.Name())
}

type progressReader struct {
	io.Reader
	timer *time.Timer
	stall time.Duration
}

func (reader progressReader) Read(buffer []byte) (int, error) {
	count, err := reader.Reader.Read(buffer)
	if count > 0 {
		reader.timer.Reset(reader.stall)
	}
	return count, err
}
