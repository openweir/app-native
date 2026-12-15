import { host, platform, signal } from "nsh";
import { keepInSettings, secretKeeper } from "../live";

// 隧道 (D68): how the VPN connects and what it carries, as the system's VPN settings and the kernel's
// hold them: on-demand rules (NEVPNManager), what the tunnel takes over (includeAllNetworks,
// excludeLocalNetworks, excludeAPNs, excludeCellularServices, disconnectOnSleep), the local proxy it
// shares, TCP and UDP handling. The host and kernel apply them; until then they are kept here. Tailscale,
// once one of these, is a network of its own in state/networks.ts (D105).

/** Off; always (reconnects whenever it drops); or by rules, the first that matches deciding. */
export type OnDemandMode = "off" | "always" | "rules";
export type OnDemandNetwork = "any" | "wifi" | "cellular" | "ethernet";
export type OnDemandAction = "connect" | "disconnect" | "ignore";

export interface OnDemandRule {
  id: string;
  network: OnDemandNetwork;
  /** Wi-Fi names it is about; none means any Wi-Fi. */ ssids: string[];
  action: OnDemandAction;
}

/** A proxy the nodes are reached through (前置代理). */
export interface FrontProxy { enabled: boolean; type: "http" | "socks5"; server: string; port: number; user: string; password: string }

export interface ProxySettings {
  /** The tunnel doesn't set itself as the default route; apps reach it through the system proxy. */ compat: boolean;
  /** The local proxy the system proxy points to. */ localType: "http" | "socks5";
  localPort: number;
  localAddress: string;
  front: FrontProxy;
  /** Other devices on the local network may use this phone's proxy. */ share: boolean;
  httpPort: number;
  socksPort: number;
  /** Basic or SOCKS5 user and password; empty for none. */ user: string;
  password: string;
}

/** The TLS library on iOS: rustls (the kernel's own, the default; it does what OpenSSL and SecureTransport
 * would) or the system's Network framework. Reality nodes always use the kernel's own. */
export type TlsLibrary = "rustls" | "network";

export interface TcpSettings {
  tls: TlsLibrary;
  /** The TLS ClientHello TLS outbounds without their own copy: "" for the library's own. */ fingerprint: string;
  /** Bytes read at a time. */ readSize: number;
  fastOpen: boolean;
  /** Seconds to wait for a connection. */ timeout: number;
  /** Seconds between keep-alive probes. */ keepAlive: number;
}

export interface UdpSettings {
  /** UDP goes through the nodes (when off, it goes direct). */ forward: boolean;
  /** Blocks STUN, so WebRTC can't learn the real address. */ blockStun: boolean;
  /** The ports UDP may use ("53,443,1000-2000"): empty for every port, "0" for none. */ ports: string;
  /** Blocks QUIC (UDP 443), so apps fall back to TCP. */ blockQuic: boolean;
  /** Seconds a UDP session stays without traffic. */ timeout: number;
  /** When the node doesn't carry UDP: send it direct, or refuse it. */ unsupported: "direct" | "reject";
}

export interface TunnelSettings {
  onDemand: OnDemandMode;
  rules: OnDemandRule[];
  /** All traffic goes through the tunnel, also while it reconnects (blocked while off). */ includeAll: boolean;
  /** The tunnel's routes win over routes the local network defines (ignored with includeAll). */ enforceRoutes: boolean;
  /** The range Fake-IP answers from (CIDR); a change applies on reconnecting. */ fakeIpRange: string;
  /** The local network stays outside it. */ excludeLocal: boolean;
  /** With includeAll: push notifications stay outside it, so they arrive. */ excludeAPNs: boolean;
  /** With includeAll: calls, texts and voicemail stay outside it. */ excludeCellular: boolean;
  /** IPv6 through the tunnel; off by default, so only IPv4 is used and AAAA isn't resolved. */ ipv6: boolean;
  /** iOS: the tunnel drops while the device sleeps; on-demand brings it back on waking. */ disconnectOnSleep: boolean;
  /** A notification says when the tunnel drops by itself, and why. */ notifyDisconnect: boolean;
  proxy: ProxySettings;
  tcp: TcpSettings;
  udp: UdpSettings;
}

export const tunnelDefaults: TunnelSettings = {
  onDemand: "off",
  rules: [
    { id: "home", network: "wifi", ssids: ["Home"], action: "disconnect" },
    { id: "wifi", network: "wifi", ssids: [], action: "connect" },
    { id: "cellular", network: "cellular", ssids: [], action: "connect" },
  ],
  includeAll: false,
  enforceRoutes: false,
  fakeIpRange: "198.18.0.0/16",
  excludeLocal: true,
  excludeAPNs: true,
  excludeCellular: true,
  ipv6: false,
  disconnectOnSleep: false,
  notifyDisconnect: true,
  proxy: { compat: false, localType: "http", localPort: 1082, localAddress: "127.0.0.1",
    front: { enabled: false, type: "socks5", server: "", port: 1080, user: "", password: "" },
    share: false, httpPort: 7890, socksPort: 7891, user: "", password: "" },
  tcp: { tls: "rustls", fingerprint: "safari26", readSize: 4096, fastOpen: true, timeout: 10, keepAlive: 30 },
  udp: { forward: true, blockStun: false, ports: "", blockQuic: false, timeout: 30, unsupported: "direct" },
};


const copy = (value: TunnelSettings): TunnelSettings => JSON.parse(JSON.stringify(value)) as TunnelSettings;

/** Stored settings over the defaults, section by section: what an older version didn't store keeps
 * its default, and a value of the wrong kind is left out. */
function restored(stored: Record<string, unknown>): TunnelSettings {
  const base = copy(tunnelDefaults);
  const same = (value: unknown, like: unknown) => value !== undefined && value !== null && typeof value === typeof like && Array.isArray(value) === Array.isArray(like);
  const section = <T extends object>(like: T, value: unknown): T => {
    if (!value || typeof value !== "object") return like;
    const out = { ...like } as Record<string, unknown>;
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      const old = out[key];
      if (old && typeof old === "object" && !Array.isArray(old)) out[key] = section(old as object, item);
      else if (same(item, old)) out[key] = item;
    }
    return out as T;
  };
  const merged = section(base, stored);
  merged.rules = Array.isArray(stored.rules) ? (stored.rules as OnDemandRule[]).filter(rule => rule && typeof rule.id === "string") : base.rules;
  return merged;
}

/** The system's VPN configuration: allowed, being (re)installed, or not there. */
export type VpnProfile = "installed" | "installing" | "missing";
type TileResult = "added" | "present" | "dismissed" | "failed" | "unsupported";

/** The tunnel's secrets, kept in the platform's credential store, not in the document (D155). */
const secretKeys = { share: "tunnel.proxy.password", front: "tunnel.front.password" } as const;
const withoutSecrets = (value: TunnelSettings): TunnelSettings =>
  ({ ...value, proxy: { ...value.proxy, password: "", front: { ...value.proxy.front, password: "" } } });

export function createTunnel() {
  const value = signal(copy(tunnelDefaults));
  // Kept in the business layer's settings (D152): the same on the next launch, and what the host
  // hears (`tunnel-settings`) is the user's, not the defaults. Its passwords go to the platform's
  // credential store (D155); one an older document still carries moves there.
  const secrets = secretKeeper(() => ({ [secretKeys.share]: value().proxy.password, [secretKeys.front]: value().proxy.front.password }));
  keepInSettings("tunnelSettings", () => withoutSecrets(value()), stored => {
    value.set(restored(stored));
    void secrets.read(Object.values(secretKeys)).then(kept => {
      value.update(item => ({ ...item, proxy: { ...item.proxy, password: kept[secretKeys.share] ?? item.proxy.password,
        front: { ...item.proxy.front, password: kept[secretKeys.front] ?? item.proxy.front.password } } }));
      secrets.track(kept);
    });
  });
  const androidHost = platform.os === "android" && host.available();
  const profile = signal<VpnProfile>(androidHost ? "missing" : "installed");
  const tileResult = signal<TileResult | null>(null);
  if (androidHost) {
    host.on<{ state: "allowed" | "denied" }>("vpn-permission", data => profile.set(data.state === "allowed" ? "installed" : "missing"));
    host.on<{ result: TileResult }>("qs-tile", data => tileResult.set(data.result));
  }
  let made = 0;
  return {
    value: () => value(),
    profile: () => profile(),
    tileResult: () => tileResult(),
    /** Deletes the system's VPN configuration and adds it again (the host does it; the system asks
     * to allow it once more). */
    reinstall() {
      profile.set("installing");
      if (host.available()) host.post("vpn-reinstall");
      setTimeout(() => profile.set("installed"), 1200);
    },
    /** Android: asks the system for the VPN permission (VpnService.prepare; the host shows the
     * system's dialog). D103. */
    allow() {
      profile.set("installing");
      if (androidHost) host.post("vpn-permission");
      else setTimeout(() => profile.set("installed"), 1200);
    },
    /** Android: opens the system's VPN settings, where always-on VPN and blocking connections
     * without it are turned on (apps cannot set them). D103. */
    openSystemSettings() {
      if (host.available()) host.post("vpn-settings");
    },
    set: (patch: Partial<TunnelSettings>) => value.update(item => ({ ...item, ...patch })),
    setProxy: (patch: Partial<ProxySettings>) => value.update(item => ({ ...item, proxy: { ...item.proxy, ...patch } })),
    setFront: (patch: Partial<FrontProxy>) => value.update(item => ({ ...item, proxy: { ...item.proxy, front: { ...item.proxy.front, ...patch } } })),
    setTcp: (patch: Partial<TcpSettings>) => value.update(item => ({ ...item, tcp: { ...item.tcp, ...patch } })),
    setUdp: (patch: Partial<UdpSettings>) => value.update(item => ({ ...item, udp: { ...item.udp, ...patch } })),
    /** Back to the defaults, but the on-demand rules (还原所有设置). */
    reset: () => value.update(item => ({ ...copy(tunnelDefaults), rules: item.rules })),
    /** Puts `rule` at `index`, or last when `index` is null. */
    putRule(index: number | null, rule: Omit<OnDemandRule, "id">) {
      value.update(item => {
        const rules = [...item.rules];
        // A new id, also among rules kept from an earlier launch.
        let id = `rule-${++made}`;
        while (rules.some(item => item.id === id)) id = `rule-${++made}`;
        if (index === null) rules.push({ ...rule, id });
        else rules[index] = { ...rule, id: rules[index].id };
        return { ...item, rules };
      });
    },
    removeRule: (index: number) => value.update(item => ({ ...item, rules: item.rules.filter((_, at) => at !== index) })),
    moveRule(from: number, to: number) {
      value.update(item => {
        const rules = [...item.rules];
        const [moved] = rules.splice(from, 1);
        rules.splice(to, 0, moved);
        return { ...item, rules };
      });
    },
  };
}

export const tunnelStore = createTunnel();
