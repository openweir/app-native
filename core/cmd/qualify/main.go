package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"
	"syscall"

	"github.com/openweir/app-native/core/internal/qualify"
)

func main() {
	failed, err := run(os.Args[1:])
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	if failed {
		os.Exit(1)
	}
}

func run(args []string) (bool, error) {
	usage := errors.New("usage: qualify peer|measure|load|check [flags]")
	if len(args) == 0 {
		return false, usage
	}
	flags := flag.NewFlagSet(args[0], flag.ExitOnError)
	switch args[0] {
	case "peer":
		dir := flags.String("dir", "", "output directory")
		names := flags.String("protocols", "", "comma-separated protocol names")
		flags.Parse(args[1:])
		if *dir == "" || flags.NArg() != 0 {
			return false, errors.New("usage: qualify peer -dir DIR [-protocols a,b,c]")
		}
		ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		defer cancel()
		go func() { io.Copy(io.Discard, os.Stdin); cancel() }()
		return false, qualify.Peer(ctx, *dir, *names)
	case "load":
		return false, qualify.Load(flags, args[1:])
	case "measure":
		var o qualify.Options
		o.Flags(flags)
		flags.StringVar(&o.Conditions, "conditions", qualify.DefaultConditions, "comma-separated conditions")
		flags.BoolVar(&o.Quick, "quick", false, "short rtt0 run")
		flags.Parse(args[1:])
		if flags.NArg() != 0 || !o.Valid() {
			return false, errors.New("usage: qualify measure -peer DIR -proxy HOST:PORT -pid PID -kernel NAME -protocol NAME -out FILE [-conditions LIST] [-quick]")
		}
		return false, qualify.Measure(o)
	case "check":
		budgets := flags.String("budgets", "", "metric budgets")
		baseline := flags.String("baseline", "", "kernel baseline")
		update := flags.Bool("update-baseline", false, "replace baseline with results")
		version := flags.String("version", "", "baseline version")
		flags.Parse(args[1:])
		if *budgets == "" || *baseline == "" || flags.NArg() == 0 {
			return false, errors.New("usage: qualify check -budgets FILE -baseline FILE [-update-baseline -version V] RESULTS.jsonl...")
		}
		return qualify.Check(os.Stdout, *budgets, *baseline, flags.Args(), *update, *version)
	default:
		return false, usage
	}
}
