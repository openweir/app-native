package engine

import (
	"fmt"

	geo "github.com/metacubex/mihomo/component/geodata"
	"github.com/metacubex/mihomo/config"
	"github.com/metacubex/mihomo/log"

	"github.com/openweir/app-native/core/internal/admission"
	"github.com/openweir/app-native/core/internal/controlpb"
)

type admittedConfig struct {
	cfg       *config.Config
	files     geoFiles
	geoBefore geo.UsageCounters
	prepared  *admission.Prepared
	doc       map[string]any
	networks  []string
	report    *controlpb.CompositionReport
	entries   *ruleEntries
}

func (e *Engine) admit(profile admission.Profile) (*admittedConfig, error) {
	homeInUse = e.home
	return admitProfile(profile, admission.Host{
		Tun: e.tunMode, IncludeAllNetworks: e.includeAllNetworks, Template: e.template.Client(), Pins: e.pins,
	})
}

func admitProfile(profile admission.Profile, host admission.Host) (*admittedConfig, error) {
	host.Warn = func(message string) { log.Warnln("[engine] %s", message) }
	prepared, err := admission.Prepare(profile, host)
	if err != nil {
		return nil, err
	}
	return parsePrepared(prepared)
}

func parsePrepared(prepared *admission.Prepared) (*admittedConfig, error) {
	raw, err := config.UnmarshalRawConfig(prepared.YAML)
	if err != nil {
		return nil, invalidConfig(err)
	}
	files := make(geoFiles)
	files.deferGeo(raw)
	before := geo.Usage()
	cfg, err := config.ParseRawConfig(raw)
	if err != nil && files.markInvalid() {
		raw, err = config.UnmarshalRawConfig(prepared.YAML)
		if err != nil {
			return nil, invalidConfig(err)
		}
		files.deferGeo(raw)
		cfg, err = config.ParseRawConfig(raw)
	}
	if err != nil {
		return nil, invalidConfig(err)
	}
	if err := admission.Verify(cfg, prepared); err != nil {
		return nil, err
	}
	admitted := &admittedConfig{cfg: cfg, files: files, geoBefore: before, prepared: prepared, doc: prepared.Document, networks: prepared.Networks}
	if composed := prepared.Composed; composed != nil {
		admitted.report = composed.Report
		admitted.entries = newRuleEntries(composed, raw.Rule, cfg)
	}
	return admitted, nil
}

func invalidConfig(err error) error {
	return fmt.Errorf("%w: %w", ErrInvalidConfig, err)
}
