import { batch, host, platform, signal } from "nsh";
import { business, errorText, keepInSettings, secretKeeper, settingsSaved } from "../live";

export type OnDemandMode = "off" | "always" | "rules";
export type OnDemandNetwork = "any" | "wifi" | "cellular" | "ethernet";
export type OnDemandAction = "connect" | "disconnect" | "ignore";

export interface OnDemandRule {
  id: string;
  network: OnDemandNetwork;
  ssids: string[];
  action: OnDemandAction;
}

export interface FrontProxy { enabled: boolean; type: "http" | "socks5"; server: string; port: number; user: string; password: string }

export interface ProxySettings {
  compat: boolean;
  localType: "http" | "socks5";
  localPort: number;
  localAddress: string;
  front: FrontProxy;
  share: boolean;
  httpPort: number;
  user: string;
  password: string;
}

export type TlsLibrary = "rustls" | "network";

export interface TcpSettings {
  tls: TlsLibrary;
  fingerprint: string;
  readSize: number;
  fastOpen: boolean;
  timeout: number;
  keepAlive: number;
}

export interface UdpSettings {
  forward: boolean;
  blockStun: boolean;
  ports: string;
  blockQuic: boolean;
  timeout: number;
  unsupported: "direct" | "reject";
}

export type IpStack = "auto" | "ipv4" | "prefer-ipv6";
export const ipStacks: readonly IpStack[] = ["auto", "ipv4", "prefer-ipv6"];

export interface TunnelSettings {
  onDemand: OnDemandMode;
  rules: OnDemandRule[];
  includeAll: boolean;
  enforceRoutes: boolean;
  fakeIpRange: string;
  excludeLocal: boolean;
  excludeAPNs: boolean;
  excludeCellular: boolean;
  ipStack: IpStack;
  disconnectOnSleep: boolean;
  notifyDisconnect: boolean;
  revision: number;
  proxy: ProxySettings;
  tcp: TcpSettings;
  udp: UdpSettings;
}

// iOS reads into the extension's 4 MiB stream pool, which holds 200 loaded connections at 8192 but only 127 at 16384.
const readSize = platform.os === "ios" ? 8192 : 16384;

export const tunnelDefaults: TunnelSettings = {
  onDemand: "off",
  rules: [
    { id: "wifi", network: "wifi", ssids: [], action: "connect" },
    { id: "cellular", network: "cellular", ssids: [], action: "connect" },
  ],
  includeAll: false,
  enforceRoutes: false,
  fakeIpRange: "198.18.0.0/16",
  excludeLocal: true,
  excludeAPNs: true,
  excludeCellular: true,
  ipStack: "auto",
  disconnectOnSleep: false,
  notifyDisconnect: true,
  revision: 2,
  proxy: { compat: false, localType: "http", localPort: 1082, localAddress: "127.0.0.1",
    front: { enabled: false, type: "socks5", server: "", port: 1080, user: "", password: "" },
    share: false, httpPort: 7890, user: "", password: "" },
  tcp: { tls: "rustls", fingerprint: "safari26", readSize, fastOpen: true, timeout: 10, keepAlive: 30 },
  udp: { forward: true, blockStun: false, ports: "", blockQuic: true, timeout: 60, unsupported: "direct" },
};

// The fingerprints the Go core can imitate; the iOS kernel imitates every one in the settings.
export const goFingerprints = ["", "safari16", "chrome120", "firefox120", "ios14", "random"];
// The fingerprint the Go core uses for a saved one: any it can't imitate leaves Go's own TLS.
export const goFingerprint = (id: string) => goFingerprints.includes(id) ? id : "";

const copy = (value: TunnelSettings): TunnelSettings => JSON.parse(JSON.stringify(value)) as TunnelSettings;

export function tunnelFrom(stored: Record<string, unknown>): TunnelSettings {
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
  // The document is saved whole, so a default that changed since is moved here, once.
  const revision = typeof stored.revision === "number" ? stored.revision : stored.readSizeUpgraded === true ? 1 : 0;
  if (revision < 1 && merged.tcp.readSize === 4096) merged.tcp.readSize = base.tcp.readSize;
  if (revision < 2) {
    if (merged.udp.timeout === 30) merged.udp.timeout = base.udp.timeout;
    const [first, ...rest] = merged.rules;
    if (merged.onDemand === "off" && first?.id === "home" && first.ssids?.length === 1 && first.ssids[0] === "Home"
      && first.action === "disconnect" && JSON.stringify(rest) === JSON.stringify(base.rules)) merged.rules = base.rules;
  }
  merged.revision = base.revision;
  if (!validSharePort(merged.proxy.httpPort)) merged.proxy.httpPort = base.proxy.httpPort;
  merged.ipStack = ipStacks.includes(stored.ipStack as IpStack) ? stored.ipStack as IpStack
    : typeof stored.ipv6 === "boolean" ? stored.ipv6 ? "auto" : "ipv4" : base.ipStack;
  return merged;
}

/** Below 1024 the phones' apps may not listen. */
export const sharePorts = [1024, 65535] as const;
export const validSharePort = (port: number) => Number.isInteger(port) && port >= sharePorts[0] && port <= sharePorts[1];
export const sharePortFrom = (text: string) => /^\d+$/.test(text.trim()) && validSharePort(Number(text)) ? Number(text) : null;

const bytes = (text: string) => [...text].reduce((sum, letter) => {
  const code = letter.codePointAt(0)!;
  return sum + (code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4);
}, 0);
/** Whether a client can send this user or password: a colon ends the user in HTTP, and SOCKS5 has room for 255 bytes. */
export const validLogin = (field: "user" | "password", text: string) =>
  !/[\u0000-\u001f\u007f-\u009f]/.test(text) && !(field === "user" && text.includes(":")) && bytes(text) <= 255;
export function loginFrom(field: "user" | "password", text: string): string | null {
  const login = field === "user" ? text.trim() : text;
  return validLogin(field, login) ? login : null;
}
/** Nothing is shared while the login has a problem. */
export function loginProblem({ user, password }: Pick<ProxySettings, "user" | "password">): "incomplete" | "invalid" | null {
  if (!validLogin("user", user) || !validLogin("password", password)) return "invalid";
  return !user === !password ? null : "incomplete";
}

export type VpnProfile = "installed" | "installing" | "missing";
type TileResult = "added" | "present" | "dismissed" | "failed" | "unsupported";

const secretKeys = { share: "tunnel.proxy.password", front: "tunnel.front.password" } as const;
type RefusedPart = keyof typeof secretKeys | "profile";
const withoutSecrets = (value: TunnelSettings): TunnelSettings =>
  ({ ...value, proxy: { ...value.proxy, password: "", front: { ...value.proxy.front, password: "" } } });

export function createTunnel() {
  const value = signal(copy(tunnelDefaults));
  const refusal = signal<{ part: RefusedPart; text: string } | null>(null);
  const unreadable = signal(false);
  const secrets = secretKeeper(() => ({ [secretKeys.share]: value().proxy.password, [secretKeys.front]: value().proxy.front.password }),
    (key, password, error) => {
      refusal.set({ part: key === secretKeys.share ? "share" : "front", text: errorText(error) });
      value.update(item => ({ ...item, proxy: key === secretKeys.share ? { ...item.proxy, password } : { ...item.proxy, front: { ...item.proxy.front, password } } }));
    });
  keepInSettings("tunnelSettings", () => withoutSecrets(value()), (stored, refused) => {
    const held = value().proxy;
    const next = tunnelFrom(stored);
    // The document has no passwords: those known here stay, or they would be deleted from the credential store.
    next.proxy.password ||= held.password;
    next.proxy.front.password ||= held.front.password;
    value.set(next);
    if (refused !== undefined) {
      const changed = (left: object, right: object) => JSON.stringify(left) !== JSON.stringify(right);
      if (changed(next.proxy, held)) refusal.set({ part: changed(next.proxy.front, held.front) ? "front" : "share", text: errorText(refused) });
      return;
    }
    let missed = false;
    void secrets.read(Object.values(secretKeys), key => { missed ||= key === secretKeys.share; }).then(kept => {
      unreadable.set(missed);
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
  if (platform.os === "ios" && host.available()) host.on<{ installed: boolean }>("vpn-profile", ({ installed }) => {
    // A reinstall removes the configuration on its way: its call has the result.
    if (profile() === "installing") return;
    profile.set(installed ? "installed" : "missing");
  });
  let made = 0;
  return {
    value: () => value(),
    /** Why the last change to the shared or the front proxy was put back, or the VPN configuration was not installed. */
    refusal: (part: RefusedPart) => refusal()?.part === part ? refusal()!.text : undefined,
    forgetRefusal: () => refusal.set(null),
    /** A password was kept and can't be read, so nothing is shared. */
    unreadable: () => unreadable() && !value().proxy.password,
    async forgetPassword() {
      refusal.set(null);
      try {
        await business()?.Settings.setSecret(secretKeys.share, "");
        unreadable.set(false);
      } catch (error) { refusal.set({ part: "share", text: errorText(error) }); }
    },
    profile: () => profile(),
    tileResult: () => tileResult(),
    async reinstall() {
      refusal.set(null);
      profile.set("installing");
      if (!host.available()) { setTimeout(() => profile.set("installed"), 1200); return; }
      try {
        await host.call("vpn-reinstall", null, { timeout: 0 });
        profile.set("installed");
      } catch (error) {
        batch(() => { profile.set("missing"); refusal.set({ part: "profile", text: errorText(error) }); });
      }
    },
    allow() {
      profile.set("installing");
      if (androidHost) host.post("vpn-permission");
      else setTimeout(() => profile.set("installed"), 1200);
    },
    openSystemSettings() {
      if (host.available()) host.post("vpn-settings");
    },
    set: (patch: Partial<TunnelSettings>) => value.update(item => ({ ...item, ...patch })),
    setProxy(patch: Partial<ProxySettings>) {
      refusal.set(null);
      if (patch.password === "") unreadable.set(false);
      value.update(item => ({ ...item, proxy: { ...item.proxy, ...patch } }));
    },
    setFront(patch: Partial<FrontProxy>) {
      refusal.set(null);
      value.update(item => ({ ...item, proxy: { ...item.proxy, front: { ...item.proxy.front, ...patch } } }));
    },
    setTcp: (patch: Partial<TcpSettings>) => value.update(item => ({ ...item, tcp: { ...item.tcp, ...patch } })),
    setUdp: (patch: Partial<UdpSettings>) => value.update(item => ({ ...item, udp: { ...item.udp, ...patch } })),
    /** Resolves to whether the shared proxy is closed. */
    async stopSharing() {
      value.update(item => ({ ...item, proxy: { ...item.proxy, share: false } }));
      await settingsSaved();
      return !value().proxy.share;
    },
    reset() {
      refusal.set(null);
      if (value().proxy.password) unreadable.set(false);
      value.update(item => ({ ...copy(tunnelDefaults), rules: item.rules }));
    },
    putRule(index: number | null, rule: Omit<OnDemandRule, "id">) {
      value.update(item => {
        const rules = [...item.rules];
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
