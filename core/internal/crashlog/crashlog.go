package crashlog

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"runtime/debug"
	"slices"
	"strings"
	"sync/atomic"
	"time"
	"unicode/utf8"
)

const (
	MaxFiles       = 20
	MaxBytes int64 = 64 << 20
	MaxAge         = 30 * 24 * time.Hour
	// MaxText is how much of one report List reads: MaxFiles of them stay well under a control
	// frame's limit.
	MaxText = 64 << 10
)

var namePattern = regexp.MustCompile(`^go-[0-9]+-[1-9][0-9]*\.log$`)
var nativePattern = regexp.MustCompile(`(?i)^openweir-service\.exe\.[0-9]+\.dmp$`)

// own names the file this process's crash would go to.
var own atomic.Pointer[string]

type Report struct {
	Name     string
	Modified time.Time
	Size     int64
	Text     string
}

func Open(directory string) (func(), error) {
	if err := os.MkdirAll(directory, 0o750); err != nil {
		return nil, err
	}
	info, err := os.Lstat(directory)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() {
		return nil, fmt.Errorf("crash directory is not a directory")
	}
	if err := Prune(directory, time.Now()); err != nil {
		return nil, err
	}
	base := fmt.Sprintf("go-%d-%d.log", time.Now().UnixNano(), os.Getpid())
	name := filepath.Join(directory, base)
	file, err := os.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o640)
	if err != nil {
		return nil, err
	}
	err = debug.SetCrashOutput(file, debug.CrashOptions{})
	_ = file.Close()
	if err != nil {
		_ = os.Remove(name)
		return nil, err
	}
	own.Store(&base)
	return func() {
		_ = debug.SetCrashOutput(nil, debug.CrashOptions{})
		own.CompareAndSwap(&base, nil)
		if info, err := os.Lstat(name); err == nil && info.Size() == 0 {
			_ = os.Remove(name)
		}
	}, nil
}

func Prune(directory string, now time.Time) error {
	return prune(directory, now, namePattern, MaxFiles)
}

func PruneNative(directory string, now time.Time) error {
	return prune(directory, now, nativePattern, 5)
}

func prune(directory string, now time.Time, pattern *regexp.Regexp, limit int) error {
	files, err := matching(directory, pattern)
	if err != nil {
		return err
	}
	var size int64
	count := 0
	for _, file := range files {
		stale := now.Sub(file.ModTime()) > MaxAge
		empty := file.Size() == 0 && now.Sub(file.ModTime()) > 24*time.Hour
		if stale || empty || count >= limit || size+file.Size() > MaxBytes {
			if err := os.Remove(filepath.Join(directory, file.Name())); err != nil {
				return err
			}
		} else if file.Size() > 0 {
			count++
			size += file.Size()
		}
	}
	return nil
}

// matching gives the regular files of a pattern, the newest first.
func matching(directory string, pattern *regexp.Regexp) ([]os.FileInfo, error) {
	entries, err := os.ReadDir(directory)
	if err != nil {
		return nil, err
	}
	var files []os.FileInfo
	for _, entry := range entries {
		if !pattern.MatchString(entry.Name()) || entry.Type()&os.ModeSymlink != 0 {
			continue
		}
		info, err := entry.Info()
		if err == nil && info.Mode().IsRegular() {
			files = append(files, info)
		}
	}
	slices.SortFunc(files, func(a, b os.FileInfo) int { return b.ModTime().Compare(a.ModTime()) })
	return files, nil
}

// written gives the reports of processes that crashed, the newest first: a file is empty until
// its process does, and this process's own is still open.
func written(directory string) ([]os.FileInfo, error) {
	files, err := matching(directory, namePattern)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	current := own.Load()
	return slices.DeleteFunc(files, func(file os.FileInfo) bool {
		return file.Size() == 0 || current != nil && file.Name() == *current
	}), err
}

// List reads the newest reports, at most MaxFiles of them with MaxText of text each.
func List(directory string) ([]Report, error) {
	files, err := written(directory)
	if err != nil {
		return nil, err
	}
	files = files[:min(len(files), MaxFiles)]
	reports := make([]Report, 0, len(files))
	for _, file := range files {
		text, err := read(filepath.Join(directory, file.Name()))
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		reports = append(reports, Report{Name: file.Name(), Modified: file.ModTime(), Size: file.Size(), Text: text})
	}
	return reports, nil
}

func read(name string) (string, error) {
	file, err := os.Open(name)
	if err != nil {
		return "", err
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, MaxText))
	if err != nil {
		return "", err
	}
	text := strings.ToValidUTF8(string(data), "\uFFFD")
	if len(text) <= MaxText {
		return text, nil
	}
	end := MaxText
	for !utf8.RuneStart(text[end]) {
		end--
	}
	return text[:end], nil
}

// Clear removes every report List can give, the older ones it leaves out too.
func Clear(directory string) error {
	files, err := written(directory)
	if err != nil {
		return err
	}
	for _, file := range files {
		if err := os.Remove(filepath.Join(directory, file.Name())); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	return nil
}
