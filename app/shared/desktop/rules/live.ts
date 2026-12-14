import { effect, signal } from "nsh";
import { businessHome } from "../../home/business";
import { business, codeOf, whenLive } from "../../live";
import { networkStore, type NetworkReport, type NetworkStatus } from "../../state/networks";
import type { Rule } from "../../state/plans";
import type { DesktopBusiness, MeshNetwork } from "../business";
import type { Probe } from "./match";

// 规则 on the business layer (D163): the subscription's own rules are the running kernel's, as it
// reports them (read only, none while it is stopped), and the tester asks the kernel which rule of
// the configuration in use a destination meets, so the answer is the one traffic will get.

/** The module's routing part: the desktops' business layer has it (the phones' and the fixture don't). */
const routing = () => (business() as Partial<DesktopBusiness> | null)?.Routing ?? null;

/** mihomo's rule types as configurations write them. */
const kinds: Record<string, string> = {
  Domain: "DOMAIN", DomainSuffix: "DOMAIN-SUFFIX", DomainKeyword: "DOMAIN-KEYWORD", DomainRegex: "DOMAIN-REGEX", DomainWildcard: "DOMAIN-WILDCARD",
  GeoSite: "GEOSITE", GeoIP: "GEOIP", SrcGeoIP: "SRC-GEOIP", IPASN: "IP-ASN", IPCIDR: "IP-CIDR", IPCIDR6: "IP-CIDR6", SrcIPCIDR: "SRC-IP-CIDR",
  IPSuffix: "IP-SUFFIX", SrcPort: "SRC-PORT", DstPort: "DST-PORT", InPort: "IN-PORT", ProcessName: "PROCESS-NAME", ProcessPath: "PROCESS-PATH",
  RuleSet: "RULE-SET", Network: "NETWORK", Uid: "UID", AND: "AND", OR: "OR", NOT: "NOT", Match: "MATCH",
};
export const ruleKind = (kind: string) => kinds[kind] ?? kind.replace(/([a-z])([A-Z])/g, "$1-$2").toUpperCase();

/** The kernel's rules, read again each time the tunnel connects (its configuration may have changed). */
const kernelRules = signal<Rule[]>([]);
async function read() {
  const api = routing();
  if (!api) return;
  try {
    const list = await api.rules();
    kernelRules.set(list.map(rule => ({ kind: ruleKind(rule.kind), value: rule.payload, target: rule.target })));
  } catch (error) { console.error(`rules: ${codeOf(error)}`); }
}
// Watched from the business layer's arrival for the app's lifetime (not a page's). The home's state is
// made before, outside the effect (start.tsx), so the effect only reads it.
whenLive(() => effect(() => { if (businessHome().tunnel().phase === "connected") void read(); else kernelRules.set([]); }));
/** The subscription's own rules on the business layer. */
export const liveRules = () => kernelRules();

/** Whether the tester asks the kernel (the business layer is here). */
export const kernelTests = () => routing() !== null;

/** The kernel's answer for a destination: the index of the rule it meets in `liveRules()` (null while
 * it is asked, or when it couldn't answer), and the way to its node. */
export function createKernelTest(probe: () => Probe | null) {
  const answer = signal<{ index: number; chain: string[] } | null>(null);
  let asked = 0;
  effect(() => {
    const value = probe();
    const api = routing();
    const ask = ++asked;
    answer.set(null);
    if (!value || !api) return;
    // A pause while typing: the kernel is asked for the last text only.
    const timer = setTimeout(() => {
      api.test(value.host, value.port ?? 0, "tcp")
        .then(found => { if (ask === asked) answer.set({ index: found.matched ? found.index : Math.max(0, kernelRules().length - 1), chain: found.chain }); })
        .catch(error => console.error(`rule test: ${codeOf(error)}`));
    }, 250);
    return () => clearTimeout(timer);
  });
  return answer;
}

/** The subscription's own groups on the business layer: the running kernel's (D163), each with its kind
 * and how many members it has; none while it is stopped. */
export function liveGroups() {
  return businessHome().groups().map(group => ({
    name: group.name, kind: group.kind,
    members: group.regions.reduce((sum, row) => sum + row.nodes.length, 0) + group.others.length,
  }));
}

/** The running configuration's mesh networks as the kernel reports them (D164), every 5 seconds
 * while connected, into the networks store; disconnected, none runs. */
function meshOf(entry: MeshNetwork, kind: string): NetworkReport {
  const status: NetworkStatus = entry.state === "online" ? "online" : entry.state === "needsLogin" || entry.state === "waiting" ? "waiting"
    : entry.state === "failed" ? "off" : "connecting";
  return { name: entry.name, status, address: kind === "zerotier" ? entry.nodeId || undefined : entry.addresses[0],
    devices: kind === "tailscale" && entry.peerCount ? entry.peerCount : undefined };
}
whenLive(api => {
  const mesh = (api as Partial<DesktopBusiness>).Networks;
  if (!mesh) return;
  const tick = async () => {
    if (businessHome().tunnel().phase === "connected") {
      try {
        const list = await mesh.status();
        networkStore.report(list.map(entry => meshOf(entry, networkStore.networks().find(item => item.name === entry.name)?.kind ?? "")));
      } catch (error) { console.error(`mesh: ${codeOf(error)}`); }
    } else networkStore.report([]);
    setTimeout(() => void tick(), 5000);
  };
  void tick();
});
