package geodata

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/openweir/subconv/mirrors"
)

const (
	MaxBytes         = 256 << 20
	maxChecksumBytes = 4 << 10
	repo             = "MetaCubeX/meta-rules-dat"
)

// Sources are where a database is, in the order to try them: the files of meta-rules-dat's release
// branch on every file host, then the asset of its release on every release host.
func Sources(file string) []string {
	var urls []string
	for _, source := range sources(file) {
		urls = append(urls, source.url)
	}
	return urls
}

type source struct{ url, operator string }

func sources(file string) []source {
	var out []source
	files := mirrors.Files(repo, "release", file)
	for i, host := range mirrors.FileHosts(repo, "release") {
		out = append(out, source{files[i], host.Operator})
	}
	releases := mirrors.Releases(repo, "latest", file)
	for i, host := range mirrors.ReleaseHosts() {
		out = append(out, source{releases[i], host.Operator})
	}
	return out
}

type Downloader struct {
	Client         *http.Client
	Stall, Timeout time.Duration
}

// Download fetches a database from its sources in turn and installs the first whose SHA-256 matches
// the .sha256sum that a host of another operator serves beside it.
func (downloader Downloader) Download(ctx context.Context, file, target string, install func(context.Context, string) error) error {
	ctx, cancel := context.WithTimeout(ctx, downloader.Timeout)
	defer cancel()
	sums := map[string][]byte{}
	var last error
	for _, from := range sources(file) {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		last = downloader.fetch(ctx, from, file, target, sums, install)
		if last == nil {
			return nil
		}
	}
	return fmt.Errorf("all sources failed: %w", last)
}

func (downloader Downloader) fetch(ctx context.Context, from source, file, target string, sums map[string][]byte, install func(context.Context, string) error) error {
	attempt, cancel := context.WithCancel(ctx)
	defer cancel()
	request, err := http.NewRequestWithContext(attempt, http.MethodGet, from.url, nil)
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
	digest := sha256.New()
	size, err := io.Copy(io.MultiWriter(temp, digest), io.LimitReader(body, MaxBytes+1))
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
	if err = downloader.confirm(ctx, from, file, digest.Sum(nil), sums); err != nil {
		return err
	}
	return install(ctx, temp.Name())
}

// confirm looks for the digest in the .sha256sum of the hosts of every operator but the one that
// served the file, in source order. sums keeps each host's answer, nil if it gave none.
func (downloader Downloader) confirm(ctx context.Context, from source, file string, digest []byte, sums map[string][]byte) error {
	answered := false
	for _, host := range sources(file + ".sha256sum") {
		if host.operator == from.operator {
			continue
		}
		sum, asked := sums[host.url]
		if !asked {
			sum = downloader.checksum(ctx, host.url, file)
			if ctx.Err() != nil {
				return ctx.Err()
			}
			sums[host.url] = sum
		}
		if bytes.Equal(sum, digest) {
			return nil
		}
		answered = answered || sum != nil
	}
	if answered {
		return errors.New("checksum mismatch")
	}
	return errors.New("no other operator served a checksum")
}

func (downloader Downloader) checksum(ctx context.Context, url, file string) []byte {
	ctx, cancel := context.WithTimeout(ctx, downloader.Stall)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil
	}
	response, err := downloader.Client.Do(request)
	if err != nil {
		return nil
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, maxChecksumBytes+1))
	if err != nil || len(data) > maxChecksumBytes {
		return nil
	}
	return parseChecksum(data, file)
}

// parseChecksum reads a sha256sum line: the hex digest, then optionally the file's name.
func parseChecksum(data []byte, file string) []byte {
	fields := strings.Fields(string(data))
	if len(fields) == 0 || len(fields) > 2 || len(fields) == 2 && strings.TrimPrefix(fields[1], "*") != file {
		return nil
	}
	sum, err := hex.DecodeString(fields[0])
	if err != nil || len(sum) != sha256.Size {
		return nil
	}
	return sum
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
