import { platform, signal } from "nsh";
import { business, call, errorText, keepInSettings } from "../live";

export type DnsMode = "fake-ip" | "redir-host";

export type DnsList = "overseas" | "domestic" | "nodes" | "bootstrap" | "filter";

export interface DnsSettings {
  mode: DnsMode;
  overseas: string[];
  domestic: string[];
  nodes: string[];
  bootstrap: string[];
  filter: string[];
}

export const dnsDefaults: DnsSettings = {
  mode: "fake-ip",
  overseas: ["https://dns.cloudflare.com/dns-query", "https://dns.google/dns-query"],
  domestic: ["https://dns.alidns.com/dns-query", "https://doh.pub/dns-query"],
  nodes: ["https://dns.alidns.com/dns-query", "https://doh.pub/dns-query"],
  bootstrap: ["223.5.5.5", "119.29.29.29"],
  filter: ["geosite:private", "+.lan", "+.local", "+.localhost", "+.msftconnecttest.com", "+.msftncsi.com",
    "time.*.com", "ntp.*.com", "+.pool.ntp.org", "+.stun.*.*", "+.stun.*.*.*"],
};

/** The iOS core has neither DNS over QUIC nor a way to forget Fake-IP addresses. */
export const basicDns = platform.os === "ios";

const lists: DnsList[] = ["overseas", "domestic", "nodes", "bootstrap", "filter"];
const copy = (value: DnsSettings): DnsSettings => JSON.parse(JSON.stringify(value)) as DnsSettings;
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

const ipv4 = (text: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(text) && text.split(".").every(part => String(Number(part)) === part && Number(part) <= 255);
function ipv6(text: string) {
  const halves = text.split("::");
  if (halves.length > 2) return false;
  const tail = halves[halves.length - 1] ? halves[halves.length - 1].split(":") : [];
  const embedded = !!tail.length && tail[tail.length - 1].includes(".");
  if (embedded && !ipv4(tail.pop()!)) return false;
  const groups = [...halves.length === 2 && halves[0] ? halves[0].split(":") : [], ...tail];
  const count = groups.length + (embedded ? 2 : 0);
  return groups.every(group => /^[0-9a-f]{1,4}$/i.test(group)) && (halves.length === 2 ? count < 8 : count === 8);
}
function hostName(text: string) {
  const labels = text.split(".");
  return text.length <= 253 && labels.every(label => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)) && !/^\d+$/.test(labels[labels.length - 1]);
}

function server(text: string): string | null {
  if (ipv4(text) || ipv6(text)) return text.toLowerCase();
  const [, scheme, rest] = /^(?:([a-z]+):\/\/)?(.*)$/i.exec(text) ?? [];
  const [, host, v6, port, path] = /^(\[([^\]]*)\]|[^:/?[\]]+)(?::(\d{1,5}))?([/?].*)?$/.exec(rest ?? "") ?? [];
  if (!host || (port !== undefined && (Number(port) < 1 || Number(port) > 65535))) return null;
  const ip = v6 === undefined ? ipv4(host) : ipv6(v6);
  if (!ip && (v6 !== undefined || !hostName(host))) return null;
  const kind = scheme?.toLowerCase();
  const address = `${host.toLowerCase()}${port === undefined ? "" : `:${Number(port)}`}`;
  // The Go core asks the server without a query, and with an escaped slash as a slash.
  if (kind === "https") return v6 === undefined && /^([a-z0-9\-._~!$&'()*+,;=:/]|%(?!2f)[0-9a-f]{2})*$/i.test(path ?? "") ? `https://${address}${path && path !== "/" ? path : "/dns-query"}` : null;
  if (path !== undefined) return null;
  if (kind === undefined) return !ip ? null : port === undefined ? v6!.toLowerCase() : `udp://${address}`;
  if (kind === "udp" || kind === "tcp") return ip ? `${kind}://${address}` : null;
  return kind === "tls" || (kind === "quic" && !basicDns) ? `${kind}://${address}` : null;
}

function pattern(text: string): string | null {
  const name = text.toLowerCase();
  return /^geosite:[a-z0-9][a-z0-9!_-]*$/.test(name)
    || (name.length <= 253 && /^(\+\.)?([a-z0-9_-]{1,63}|\*)(\.([a-z0-9_-]{1,63}|\*))*$/.test(name)) ? name : null;
}

/** The entry as it is saved, in a form both kernels take; null when neither or only one does. */
export function entryFrom(list: DnsList, value: string): string | null {
  const text = value.trim();
  if (list === "filter") return pattern(text);
  const entry = server(text);
  return list === "bootstrap" && entry !== null && !ipv4(entry) && !ipv6(entry) ? null : entry;
}

export function dnsFrom(stored: Record<string, unknown>): DnsSettings {
  const value = copy(dnsDefaults);
  if (stored.mode === "redir-host") value.mode = stored.mode;
  for (const list of lists) {
    const kept = stored[list];
    if (!Array.isArray(kept)) continue;
    const entries = kept.map(entry => typeof entry === "string" ? entryFrom(list, entry) : null).filter((entry): entry is string => entry !== null);
    if (entries.length || (list === "filter" && !kept.length)) value[list] = entries;
  }
  return value;
}

/** Only what differs from the defaults is saved: a kernel's own DNS stays as it is until the user changes it. */
const changes = (value: DnsSettings): Partial<DnsSettings> =>
  Object.fromEntries((["mode", ...lists] as const).filter(key => !same(value[key], dnsDefaults[key])).map(key => [key, value[key]]));

export function createDns() {
  const value = signal(copy(dnsDefaults));
  const refusal = signal<string | null>(null);
  keepInSettings("dnsSettings", () => changes(value()), (stored, refused) => {
    value.set(dnsFrom(stored));
    if (refused !== undefined) refusal.set(errorText(refused));
  });
  function change(update: (value: DnsSettings) => DnsSettings) {
    refusal.set(null);
    value.update(update);
  }
  return {
    value: () => value(),
    /** Why the last change was put back. */
    refusal: () => refusal() ?? undefined,
    setMode: (mode: DnsMode) => change(item => ({ ...item, mode })),
    put(list: DnsList, index: number | null, text: string) {
      const entry = entryFrom(list, text);
      if (entry === null) return;
      change(item => {
        const next = [...item[list]];
        if (index === null) next.push(entry); else next[index] = entry;
        return { ...item, [list]: next };
      });
    },
    remove: (list: DnsList, index: number) => change(item => ({ ...item, [list]: item[list].filter((_, at) => at !== index) })),
    isDefault: () => same(changes(value()), {}),
    reset: () => change(() => copy(dnsDefaults)),
    async flush(what: "cache" | "fake-ip") {
      const api = business();
      if (api) await call(() => what === "cache" ? api.Tunnel.flushDnsCache() : api.Tunnel.flushFakeIp());
    },
  };
}

export const dnsStore = createDns();
