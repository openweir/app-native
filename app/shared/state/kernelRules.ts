import { computed, effect, signal } from "nsh";
import { businessHome } from "../home/business";
import { business, codeOf, whenLive } from "../live";
import type { Rule } from "./plans";

// The subscription's own rules and groups on the business layer (D163, D159): the rules are the
// running kernel's, as it reports them (read only, none while it is stopped), or worked out from the
// configuration where a backend has no routing (D173); the groups are the home's, which list the next
// connection's configuration before connecting (D156). The desktops' 规则 page and the phones' read
// them here.

/** The module's routing part (every platform's since D173). */
export const routing = () => business()?.Routing ?? null;

/** mihomo's rule types as configurations write them. */
const kinds: Record<string, string> = {
  Domain: "DOMAIN", DomainSuffix: "DOMAIN-SUFFIX", DomainKeyword: "DOMAIN-KEYWORD", DomainRegex: "DOMAIN-REGEX", DomainWildcard: "DOMAIN-WILDCARD",
  GeoSite: "GEOSITE", GeoIP: "GEOIP", SrcGeoIP: "SRC-GEOIP", IPASN: "IP-ASN", IPCIDR: "IP-CIDR", IPCIDR6: "IP-CIDR6", SrcIPCIDR: "SRC-IP-CIDR",
  IPSuffix: "IP-SUFFIX", SrcPort: "SRC-PORT", DstPort: "DST-PORT", InPort: "IN-PORT", ProcessName: "PROCESS-NAME", ProcessPath: "PROCESS-PATH",
  RuleSet: "RULE-SET", Network: "NETWORK", Uid: "UID", AND: "AND", OR: "OR", NOT: "NOT", Match: "MATCH",
};
export const ruleKind = (kind: string) => kinds[kind] ?? kind.replace(/([a-z])([A-Z])/g, "$1-$2").toUpperCase();

/** The subscription's own rules: the running kernel's, read again each time the tunnel connects (its
 * configuration may have changed), or where a backend has no routing (iOS) worked out from the
 * configuration, also while disconnected (D173). */
export const kernelRules = signal<Rule[]>([]);
/** Whether those rules were worked out from the configuration rather than reported by a kernel (D173). */
const computedRules = signal(false);
/** Whether the business layer can list them: not without a routing part, nor where it answers that
 * it can't. */
const listable = signal(true);
async function read() {
  const api = routing();
  if (!api) return;
  try {
    const list = await api.rules();
    listable.set(true);
    computedRules.set(list.some(rule => rule.computed));
    kernelRules.set(list.map(rule => ({ kind: ruleKind(rule.kind), value: rule.payload, target: rule.target })));
  } catch (error) {
    if (codeOf(error) === "unsupported_method") listable.set(false);
    else console.error(`rules: ${codeOf(error)}`);
  }
}
// Watched from the business layer's arrival for the app's lifetime (not a page's). The home's state is
// made before, outside the effect (start.tsx, Root.tsx), so the effect only reads it. Read once the
// tunnel settles, connected or not (a kernel lists none while stopped; a configuration's are known),
// and again while stopped when the configuration's groups change (another subscription chosen).
whenLive(() => {
  const groups = computed(() => businessHome().groups().map(group => group.name).join("\n"));
  effect(() => {
    const phase = businessHome().tunnel().phase;
    if (phase === "connected") void read();
    else if (phase !== "connecting" && phase !== "disconnecting" && phase !== "recovering") { groups(); void read(); }
  });
});

/** The subscription's own rules on the business layer. */
export const liveRules = () => kernelRules();
/** Whether the rules listed were worked out from the configuration (D173): the page says so. */
export const rulesComputed = () => computedRules();

/** Whether the tester asks the kernel (the business layer is here with its routing part). */
export const kernelTests = () => routing() !== null;

/** Where the subscription's own rules stand on the business layer: listed (by the kernel, or worked
 * out from the configuration), not listed while the kernel is stopped, or not listable here at all. */
export function ownRulesState(): "listed" | "stopped" | "unlisted" {
  if (!routing() || !listable()) return "unlisted";
  if (kernelRules().length > 0 || computedRules()) return "listed";
  return businessHome().tunnel().phase === "connected" ? "listed" : "stopped";
}

/** The subscription's own groups on the business layer, each with its kind and how many members it
 * has: the running kernel's, or before connecting the next connection's configuration (D156). */
export function liveGroups() {
  return businessHome().groups().map(group => ({
    name: group.name, kind: group.kind,
    // A region group the group holds counts once, as the member it is (D40).
    members: group.regions.reduce((sum, row) => sum + (row.own ? row.nodes.length : 0) + (row.via ? 1 : 0), 0) + group.others.length,
  }));
}
