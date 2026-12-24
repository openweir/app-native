package crashlog

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"unicode/utf8"
)

func TestCaptureInChild(t *testing.T) {
	if directory := os.Getenv("OPENWEIR_CRASH_PROBE"); directory != "" {
		closeLog, err := Open(directory)
		if err != nil {
			panic(err)
		}
		if os.Getenv("OPENWEIR_CRASH_MODE") == "panic" {
			panic("isolated crash probe")
		}
		closeLog()
		return
	}
	for _, mode := range []string{"normal", "panic"} {
		t.Run(mode, func(t *testing.T) {
			directory := t.TempDir()
			command := exec.Command(os.Args[0], "-test.run=^TestCaptureInChild$")
			command.Env = append(os.Environ(), "OPENWEIR_CRASH_PROBE="+directory, "OPENWEIR_CRASH_MODE="+mode)
			output, err := command.CombinedOutput()
			files, _ := filepath.Glob(filepath.Join(directory, "go-*.log"))
			if mode == "normal" {
				if err != nil || len(files) != 0 {
					t.Fatalf("normal exit: %v %v %s", err, files, output)
				}
			} else {
				if err == nil || len(files) != 1 {
					t.Fatalf("panic: %v %v %s", err, files, output)
				}
				data, _ := os.ReadFile(files[0])
				if !strings.Contains(string(data), "isolated crash probe") {
					t.Fatalf("missing panic: %s", data)
				}
			}
		})
	}
}

func TestRetention(t *testing.T) {
	directory := t.TempDir()
	now := time.Now()
	for i := 0; i < MaxFiles+3; i++ {
		path := filepath.Join(directory, fmt.Sprintf("go-%d-1.log", i))
		if err := os.WriteFile(path, []byte("report"), 0600); err != nil {
			t.Fatal(err)
		}
		stamp := now.Add(-time.Duration(i) * time.Second)
		_ = os.Chtimes(path, stamp, stamp)
	}
	keep := filepath.Join(directory, "unrelated.txt")
	_ = os.WriteFile(keep, []byte("keep"), 0600)
	if err := Prune(directory, now); err != nil {
		t.Fatal(err)
	}
	files, _ := filepath.Glob(filepath.Join(directory, "go-*.log"))
	if len(files) != MaxFiles {
		t.Fatalf("kept %d files", len(files))
	}
	if err := Prune(directory, now.Add(MaxAge+time.Second)); err != nil {
		t.Fatal(err)
	}
	files, _ = filepath.Glob(filepath.Join(directory, "go-*.log"))
	if len(files) != 0 {
		t.Fatal(files)
	}
	if _, err := os.Stat(keep); err != nil {
		t.Fatal(err)
	}
}

func TestListAndClear(t *testing.T) {
	directory := t.TempDir()
	if reports, err := List(filepath.Join(directory, "missing")); err != nil || len(reports) != 0 {
		t.Fatalf("a missing directory: %v %v", reports, err)
	}
	if err := Clear(filepath.Join(directory, "missing")); err != nil {
		t.Fatal(err)
	}
	closeLog, err := Open(directory)
	if err != nil {
		t.Fatal(err)
	}
	defer closeLog()
	current := filepath.Join(directory, *own.Load())
	stamp := time.UnixMilli(1_700_000_000_000)
	write := func(name, text string, age time.Duration) string {
		path := filepath.Join(directory, name)
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(path, stamp, stamp.Add(-age)); err != nil {
			t.Fatal(err)
		}
		return path
	}
	write("go-1-2.log", "older", time.Hour)
	write("go-3-4.log", "newer", 0)
	kept := []string{
		current, write("go-5-6.log", "", 0), write("other.log", "unrelated", 0), write("go-7-0.log", "no pid", 0),
	}
	if err := os.WriteFile(current, []byte("of this process"), 0o600); err != nil {
		t.Fatal(err)
	}
	folder := filepath.Join(directory, "go-8-9.log")
	if err := os.Mkdir(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	kept = append(kept, folder)
	link := filepath.Join(directory, "go-10-11.log")
	if err := os.Symlink(kept[2], link); err == nil {
		kept = append(kept, link)
	}
	reports, err := List(directory)
	if err != nil {
		t.Fatal(err)
	}
	want := []Report{
		{Name: "go-3-4.log", Modified: stamp, Size: 5, Text: "newer"},
		{Name: "go-1-2.log", Modified: stamp.Add(-time.Hour), Size: 5, Text: "older"},
	}
	if len(reports) != len(want) {
		t.Fatalf("reports = %v", reports)
	}
	for i, report := range reports {
		if !report.Modified.Equal(want[i].Modified) {
			t.Errorf("%s was modified %v, want %v", report.Name, report.Modified, want[i].Modified)
		}
		report.Modified = want[i].Modified
		if report != want[i] {
			t.Errorf("report %d = %+v, want %+v", i, report, want[i])
		}
	}
	if err := Clear(directory); err != nil {
		t.Fatal(err)
	}
	if reports, err := List(directory); err != nil || len(reports) != 0 {
		t.Fatalf("after clearing: %v %v", reports, err)
	}
	for _, path := range kept {
		if _, err := os.Lstat(path); err != nil {
			t.Error(err)
		}
	}
}

func TestListIsBounded(t *testing.T) {
	directory := t.TempDir()
	now := time.Now()
	for i := range MaxFiles + 2 {
		path := filepath.Join(directory, fmt.Sprintf("go-%d-1.log", i+1))
		if err := os.WriteFile(path, []byte("report"), 0o600); err != nil {
			t.Fatal(err)
		}
		if i == 0 {
			text := strings.Repeat("\xff界", MaxText/4)
			if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		stamp := now.Add(-time.Duration(i) * time.Second)
		if err := os.Chtimes(path, stamp, stamp); err != nil {
			t.Fatal(err)
		}
	}
	reports, err := List(directory)
	if err != nil {
		t.Fatal(err)
	}
	if len(reports) != MaxFiles {
		t.Fatalf("listed %d reports", len(reports))
	}
	first := reports[0]
	if first.Name != "go-1-1.log" || first.Size != MaxText || !utf8.ValidString(first.Text) ||
		len(first.Text) > MaxText || len(first.Text) < MaxText-utf8.UTFMax {
		t.Fatalf("%s: %d bytes of text for %d", first.Name, len(first.Text), first.Size)
	}
	if err := Clear(directory); err != nil {
		t.Fatal(err)
	}
	if files, _ := filepath.Glob(filepath.Join(directory, "go-*.log")); len(files) != 0 {
		t.Fatalf("left %v", files)
	}
}
