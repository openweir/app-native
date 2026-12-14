import { signal } from "nsh";

// DNS (D64): what the hosts' base configuration fixes today (core/internal/compose/base.yaml), as
// settings the user can change. The business layer composes them into the kernel's configuration
// (mihomo's `dns`, the iOS kernel's configuration); until then they are kept here.

/** Fake-IP answers with reserved addresses and resolves where the traffic goes; 真实 IP resolves first. */
export type DnsMode = "fake-ip" | "redir-host";

/** The lists a user can edit. */
export type DnsList = "overseas" | "domestic" | "nodes" | "bootstrap" | "filter";

export interface DnsSettings {
  mode: DnsMode;
  /** Every other name, sent the way the rules send traffic to these servers (`nameserver`). */ overseas: string[];
  /** geosite:cn and private names, resolved directly (`nameserver-policy`). */ domestic: string[];
  /** The proxy servers' own names, resolved directly (`proxy-server-nameserver`). */ nodes: string[];
  /** Resolves the DoH servers' own names: addresses only (`default-nameserver`). */ bootstrap: string[];
  /** Names Fake-IP answers truly (`fake-ip-filter`). */ filter: string[];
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

const copy = (value: DnsSettings): DnsSettings => JSON.parse(JSON.stringify(value)) as DnsSettings;
const ip = /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]+:[0-9a-f:]*)$/i;
const server = /^((https|tls|quic|udp|tcp):\/\/\S+|\d{1,3}(\.\d{1,3}){3}(:\d+)?|\[?[0-9a-f:]+:[0-9a-f:]*\]?)$/i;
const name = /^(geosite:[a-z0-9!@_-]+|[a-z0-9*+._-]+)$/i;

/** Whether `value` fits `list`: an address for 引导 DNS, a server (DoH, DoT, DoQ, plain) for the rest, a
 * name pattern for the Fake-IP filter. */
export function validEntry(list: DnsList, value: string) {
  const text = value.trim();
  if (!text) return false;
  return list === "bootstrap" ? ip.test(text) : list === "filter" ? name.test(text) : server.test(text);
}

export function createDns() {
  const value = signal(copy(dnsDefaults));
  /** What the last flush did, for its row to say so a moment. */
  const flushed = signal<"" | "cache" | "fake-ip">("");
  let timer: ReturnType<typeof setTimeout> | undefined;
  function flush(what: "cache" | "fake-ip") {
    // The control commands exist (FlushDnsCache, FlushFakeIp); the business layer sends them.
    flushed.set(what);
    clearTimeout(timer);
    timer = setTimeout(() => flushed.set(""), 2000);
  }
  return {
    value: () => value(),
    flushed: () => flushed(),
    setMode: (mode: DnsMode) => value.update(item => ({ ...item, mode })),
    /** Puts `entry` at `index` of `list`, or at its end when `index` is null. */
    put(list: DnsList, index: number | null, entry: string) {
      value.update(item => {
        const next = [...item[list]];
        if (index === null) next.push(entry.trim()); else next[index] = entry.trim();
        return { ...item, [list]: next };
      });
    },
    remove: (list: DnsList, index: number) => value.update(item => ({ ...item, [list]: item[list].filter((_, at) => at !== index) })),
    isDefault: () => JSON.stringify(value()) === JSON.stringify(dnsDefaults),
    reset: () => value.set(copy(dnsDefaults)),
    flushCache: () => flush("cache"),
    flushFakeIp: () => flush("fake-ip"),
  };
}

export const dnsStore = createDns();
