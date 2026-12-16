//go:build windows

package owner

import "github.com/openweir/app-native/core/internal/peer"

func validUserID(id string) bool { return ValidSID(id) }

func evicts(peer.Identity) bool { return false }
