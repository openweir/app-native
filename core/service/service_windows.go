package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"

	"github.com/Microsoft/go-winio"
	"github.com/openweir/subconv/rules"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"

	"github.com/openweir/app-native/core/internal/admission"
	"github.com/openweir/app-native/core/internal/control"
	"github.com/openweir/app-native/core/internal/crashlog"
	"github.com/openweir/app-native/core/internal/engine"
	"github.com/openweir/app-native/core/internal/logfile"
	"github.com/openweir/app-native/core/internal/operation"
	"github.com/openweir/app-native/core/internal/owner"
	"github.com/openweir/app-native/core/internal/peer"
	"github.com/openweir/app-native/core/internal/power"
	"github.com/openweir/app-native/core/internal/product"
	"github.com/openweir/app-native/core/internal/server"
)

const (
	pipeBufferSize = 64 << 10
	logFile        = "service.log"
	logLimit       = 1 << 20
	restartDelay   = 200 * time.Millisecond
	stopWait       = time.Minute
	controlWait    = 45 * time.Second
	dialWait       = 10 * time.Second
)

func run() error {
	console := flag.Bool("console", false, "run in the foreground from an administrator terminal")
	restart := flag.Bool("restart", false, "start the service again once it has stopped; the service runs this for a new owner")
	control := flag.String("control", "", "enable, disable, restart or uninstall the service; the UI runs this elevated")
	takeOver := flag.Bool("take-over", false, "stop another user's tunnel and make the user running this the owner; the UI runs this elevated")
	flag.Parse()
	if *control != "" {
		return controlService(*control)
	}
	if *restart {
		return restartService()
	}
	if *takeOver {
		return takeOverTunnel()
	}
	isService, err := svc.IsWindowsService()
	if err != nil {
		return err
	}
	if isService {
		return svc.Run(product.ServiceName, service{})
	}
	if !*console {
		return errors.New("not started by the Service Control Manager; pass -console to run in the foreground")
	}
	attachParentConsole()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	return serve(ctx, nil, power.NewQueue(), func() {
		slog.Warn("the service has a new owner; start it again to serve them")
		time.AfterFunc(restartDelay, stop)
	})
}

func attachParentConsole() {
	const attachParentProcess = 0xFFFFFFFF
	attach := windows.NewLazySystemDLL("kernel32.dll").NewProc("AttachConsole")
	if ok, _, _ := attach.Call(attachParentProcess); ok == 0 {
		return
	}
	output, err := os.OpenFile("CONOUT$", os.O_WRONLY, 0)
	if err != nil {
		return
	}
	os.Stdout, os.Stderr = output, output
	handle := windows.Handle(output.Fd())
	_ = windows.SetStdHandle(windows.STD_OUTPUT_HANDLE, handle)
	_ = windows.SetStdHandle(windows.STD_ERROR_HANDLE, handle)
}

func serviceRoot() (string, error) {
	programData, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, 0)
	if err != nil {
		return "", err
	}
	return filepath.Join(programData, product.DisplayName), nil
}

type sessionEvent struct {
	session uint32
	signIn  bool
}

func serve(ctx context.Context, sessions <-chan sessionEvent, powerEvents *power.Queue, restart func()) error {
	silenceMihomo()
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	root, err := serviceRoot()
	if err != nil {
		return err
	}
	platform := owner.Windows(restart)
	if err := platform.SecureDir(root, ""); err != nil {
		return err
	}
	logger, closeLog, err := openLog(filepath.Join(root, logFile))
	if err != nil {
		return err
	}
	defer closeLog()
	slog.SetDefault(logger)
	nativeCrashes := filepath.Join(root, "crashes", "native")
	if err := platform.SecureDir(filepath.Dir(nativeCrashes), ""); err != nil {
		logger.Warn("native crash directory unavailable", "error", err)
	} else if err := platform.SecureDir(nativeCrashes, ""); err != nil {
		logger.Warn("native crash directory unavailable", "error", err)
	} else if err := crashlog.PruneNative(nativeCrashes, time.Now()); err != nil {
		logger.Warn("prune native crash reports", "error", err)
	}
	host, home, err := owner.Open(ctx, root, platform, logger)
	if err != nil {
		logger.Error("open the owner's home", "error", err)
		return err
	}
	crashHome := home
	if crashHome == "" {
		crashHome = root
	}
	crashes := filepath.Join(crashHome, "crashes")
	if closeCrashes, err := crashlog.Open(crashes); err != nil {
		logger.Warn("crash capture unavailable", "error", err)
	} else {
		defer closeCrashes()
	}
	if err := loadNativeRuntime(filepath.Dir(executable)); err != nil {
		logger.Warn("Naive native runtime unavailable", "error", err)
	}
	var core control.Engine
	if home != "" {
		opened, err := engine.New(engine.Options{HomeDir: home, Tun: admission.TunOwned, TemplateHosts: rules.DefaultHosts()})
		if err != nil {
			logger.Error("open the engine", "home", home, "error", err)
			return err
		}
		defer opened.Close()
		core = opened
	}
	var signer peer.Signer
	if product.SignedRelease == "true" {
		if product.WindowsSigner == "" || product.WindowsSignerEKU == "" {
			return errors.New("a signed release needs WindowsSigner and WindowsSignerEKU")
		}
		signer = peer.Signer{Name: product.WindowsSigner, EKU: product.WindowsSignerEKU}
	}
	verify := peer.PipeClientVerifier(filepath.Join(filepath.Dir(executable), product.UIExecutable), executable, signer)
	dispatcher := control.New(control.Options{
		Engine: core, HostMethods: true, Host: host, CrashDir: crashes, OnUnresponsive: operation.Terminate,
	})
	defer dispatcher.Close()
	defer host.Close()
	listener, err := winio.ListenPipe(product.PipeName, &winio.PipeConfig{
		SecurityDescriptor: product.PipeSDDL,
		InputBufferSize:    pipeBufferSize,
		OutputBufferSize:   pipeBufferSize,
	})
	if err != nil {
		return fmt.Errorf("listen on %s: %w", product.PipeName, err)
	}
	host.Attach(dispatcher)
	watcher, err := watchPower(powerEvents)
	if err != nil {
		logger.Warn("native sleep/wake notifications unavailable; SCM events remain enabled", "error", err)
	} else {
		defer watcher.Close()
	}
	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			case event := <-sessions:
				host.SessionChanged(event.session, event.signIn)
			}
		}
	}()
	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			case <-powerEvents.Changed():
				host.PowerChanged(powerEvents.Latest())
			}
		}
	}()

	logger.Info("service started", "version", product.Version, "core", engine.Version(), "owned", home != "",
		"signed", product.SignedRelease == "true")
	return ending(ctx, server.Serve(ctx, listener, verify, dispatcher, logger))
}

func ending(ctx context.Context, err error) error {
	if cause := context.Cause(ctx); err == nil && errors.Is(cause, errRestartHelper) {
		return cause
	}
	return err
}

func openLog(path string) (*slog.Logger, func(), error) {
	file, err := logfile.Open(path, logLimit)
	if err != nil {
		return nil, nil, err
	}
	logger := slog.New(slog.NewTextHandler(io.MultiWriter(file, os.Stderr), nil))
	return logger, func() { file.Close() }, nil
}

var errRestartHelper = errors.New("the restart helper did not start")

func restartLater(stop context.CancelCauseFunc, startHelper func() error) {
	err := startHelper()
	if err != nil {
		err = fmt.Errorf("%w: %w", errRestartHelper, err)
		slog.Error("start the restart helper; the service stops with an error for the SCM's recovery to start it again", "error", err)
	}
	time.AfterFunc(restartDelay, func() { stop(err) })
}

func startRestartHelper() error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	helper := exec.Command(executable, "-restart")
	helper.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: windows.CREATE_NEW_PROCESS_GROUP | windows.DETACHED_PROCESS,
	}
	return helper.Start()
}

func exitCode(err error) uint32 {
	if err != nil {
		slog.Error("the service stopped with an error", "error", err)
		return 1
	}
	return 0
}

func withService(run func(*mgr.Service) error) error {
	manager, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer manager.Disconnect()
	service, err := manager.OpenService(product.ServiceName)
	if err != nil {
		return err
	}
	defer service.Close()
	return run(service)
}

func waitFor(ctx context.Context, service *mgr.Service, state svc.State) error {
	for {
		status, err := service.Query()
		if err != nil {
			return err
		}
		if status.State == state {
			return nil
		}
		select {
		case <-ctx.Done():
			return fmt.Errorf("the service did not reach state %d: %w", state, ctx.Err())
		case <-time.After(100 * time.Millisecond):
		}
	}
}

func restartService() error {
	ctx, cancel := context.WithTimeout(context.Background(), stopWait)
	defer cancel()
	return withService(func(service *mgr.Service) error {
		if err := waitFor(ctx, service, svc.Stopped); err != nil {
			return err
		}
		return service.Start()
	})
}

func stopAndWait(ctx context.Context, service *mgr.Service) error {
	if _, err := service.Control(svc.Stop); err != nil && !errors.Is(err, windows.ERROR_SERVICE_NOT_ACTIVE) {
		return err
	}
	return waitFor(ctx, service, svc.Stopped)
}

func startAndWait(ctx context.Context, service *mgr.Service) error {
	if err := service.Start(); err != nil && !errors.Is(err, windows.ERROR_SERVICE_ALREADY_RUNNING) {
		return err
	}
	return waitFor(ctx, service, svc.Running)
}

func controlService(action string) error {
	ctx, cancel := context.WithTimeout(context.Background(), controlWait)
	defer cancel()
	return withService(func(service *mgr.Service) error {
		switch action {
		case "enable":
			return startAndWait(ctx, service)
		case "disable":
			return stopAndWait(ctx, service)
		case "restart":
			if err := stopAndWait(ctx, service); err != nil {
				return err
			}
			return startAndWait(ctx, service)
		case "uninstall":
			if err := stopAndWait(ctx, service); err != nil {
				return err
			}
			return service.Delete()
		}
		return fmt.Errorf("unknown service action %q", action)
	})
}

func takeOverTunnel() error {
	ctx, cancel := context.WithTimeout(context.Background(), dialWait)
	defer cancel()
	conn, err := winio.DialPipeContext(ctx, product.PipeName)
	if err != nil {
		return err
	}
	defer conn.Close()
	return requestTakeOver(conn)
}

type service struct{}

func (service) Execute(_ []string, requests <-chan svc.ChangeRequest, status chan<- svc.Status) (bool, uint32) {
	status <- svc.Status{State: svc.StartPending}
	ctx, cancel := context.WithCancelCause(context.Background())
	defer cancel(nil)
	sessions := make(chan sessionEvent, 64)
	powerEvents := power.NewQueue()
	done := make(chan error, 1)
	go func() {
		done <- serve(ctx, sessions, powerEvents, func() { restartLater(cancel, startRestartHelper) })
	}()
	status <- svc.Status{
		State:   svc.Running,
		Accepts: svc.AcceptStop | svc.AcceptShutdown | svc.AcceptSessionChange | svc.AcceptPowerEvent,
	}
	for {
		select {
		case err := <-done:
			status <- svc.Status{State: svc.StopPending}
			return false, exitCode(err)
		case request := <-requests:
			switch request.Cmd {
			case svc.Interrogate:
				status <- request.CurrentStatus
			case svc.PowerEvent:
				powerEvents.Publish(request.EventType)
			case svc.Stop, svc.Shutdown:
				status <- svc.Status{State: svc.StopPending}
				cancel(nil)
				select {
				case err := <-done:
					return false, exitCode(err)
				case <-time.After(20 * time.Second):
					slog.Error("service cleanup exceeded the shutdown deadline")
					return false, 0
				}
			case svc.SessionChange:
				notification := *(**windows.WTSSESSION_NOTIFICATION)(unsafe.Pointer(&request.EventData))
				var event sessionEvent
				switch request.EventType {
				case windows.WTS_SESSION_LOGON:
					event = sessionEvent{session: notification.SessionID, signIn: true}
				case windows.WTS_SESSION_LOGOFF:
					event = sessionEvent{session: notification.SessionID}
				default:
					continue
				}
				select {
				case sessions <- event:
				default:
					slog.Warn("dropped a session change", "session", event.session)
				}
			}
		}
	}
}
