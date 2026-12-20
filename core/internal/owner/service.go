package owner

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"google.golang.org/protobuf/proto"

	"github.com/openweir/app-native/core/internal/control"
	"github.com/openweir/app-native/core/internal/controlpb"
	"github.com/openweir/app-native/core/internal/engine"
	"github.com/openweir/app-native/core/internal/peer"
	"github.com/openweir/app-native/core/internal/power"
	"github.com/openweir/app-native/core/internal/sysproxy"
)

type Platform interface {
	SecureDir(dir, reader string) error
	SessionUser(session uint32) (string, error)
	SessionLogonTime(session uint32) (int64, error)
	SignedIn(sid string) []uint32
	ReadProxy(session uint32) (sysproxy.Settings, error)
	WriteProxy(session uint32, settings sysproxy.Settings) error
	Restart()
	NetworkReady() bool
	MayClaim(ctx context.Context, caller peer.Identity) error
}

type Core interface {
	Running() bool
	ResumeContext(context.Context) error
	SuspendContext(context.Context) error
}

type Service struct {
	root     string
	platform Platform
	log      *slog.Logger
	core     Core
	ctx      context.Context
	cancel   context.CancelFunc

	proxyMu      sync.Mutex
	proxyClaimed bool
	keepMu       sync.Mutex

	mu                   sync.Mutex
	closed               bool
	signedOut            bool
	loginVerified        bool
	resumeBlocked        bool
	resumeToken          uint64
	power                powerState
	powerDelays          []time.Duration
	sessionJobs          map[uint32]sessionJob
	sessionSequence      uint64
	ownerSessionSequence uint64
	owner                *Record
	bound                bool
	home                 kept
	homeSID              string
	restarting           bool
	profile              *controlpb.StartRequest
	wantRunning          bool
	proxyPort            uint16

	sleeps    *power.Queue
	sleepWait time.Duration
}

var _ control.Host = (*Service)(nil)

func Open(ctx context.Context, root string, platform Platform, log *slog.Logger) (*Service, string, error) {
	for _, dir := range []string{root, filepath.Join(root, usersDir)} {
		if err := platform.SecureDir(dir, ""); err != nil {
			return nil, "", err
		}
	}
	ctx, cancel := context.WithCancel(ctx)
	opened := false
	defer func() {
		if !opened {
			cancel()
		}
	}()
	s := &Service{root: root, platform: platform, log: log, ctx: ctx, cancel: cancel,
		powerDelays: []time.Duration{0, time.Second, 2 * time.Second, 5 * time.Second, 10 * time.Second},
		sleeps:      power.NewQueue(), sleepWait: 4 * time.Second,
		sessionJobs: make(map[uint32]sessionJob)}
	record, ok, err := LoadRecord(root)
	if err != nil {
		log.Warn("ignored the owner record", "error", err)
	}
	if !ok {
		opened = true
		return s, "", nil
	}
	home := Home(root, record.SID)
	if err := platform.SecureDir(home, record.SID); err != nil {
		return nil, "", err
	}
	s.owner, s.bound, s.home, s.homeSID = &record, true, kept{home}, record.SID
	s.wantRunning = s.home.wasRunning()
	s.resumeBlocked = s.home.resumeInterrupted()
	if s.resumeBlocked && s.wantRunning {
		s.power.status, s.power.errorCode = controlpb.RecoveryState_RECOVERY_STATE_FAILED, "core_unresponsive"
	}
	if s.profile, err = s.home.profile(); err != nil {
		log.Warn("ignored the kept profile", "error", err)
	}
	if s.wantRunning && s.profile != nil && !s.resumeBlocked {
		s.power.status = controlpb.RecoveryState_RECOVERY_STATE_CONNECTING
	}
	opened = true
	return s, home, nil
}

func (s *Service) Attach(core Core) {
	s.core = core
	s.mu.Lock()
	owner := s.owner
	s.mu.Unlock()
	if owner == nil {
		return
	}
	sessions := s.platform.SignedIn(owner.SID)
	if len(sessions) == 0 {
		return
	}
	session := sessions[0]
	if slices.Contains(sessions, owner.Session) {
		session = owner.Session
	}
	s.SessionChanged(session, true)
}

func (s *Service) running() bool { return s.core != nil && s.core.Running() }

func (s *Service) Ownership(caller peer.Identity) controlpb.Ownership {
	s.mu.Lock()
	defer s.mu.Unlock()
	switch {
	case s.owner != nil && s.owner.SID == caller.UserID:
		return controlpb.Ownership_OWNERSHIP_CALLER
	case s.owner != nil && s.running():
		return controlpb.Ownership_OWNERSHIP_OTHER
	}
	return controlpb.Ownership_OWNERSHIP_AVAILABLE
}

func (s *Service) Admit(caller peer.Identity) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.admitLocked(caller)
}

func (s *Service) admitLocked(caller peer.Identity) error {
	switch {
	case s.closed:
		return control.ErrRestarting
	case s.restarting:
		return control.ErrRestarting
	case s.owner == nil:
		return control.ErrNotClaimed
	case s.owner.SID != caller.UserID && s.running():
		return control.ErrOwnedByOtherUser
	case s.owner.SID != caller.UserID:
		return control.ErrNotClaimed
	case !s.bound:
		return control.ErrRestarting
	}
	return nil
}

func (s *Service) StopRequested(caller peer.Identity, supersede func()) error {
	s.mu.Lock()
	if err := s.admitLocked(caller); err != nil {
		s.mu.Unlock()
		return err
	}
	supersede()
	s.wantRunning = false
	s.cancelPowerLocked()
	s.mu.Unlock()
	return s.keepRunning()
}

func (s *Service) ResumeAllowed() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.resumeAllowedLocked()
}

func (s *Service) Claim(ctx context.Context, caller peer.Identity) error {
	if !validUserID(caller.UserID) {
		return fmt.Errorf("caller %q has no user ID", caller.UserID)
	}
	if evicts(caller) {
		return errors.New("root takes the tunnel over for another user and never owns it")
	}
	if err := s.mayClaim(ctx, caller); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return err
	}
	return s.claimLocked(caller)
}

func (s *Service) TakeOver(ctx context.Context, caller peer.Identity, stop func() error) error {
	if !validUserID(caller.UserID) {
		return fmt.Errorf("caller %q has no user ID", caller.UserID)
	}
	if evicts(caller) {
		return s.evict(caller, stop)
	}
	if err := s.mayClaim(ctx, caller); err != nil {
		return err
	}
	s.mu.Lock()
	err := s.claimLocked(caller)
	former := ""
	if s.owner != nil {
		former = s.owner.SID
	}
	s.mu.Unlock()
	if !errors.Is(err, control.ErrOwnedByOtherUser) {
		return err
	}
	if !caller.Administrator {
		return fmt.Errorf("taking over needs an administrator's rights: %w", err)
	}
	if err := stop(); err != nil {
		return fmt.Errorf("stop the other user's tunnel: %w", err)
	}
	if err := s.Stopped(); err != nil {
		s.log.Warn("restore the former owner's proxy settings", "error", err)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.log.Info("an administrator took over the tunnel", "from", former, "sid", caller.UserID)
	return s.claimLocked(caller)
}

func (s *Service) mayClaim(ctx context.Context, caller peer.Identity) error {
	s.mu.Lock()
	owns := s.owner != nil && s.owner.SID == caller.UserID
	s.mu.Unlock()
	if !owns {
		if err := s.platform.MayClaim(ctx, caller); err != nil {
			return err
		}
	}
	return ctx.Err()
}

func (s *Service) claimLocked(caller peer.Identity) error {
	switch {
	case s.restarting:
		return control.ErrRestarting
	case s.owner != nil && s.owner.SID == caller.UserID:
		s.signedOut = false
		if s.owner.Session != caller.SessionID {
			s.owner.Session = caller.SessionID
			s.saveRecordLocked()
		}
		return nil
	case s.owner != nil && s.running():
		return control.ErrOwnedByOtherUser
	}
	record := Record{SID: caller.UserID, Session: caller.SessionID}
	if err := SaveRecord(s.root, record); err != nil {
		return fmt.Errorf("record the owner: %w", err)
	}
	s.log.Info("new owner; restarting to open their home", "sid", record.SID)
	s.cancelPowerLocked()
	s.owner, s.restarting = &record, true
	s.platform.Restart()
	return control.ErrRestarting
}

func (s *Service) Applied(start *controlpb.StartRequest, current func() bool) error {
	s.mu.Lock()
	if s.owner == nil {
		s.mu.Unlock()
		return context.Canceled
	}
	session := s.owner.Session
	s.mu.Unlock()
	logon, err := s.platform.SessionLogonTime(session)
	if err != nil {
		s.log.Warn("read the connecting session's logon time", "error", err)
		logon = 0
	}
	s.mu.Lock()
	if s.closed || s.ctx.Err() != nil || s.owner == nil || !current() {
		s.mu.Unlock()
		return context.Canceled
	}
	previous := s.profile.GetOptions()
	connecting := !s.wantRunning || s.resumeBlocked || s.power.status == controlpb.RecoveryState_RECOVERY_STATE_CONNECTING
	s.profile = start
	s.wantRunning = true
	s.loginVerified = true
	if s.owner.Session == session {
		s.owner.LogonTime = logon
	} else {
		s.owner.LogonTime = 0
	}
	s.saveRecordLocked()
	s.mu.Unlock()
	s.keep()
	// Profile refreshes must not take the proxy back from a newer app.
	options := start.GetOptions()
	var applied error
	switch {
	case options.GetSystemProxyEnabled():
		if connecting || !s.SystemProxyEnabled() || previous.GetMixedPort() != options.GetMixedPort() {
			applied = s.proxyOn(uint16(options.GetMixedPort()))
		}
	case options.GetTunEnabled():
		if connecting || !previous.GetTunEnabled() || previous.GetSystemProxyEnabled() {
			applied = s.claimProxy(0)
		}
	default:
		applied = s.proxyOff()
	}
	if applied != nil {
		return applied
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.resumeBlocked = false
	s.resumeToken++
	if err := s.home.clearResumeAttempt(); err != nil {
		s.log.Warn("clear automatic resume guard", "error", err)
	}
	if !s.power.event.Sleeping {
		s.cancelPowerLocked()
	}
	return nil
}

func (s *Service) Stopped() error {
	s.mu.Lock()
	s.wantRunning = false
	s.cancelPowerLocked()
	s.mu.Unlock()
	if err := s.keepRunning(); err != nil {
		s.log.Error("keep was_running", "error", err)
	}
	return s.proxyOff()
}

func (s *Service) Suspended() error {
	return s.proxyOff()
}

func (s *Service) RecoveryProfile() *controlpb.StartRequest {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || !s.wantRunning {
		return nil
	}
	return s.profile
}

func (s *Service) KeepReload(start *controlpb.StartRequest) error {
	s.mu.Lock()
	if s.closed || !s.wantRunning {
		s.mu.Unlock()
		return engine.ErrNotRunning
	}
	s.profile = start
	s.mu.Unlock()
	return s.keepProfile()
}

func (s *Service) ModeChanged(mode controlpb.Mode) {
	s.changeOptions(func(options *controlpb.RunOptions) { options.Mode = mode })
}

func (s *Service) SelectionChanged(group, member string) {
	s.changeOptions(func(options *controlpb.RunOptions) {
		if options.Selections == nil {
			options.Selections = make(map[string]string)
		}
		options.Selections[group] = member
	})
}

func (s *Service) changeOptions(change func(*controlpb.RunOptions)) {
	s.mu.Lock()
	if s.closed || !s.wantRunning || s.profile == nil {
		s.mu.Unlock()
		return
	}
	profile := proto.CloneOf(s.profile)
	if profile.Options == nil {
		profile.Options = &controlpb.RunOptions{}
	}
	change(profile.Options)
	s.profile = profile
	s.mu.Unlock()
	if err := s.keepProfile(); err != nil {
		s.log.Warn("keep options for automatic recovery", "error", err)
	}
}

func (s *Service) SetSystemProxy(enabled bool) error {
	profile := s.RecoveryProfile()
	if s.running() && enabled {
		if profile == nil {
			return engine.ErrNotRunning
		}
		if err := s.proxyOn(uint16(profile.GetOptions().GetMixedPort())); err != nil {
			return err
		}
	} else if !enabled {
		if err := s.proxyOff(); err != nil {
			return err
		}
	} else if profile == nil {
		return engine.ErrNotRunning
	}
	if profile.GetOptions().GetSystemProxyEnabled() != enabled {
		s.changeOptions(func(options *controlpb.RunOptions) { options.SystemProxyEnabled = enabled })
	}
	return nil
}

func (s *Service) SystemProxyEnabled() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.proxyPort != 0
}

func (s *Service) Close() {
	s.cancel()
	s.mu.Lock()
	s.closed = true
	s.cancelPowerLocked()
	bound := s.bound
	s.mu.Unlock()
	if !bound {
		return
	}
	if err := s.proxyOff(); err != nil {
		s.log.Warn("restore the owner's proxy settings", "error", err)
	}
}

func (s *Service) signedIn(ctx context.Context, session uint32, sequence uint64) {
	if ctx.Err() != nil {
		return
	}
	sid, err := s.platform.SessionUser(session)
	if err != nil {
		s.log.Warn("read the user of a new session", "session", session, "error", err)
		return
	}
	logon, logonErr := s.platform.SessionLogonTime(session)
	s.mu.Lock()
	if ctx.Err() != nil || s.closed || (s.owner != nil && s.owner.SID == sid && sequence < s.ownerSessionSequence) {
		s.mu.Unlock()
		return
	}
	if s.owner == nil || s.owner.SID != sid || !s.bound || s.restarting {
		s.mu.Unlock()
		s.restoreStrayProxy(sid, session)
		return
	}
	sameLogin := logonErr == nil && logon > 0 && s.owner.Session == session && s.owner.LogonTime == logon
	s.loginVerified = sameLogin
	if !sameLogin {
		s.wantRunning = false
		s.cancelPowerLocked()
	}
	if s.owner.Session != session {
		s.owner.Session = session
		s.owner.LogonTime = 0
		s.saveRecordLocked()
	}
	s.ownerSessionSequence = sequence
	s.signedOut = false
	resume := s.resumeAllowedLocked() && !s.running()
	if resume {
		s.power.status = controlpb.RecoveryState_RECOVERY_STATE_CONNECTING
	}
	s.mu.Unlock()
	if !sameLogin {
		if err := s.keepRunning(); err != nil {
			s.log.Warn("clear the previous login's connection intent", "error", err)
		}
	}
	if resume {
		if err := s.resume(ctx); err != nil {
			s.mu.Lock()
			if s.power.status == controlpb.RecoveryState_RECOVERY_STATE_CONNECTING && s.wantRunning {
				s.power.status, s.power.errorCode = controlpb.RecoveryState_RECOVERY_STATE_FAILED, "resume_failed"
			}
			s.mu.Unlock()
			s.log.Error("bring the owner's tunnel back", "error", err)
		} else if s.running() {
			s.log.Info("brought the owner's tunnel back", "session", session)
			return
		}
	}
	if err := s.restoreLeftProxy(); err != nil {
		s.log.Warn("restore the owner's proxy settings", "error", err)
	}
}

func (s *Service) signedOutOf(ctx context.Context, session uint32, ours bool) {
	if !ours {
		return
	}
	if err := s.keepRunning(); err != nil {
		s.log.Warn("clear connection intent at sign-out", "error", err)
	}
	if err := s.core.SuspendContext(ctx); err != nil {
		s.log.Error("stop the tunnel at the owner's sign-out", "error", err)
		return
	}
	s.log.Info("stopped the tunnel at the owner's sign-out", "session", session)
}

func (s *Service) keep() {
	if err := s.keepProfile(); err != nil {
		s.log.Error("keep the profile", "error", err)
	}
	if err := s.keepRunning(); err != nil {
		s.log.Error("keep was_running", "error", err)
	}
}

func (s *Service) keepProfile() error {
	s.keepMu.Lock()
	defer s.keepMu.Unlock()
	s.mu.Lock()
	profile := s.profile
	s.mu.Unlock()
	if profile == nil {
		return nil
	}
	return s.home.saveProfile(profile)
}

func (s *Service) keepRunning() error {
	s.keepMu.Lock()
	defer s.keepMu.Unlock()
	s.mu.Lock()
	running := s.wantRunning
	s.mu.Unlock()
	return s.home.setWasRunning(running)
}

func (s *Service) saveRecordLocked() {
	if err := SaveRecord(s.root, *s.owner); err != nil {
		s.log.Error("record the owner's session", "error", err)
	}
}

func (s *Service) sessionLocked() (uint32, error) {
	owns := s.owner != nil && s.owner.SID == s.homeSID
	if owns {
		if user, err := s.platform.SessionUser(s.owner.Session); err == nil && user == s.homeSID {
			return s.owner.Session, nil
		}
	}
	sessions := s.platform.SignedIn(s.homeSID)
	if len(sessions) == 0 {
		return 0, errors.New("the owner is not signed in")
	}
	if owns {
		s.owner.Session = sessions[0]
		s.saveRecordLocked()
	}
	return sessions[0], nil
}

func (s *Service) proxyOn(port uint16) error {
	if port == 0 {
		return errors.New("the system proxy needs a mixed port")
	}
	return s.claimProxy(port)
}

// A zero port keeps the system proxy switch off and lets TUN handle traffic.
func (s *Service) claimProxy(port uint16) error {
	s.proxyMu.Lock()
	defer s.proxyMu.Unlock()
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return context.Canceled
	}
	session, err := s.sessionLocked()
	s.mu.Unlock()
	if err != nil {
		return err
	}

	backup, saved, err := s.home.previousProxy()
	if err != nil {
		return err
	}
	current, err := s.platform.ReadProxy(session)
	if err != nil {
		if !saved && port == 0 {
			if !errors.Is(err, sysproxy.ErrUnsupportedDesktop) {
				s.log.Warn("could not check for a local proxy before using TUN", "error", err)
			}
			return nil
		}
		return fmt.Errorf("read the owner's proxy settings: %w", err)
	}
	if saved {
		if port != 0 && backup.Port == port && sysproxy.Ours(current) && current.Server == sysproxy.Core(port).Server {
			s.markProxy(true, port)
			return nil
		}
		if err := s.restoreProxy(s.home, session, backup, current); err != nil {
			return err
		}
		s.markProxy(false, 0)
		current, err = s.platform.ReadProxy(session)
		if err != nil {
			return fmt.Errorf("read the owner's proxy settings: %w", err)
		}
	}
	var next sysproxy.Settings
	if port != 0 {
		next = sysproxy.Core(port)
		backup = sysproxy.Backup{Settings: sysproxy.Owned(current), Port: port}
	} else {
		var ok bool
		next, ok = current.ForTunnel()
		if !ok {
			return nil
		}
		backup = sysproxy.Backup{Settings: current, Paused: true}
	}
	if err := s.home.savePreviousProxy(backup); err != nil {
		return err
	}
	if err := s.platform.WriteProxy(session, next); err != nil {
		return fmt.Errorf("set the owner's system proxy: %w", err)
	}
	s.markProxy(true, port)
	return nil
}

func (s *Service) markProxy(claimed bool, port uint16) {
	s.proxyClaimed = claimed
	s.mu.Lock()
	s.proxyPort = port
	s.mu.Unlock()
}

func (s *Service) proxyOff() error {
	s.proxyMu.Lock()
	defer s.proxyMu.Unlock()
	s.markProxy(false, 0)
	return s.giveBackProxy()
}

func (s *Service) restoreLeftProxy() error {
	s.proxyMu.Lock()
	defer s.proxyMu.Unlock()
	if s.proxyClaimed {
		return nil
	}
	return s.giveBackProxy()
}

func (s *Service) giveBackProxy() error {
	backup, saved, err := s.home.previousProxy()
	if err != nil || !saved {
		return err
	}
	s.mu.Lock()
	session, err := s.sessionLocked()
	s.mu.Unlock()
	if err != nil {
		return err
	}
	current, err := s.platform.ReadProxy(session)
	if err != nil {
		return fmt.Errorf("read the owner's proxy settings: %w", err)
	}
	return s.restoreProxy(s.home, session, backup, current)
}

func (s *Service) restoreProxy(home kept, session uint32, backup sysproxy.Backup, current sysproxy.Settings) error {
	if previous, ok := backup.Restore(current); ok {
		if err := s.platform.WriteProxy(session, previous); err != nil {
			return fmt.Errorf("restore the owner's proxy settings: %w", err)
		}
	}
	return home.dropPreviousProxy()
}

func (s *Service) restoreStrayProxy(sid string, session uint32) {
	if !validUserID(sid) {
		return
	}
	s.proxyMu.Lock()
	defer s.proxyMu.Unlock()
	if user, err := s.platform.SessionUser(session); err != nil || user != sid {
		return
	}
	home := kept{Home(s.root, sid)}
	backup, saved, err := home.previousProxy()
	if err != nil || !saved {
		return
	}
	current, err := s.platform.ReadProxy(session)
	if err == nil {
		err = s.restoreProxy(home, session, backup, current)
	}
	if err != nil {
		s.log.Warn("restore a former owner's proxy settings", "error", err)
	}
}
