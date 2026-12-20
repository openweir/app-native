package admission

import (
	"fmt"
	"regexp"
)

func applyProxyPreferences(doc map[string]any) {
	tfo, setTFO := doc["openweir-tfo"].(bool)
	fingerprint, _ := doc["openweir-client-fingerprint"].(string)
	front, _ := doc["openweir-front-proxy"].(string)
	delete(doc, "openweir-tfo")
	delete(doc, "openweir-client-fingerprint")
	delete(doc, "openweir-front-proxy")
	if !setTFO && fingerprint == "" && front == "" {
		return
	}

	proxies, _ := doc["proxies"].([]any)
	for _, item := range proxies {
		proxy, ok := item.(map[string]any)
		if !ok {
			continue
		}
		if setTFO {
			proxy["tfo"] = tfo
		}
		if front != "" && proxy["name"] != front && proxy["dialer-proxy"] == nil && proxy["type"] != "direct" {
			proxy["dialer-proxy"] = front
		}
		if fingerprint != "" && proxy["client-fingerprint"] == nil && proxy["type"] != "naive" && proxy["type"] != "nowhere" &&
			(fingerprint != "none" || proxy["reality-opts"] == nil) {
			proxy["client-fingerprint"] = fingerprint
		}
	}

	if front != "" {
		groups, _ := doc["proxy-groups"].([]any)
		for _, item := range groups {
			group, ok := item.(map[string]any)
			if !ok || (group["include-all"] != true && group["include-all-proxies"] != true) {
				continue
			}
			filter, _ := group["exclude-filter"].(string)
			if filter != "" {
				filter += "`"
			}
			group["exclude-filter"] = filter + "^" + regexp.QuoteMeta(front) + "$"
		}
	}

	providers, _ := doc["proxy-providers"].(map[string]any)
	for _, item := range providers {
		provider, ok := item.(map[string]any)
		if !ok {
			continue
		}
		override, ok := provider["override"].(map[string]any)
		if !ok && provider["override"] != nil {
			continue
		}
		if override == nil {
			override = section(provider, "override")
		}
		expressions, ok := override["override-expr"].([]any)
		if !ok && override["override-expr"] != nil {
			continue
		}
		if setTFO {
			override["tfo"] = tfo
			if len(expressions) > 0 {
				expressions = append(expressions, fmt.Sprintf(".tfo = %t", tfo))
			}
		}
		if front != "" {
			expressions = append(expressions, fmt.Sprintf(`(select(.type != "direct" and .dialer-proxy == null) | .dialer-proxy) = %q`, front))
		}
		if fingerprint != "" {
			filter := `.client-fingerprint == null and .type != "naive" and .type != "nowhere"`
			if fingerprint == "none" {
				filter += " and .reality-opts == null"
			}
			expressions = append(expressions, fmt.Sprintf("(select(%s) | .client-fingerprint) = %q", filter, fingerprint))
		}
		if len(expressions) > 0 {
			override["override-expr"] = expressions
		}
	}
}
