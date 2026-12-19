package qualify

import (
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
)

type sample struct{ rss, threads, cpu float64 }

func output(name string, args ...string) string {
	data, _ := exec.Command(name, args...).Output()
	return strings.TrimSpace(string(data))
}

func machine() string {
	cpu, osVersion := runtime.GOARCH, output("uname", "-sr")
	switch runtime.GOOS {
	case "darwin":
		cpu = output("sysctl", "-n", "machdep.cpu.brand_string")
		osVersion = "macOS " + output("sw_vers", "-productVersion")
	case "linux":
		data, _ := os.ReadFile("/proc/cpuinfo")
		for line := range strings.SplitSeq(string(data), "\n") {
			k, v, _ := strings.Cut(line, ":")
			if strings.TrimSpace(k) == "model name" {
				cpu = strings.TrimSpace(v)
				break
			}
		}
	}
	return cpu + ", " + osVersion
}

func process(pid int) (sample, error) {
	id := strconv.Itoa(pid)
	switch runtime.GOOS {
	case "darwin":
		// RSS misses compressed pages and keeps freed reusable ones; the footprint is what macOS and iOS charge.
		_, bytes, _ := strings.Cut(output("footprint", "-p", id, "-f", "bytes"), "phys_footprint: ")
		bytes, _, _ = strings.Cut(bytes, " B")
		footprint, err := strconv.ParseFloat(bytes, 64)
		time := output("ps", "-o", "time=", "-p", id)
		lines := output("ps", "-M", "-p", id)
		if err != nil || time == "" || !strings.Contains(lines, "\n") {
			return sample{}, fmt.Errorf("cannot sample pid %d", pid)
		}
		cpu := 0.0
		for part := range strings.SplitSeq(time, ":") {
			n, err := strconv.ParseFloat(part, 64)
			if err != nil {
				return sample{}, err
			}
			cpu = 60*cpu + n
		}
		return sample{footprint / 1024, float64(strings.Count(lines, "\n")), cpu}, nil
	case "linux":
		root := "/proc/" + id + "/"
		stat, err := os.ReadFile(root + "stat")
		if err != nil {
			return sample{}, err
		}
		status, err := os.ReadFile(root + "status")
		if err != nil {
			return sample{}, err
		}
		return linuxSample(string(stat), string(status))
	default:
		return sample{}, fmt.Errorf("process sampling unavailable on %s", runtime.GOOS)
	}
}

func linuxSample(stat, status string) (sample, error) {
	var s sample
	fields := strings.Fields(stat[strings.LastIndex(stat, ")")+1:])
	if len(fields) < 13 {
		return s, fmt.Errorf("invalid process stat")
	}
	for _, field := range fields[11:13] {
		ticks, err := strconv.ParseFloat(field, 64)
		if err != nil {
			return s, err
		}
		s.cpu += ticks / 100 // Linux procfs USER_HZ
	}
	for line := range strings.SplitSeq(status, "\n") {
		switch {
		case strings.HasPrefix(line, "VmRSS:"):
			fmt.Sscanf(line, "VmRSS: %f", &s.rss)
		case strings.HasPrefix(line, "Threads:"):
			fmt.Sscanf(line, "Threads: %f", &s.threads)
		}
	}
	if s.rss == 0 || s.threads == 0 {
		return s, fmt.Errorf("incomplete process status")
	}
	return s, nil
}
