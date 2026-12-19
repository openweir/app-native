package compose

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"

	"github.com/openweir/subconv"
	"github.com/openweir/subconv/rules"
	"go.yaml.in/yaml/v3"
)

type Normalized struct {
	Profile  map[string]any
	Format   subconv.Format
	Warnings []subconv.Warning
	Stats    subconv.RuleStats
	Template *subconv.TemplateUse
	Rules    any
	Base     bool
}

func (n *Normalized) HasRules() bool {
	rules, _ := n.Profile["rules"].([]any)
	return len(rules) > 0 && (n.Stats.Total > 0 || n.Template != nil)
}

var (
	convertedParts = []string{"proxies", "proxy-providers", "proxy-groups", "rule-providers", "rules"}
	legacyParts    = []string{"Proxy", "Proxy Group", "Rule"}
	routingParts   = []string{"proxy-groups", "rule-providers", "rules"}
)

func Normalize(data []byte, template *rules.Client) (*Normalized, error) {
	read, err := parseSubscription(data, template)
	if err != nil {
		return nil, err
	}
	var profile map[string]any
	if read.Format == subconv.FormatClash || read.Format == subconv.FormatStash {
		profile = mapping(data)
	}
	if profile == nil {
		read.Base = true
		if err := yaml.Unmarshal(baseYAML, &profile); err != nil {
			return nil, fmt.Errorf("base section: %w", err)
		}
	} else {
		if read.Template == nil {
			read.Rules = profile["rules"]
		}
		for _, keys := range [][]string{convertedParts, legacyParts} {
			for _, key := range keys {
				delete(profile, key)
			}
		}
	}
	maps.Copy(profile, read.Profile)
	read.Profile = profile
	return read, nil
}

func parseSubscription(data []byte, template *rules.Client) (*Normalized, error) {
	result, err := convert(data, template)
	if err != nil {
		original := routingOnly(data, err)
		if original == nil {
			return nil, readError(err)
		}
		original["proxies"] = []any{}
		if data, err = yaml.Marshal(original); err != nil {
			return nil, err
		}
		if result, err = convert(data, template); err != nil {
			return nil, readError(err)
		}
	}
	LeaveOutMesh(result, data)
	if len(result.Proxies) == 0 && len(result.ProxyProviders) == 0 && len(result.Groups) == 0 &&
		len(result.Rules) == 0 && len(result.Warnings) > 0 &&
		!slices.ContainsFunc(result.Warnings, func(w subconv.Warning) bool { return w.Code == WarningMeshNodeSkipped }) {
		first := result.Warnings[0]
		return nil, fmt.Errorf("nothing in the subscription could be read: %s: %s", first.Code, first.Detail)
	}
	profile := map[string]any{"proxies": sequence(result.Proxies)}
	if len(result.ProxyProviders) != 0 {
		profile["proxy-providers"] = plain(result.ProxyProviders)
	}
	if len(result.Groups) != 0 {
		profile["proxy-groups"] = sequence(result.Groups)
	}
	if len(result.RuleProviders) != 0 {
		profile["rule-providers"] = plain(result.RuleProviders)
	}
	if len(result.Rules) != 0 {
		profile["rules"] = sequence(result.Rules)
	}
	return &Normalized{
		Profile: profile, Format: result.Format, Warnings: result.Warnings, Stats: result.RuleStats,
		Template: result.Template,
	}, nil
}

// Convert subconv's ordered objects to the maps admission and composition edit.
func plain(value any) any {
	switch v := value.(type) {
	case subconv.Object:
		out := make(map[string]any, len(v))
		for _, field := range v {
			out[field.Key] = plain(field.Value)
		}
		return out
	case []any:
		return sequence(v)
	case []string:
		return sequence(v)
	default:
		return value
	}
}

func sequence[T any](items []T) []any {
	out := make([]any, len(items))
	for i, item := range items {
		out[i] = plain(item)
	}
	return out
}

func convert(data []byte, template *rules.Client) (*subconv.Result, error) {
	if template == nil {
		return subconv.Convert(data)
	}
	return subconv.Build(context.Background(), data, subconv.Options{Rules: subconv.RulesAuto, Client: template})
}

func mapping(data []byte) map[string]any {
	var doc map[string]any
	if yaml.Unmarshal(data, &doc) != nil {
		return nil
	}
	return doc
}

func routingOnly(data []byte, err error) map[string]any {
	if errors.Is(err, subconv.ErrEmpty) || errors.Is(err, subconv.ErrWebPage) {
		return nil
	}
	doc := mapping(data)
	for _, key := range routingParts {
		if _, ok := doc[key]; ok {
			return doc
		}
	}
	return nil
}

func readError(err error) error {
	switch {
	case errors.Is(err, subconv.ErrEmpty):
		return errors.New("the subscription is empty")
	case errors.Is(err, subconv.ErrWebPage), errors.Is(err, subconv.ErrMessage):
		return err
	case errors.Is(err, subconv.ErrUnknownFormat):
		return errors.New("neither a mihomo profile nor share links, nor another subscription format the core reads")
	}
	return fmt.Errorf("the subscription: %w", err)
}
