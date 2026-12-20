//go:build !linux

package sysproxy

func (s Settings) ForTunnel() (Settings, bool) { return s.paused() }

func (b Backup) Restore(current Settings) (Settings, bool) { return b.restore(current) }
