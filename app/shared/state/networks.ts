import { effect, host, lifecycle, platform, signal, untracked } from "nsh";
import { business, codeOf, keepInSettings, secretKeeper, settingsSaved, whenLive } from "../live";
import type { MeshNetwork, NetworksModule } from "../api/types";
import { businessHome } from "../home/business";
import { samples } from "../samples";

export type NetworkKind = "tailscale" | "zerotier" | "easytier";
export const networkLabels: Record<NetworkKind, string> = { tailscale: "Tailscale", zerotier: "ZeroTier", easytier: "EasyTier" };
export type NetworkStatus = "online" | "waiting" | "connecting" | "off";

export interface TailscaleOptions {
  lowPower: boolean;
  exitNode: string;
  alwaysDerp: boolean;
  acceptRoutes: boolean;
}
export const tailscaleDefaults: TailscaleOptions = { lowPower: true, exitNode: "", alwaysDerp: false, acceptRoutes: true };

export interface Network {
  id: string; kind: NetworkKind; name: string;
  device: string;
  login: "browser" | "key";
  secret: string;
  control: string;
  network: string;
  peers: string;
  via: string;
  enabled: boolean;
  tailscale: TailscaleOptions;
  status: NetworkStatus;
  address?: string; devices?: number;
}
export type NetworkDraft = Omit<Network, "id" | "enabled" | "status" | "address" | "devices">;
export interface DroppedNode { kind: NetworkKind; name: string }

export type WarpProtocol = "masque-h2" | "masque-h3" | "wireguard";
/** The account's own protocol differs from the one chosen until that one is registered. */
export interface Warp { enabled: boolean; via: string; protocol: WarpProtocol; registered?: { date: string; device: string; protocol?: WarpProtocol } }
export type GateAssign = "site" | "rotate";
export interface VpnGate {
  enabled: boolean; via: string; count: number; countries: string[]; assign: GateAssign;
  servers: { name: string; country: string; latency: number }[];
}

export const supports = {
  network: (kind: NetworkKind) => platform.os !== "ios" || kind === "tailscale",
  gate: () => platform.os !== "ios",
};

export const exitTargets = { warp: "egress:warp", gate: "egress:vpngate" } as const;
export const meshTarget = (id: string) => `mesh:${id}`;
export const gateCountries = ["JP", "KR", "US", "TH"];

export function blankNetwork(kind: NetworkKind, device: string): NetworkDraft {
  return { kind, name: "", device, login: "key", secret: "", control: "", network: "", peers: "", via: "DIRECT", tailscale: { ...tailscaleDefaults } };
}

export function networkProblems(draft: NetworkDraft, taken: (name: string) => boolean) {
  const list: Partial<Record<"name" | "device" | "secret" | "control" | "network" | "peers", "nameRequired" | "nameTaken" | "deviceRequired"
    | "keyRequired" | "controlInvalid" | "networkIdInvalid" | "networkNameRequired" | "secretRequired" | "peersRequired">> = {};
  if (!draft.name.trim()) list.name = "nameRequired";
  else if (taken(draft.name.trim())) list.name = "nameTaken";
  if (!draft.device.trim()) list.device = "deviceRequired";
  if (draft.kind === "tailscale") {
    if (draft.login === "key" && !draft.secret.trim()) list.secret = "keyRequired";
    if (draft.control.trim() && !/^https:\/\/[^\s/]+/.test(draft.control.trim())) list.control = "controlInvalid";
  }
  if (draft.kind === "zerotier" && !/^[0-9a-f]{16}$/i.test(draft.network.trim())) list.network = "networkIdInvalid";
  if (draft.kind === "easytier") {
    if (!draft.network.trim()) list.network = "networkNameRequired";
    if (!draft.secret.trim()) list.secret = "secretRequired";
    if (!draft.peers.split(",").some(peer => /^(tcp|udp|ws|wss|quic):\/\/\S+:\d+$/.test(peer.trim()))) list.peers = "peersRequired";
  }
  return list;
}

function clean(draft: NetworkDraft): NetworkDraft {
  return { kind: draft.kind, name: draft.name.trim(), device: draft.device.trim(), login: draft.login, secret: draft.secret.trim(), control: draft.control.trim(),
    network: draft.kind === "zerotier" ? draft.network.trim().toLowerCase() : draft.network.trim(), peers: draft.peers.trim(), via: draft.via,
    tailscale: { ...draft.tailscale, exitNode: draft.tailscale.exitNode.trim() } };
}

const sampleNetworks: Network[] = [
  { id: "home", kind: "tailscale", name: "家里", device: "macbook", login: "key", secret: "tskey-auth-k3x9", control: "", network: "", peers: "", via: "DIRECT",
    enabled: true, tailscale: { ...tailscaleDefaults }, status: "online", address: "100.101.12.4", devices: 4 },
  { id: "office", kind: "zerotier", name: "办公室", device: "macbook", login: "browser", secret: "", control: "", network: "8f2a91c3d04e5b17", peers: "",
    via: "Proxy", enabled: true, tailscale: { ...tailscaleDefaults }, status: "waiting", address: "a1c93e70b2" },
];

const serverPool: Record<string, { name: string; latency: number }[]> = {
  JP: [{ name: "vpn-jp-118", latency: 42 }, { name: "vpn-jp-204", latency: 57 }, { name: "vpn-jp-311", latency: 63 }],
  KR: [{ name: "vpn-kr-031", latency: 88 }, { name: "vpn-kr-112", latency: 94 }],
  US: [{ name: "vpn-us-405", latency: 152 }, { name: "vpn-us-077", latency: 171 }],
  TH: [{ name: "vpn-th-019", latency: 118 }],
};

function pick(countries: string[], count: number) {
  const list = countries.flatMap(country => (serverPool[country] ?? []).map(server => ({ ...server, country })));
  return list.sort((a, b) => a.latency - b.latency).slice(0, count);
}

const warpOff: Warp = { enabled: false, via: "Auto", protocol: "masque-h2" };
/** The main group's id. The clients before WARP was a member of the groups all saved "Proxy", so only the id is a choice of it. */
export const mainVia = "proxy";
const warpVia = (via: string) => ["", "Proxy", "🚀 Proxy"].includes(via) ? warpOff.via : via;

export interface WarpCheck { ip: string; country: string; city: string | null; delayMs: number | null }
const unchecked = { busy: false, result: null as WarpCheck | null, error: null as string | null };
const gateOff: VpnGate = { enabled: false, via: "Proxy", count: 5, countries: ["JP"], assign: "site", servers: [] };

// Kept before the defaults changed from three servers in two countries, and off since: it follows today's.
const gateOf = (kept: VpnGate): VpnGate => !kept.enabled && kept.count === 3 && kept.countries.join() === "JP,KR"
  ? { ...kept, count: gateOff.count, countries: gateOff.countries } : kept;

type KeptNetwork = Omit<Network, "status" | "address" | "devices">;
const kinds = Object.keys(networkLabels) as NetworkKind[];
const text = (value: unknown, fallback: string) => typeof value === "string" ? value : fallback;
function restoredNetwork(value: unknown): KeptNetwork | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  const kind = item.kind as NetworkKind;
  if (typeof item.id !== "string" || !kinds.includes(kind) || typeof item.name !== "string") return null;
  const options = item.tailscale && typeof item.tailscale === "object" ? item.tailscale as Partial<TailscaleOptions> : {};
  return { id: item.id, kind, name: item.name, device: text(item.device, ""), login: item.login === "browser" ? "browser" : "key",
    secret: text(item.secret, ""), control: text(item.control, ""), network: text(item.network, ""), peers: text(item.peers, ""),
    via: text(item.via, "DIRECT"), enabled: item.enabled === true,
    tailscale: { lowPower: typeof options.lowPower === "boolean" ? options.lowPower : tailscaleDefaults.lowPower,
      exitNode: text(options.exitNode, ""), alwaysDerp: options.alwaysDerp === true,
      acceptRoutes: typeof options.acceptRoutes === "boolean" ? options.acceptRoutes : tailscaleDefaults.acceptRoutes } };
}
function restoredDropped(value: unknown): DroppedNode[] {
  return (Array.isArray(value) ? value : []).flatMap(item => {
    const entry = item && typeof item === "object" ? item as Record<string, unknown> : {};
    return kinds.includes(entry.kind as NetworkKind) && typeof entry.name === "string" ? [{ kind: entry.kind as NetworkKind, name: entry.name }] : [];
  });
}
function restoredExit<T extends object>(off: T, value: unknown): T {
  if (!value || typeof value !== "object") return off;
  const out = { ...off } as Record<string, unknown>;
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const old = (off as Record<string, unknown>)[key];
    if (old === undefined ? key === "registered" && item && typeof item === "object" : typeof item === typeof old && Array.isArray(item) === Array.isArray(old)) out[key] = item;
  }
  return out as T;
}

export interface NetworkReport { name: string; status: NetworkStatus; address?: string; devices?: number }

function meshOf(entry: MeshNetwork, kind: string): NetworkReport {
  const status: NetworkStatus = entry.state === "online" ? "online" : entry.state === "needsLogin" || entry.state === "waiting" ? "waiting"
    : entry.state === "failed" ? "off" : "connecting";
  return { name: entry.name, status, address: kind === "zerotier" ? entry.nodeId || undefined : entry.addresses[0],
    devices: kind === "tailscale" && entry.peerCount ? entry.peerCount : undefined };
}

const home = businessHome();
const tunnelConnected = () => business() !== null && home.tunnelPhase() === "connected";

export function createNetworks() {
  const networks = signal<Network[]>(samples ? sampleNetworks : []);
  const warp = signal<Warp>(samples ? { ...warpOff, enabled: true, registered: { date: "2026-12-03", device: "4f2c91" } } : warpOff);
  const gate = signal<VpnGate>({ ...gateOff, servers: samples ? pick(["JP", "KR"], 3) : [] });
  const refreshing = signal(false);
  const restored = signal(false);
  const dropped = signal<DroppedNode[]>([]);
  const droppedShown = signal(false);
  let made = 0;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (run: () => void, ms: number) => {
    const timer = setTimeout(() => { timers.delete(timer); run(); }, ms);
    timers.add(timer);
  };
  const patch = (id: string, change: (item: Network) => Network) => networks.update(list => list.map(item => item.id === id ? change(item) : item));
  let reported: NetworkReport[] | null = null;
  const fromReport = (item: Network, list: NetworkReport[]): Network => {
    const found = item.enabled ? list.find(entry => entry.name === item.name) : undefined;
    return found ? { ...item, status: found.status, address: found.address, devices: found.devices }
      : { ...item, status: "off", address: undefined, devices: undefined };
  };
  let pollNow: () => void = () => {};
  function join(id: string) {
    if (business()) {
      patch(id, item => unreported ? fromReport(item, []) : { ...item, status: "connecting" });
      pollNow();
      return;
    }
    if (reported) { const list = reported; patch(id, item => fromReport(item, list)); return; }
    patch(id, item => ({ ...item, status: "connecting" }));
    const seed = ++made;
    later(() => patch(id, item => {
      if (!item.enabled || item.status !== "connecting") return item;
      if (item.kind === "zerotier") return { ...item, status: "waiting", address: item.address ?? (0xa1c93e70b2 + seed * 7919).toString(16).slice(-10) };
      if (item.kind === "tailscale" && item.login === "browser") return { ...item, status: "waiting" };
      return { ...item, status: "online", devices: item.kind === "tailscale" ? 1 : undefined,
        address: item.kind === "tailscale" ? `100.${64 + (seed % 60)}.${(seed * 37) % 250}.${(seed * 11) % 250 + 1}` : `10.144.0.${seed + 1}` };
    }), 1200);
  }
  function report(list: NetworkReport[]) {
    reported = list;
    const next = networks().map(item => fromReport(item, list));
    const same = next.every((item, at) => {
      const old = networks()[at];
      return old.status === item.status && old.address === item.address && old.devices === item.devices;
    });
    if (!same) networks.set(next);
  }
  let unreported = false;
  let stopped = false;
  whenLive(api => {
    const mesh = api.Networks as Partial<NetworksModule>;
    const none = () => { unreported = true; report([]); };
    if (!mesh.status) { none(); return; }
    let next: ReturnType<typeof setTimeout> | undefined;
    const schedule = (ms: number) => {
      if (stopped || unreported) return;
      if (next !== undefined) { clearTimeout(next); timers.delete(next); }
      const timer = setTimeout(() => { timers.delete(timer); next = undefined; void tick(); }, ms);
      timers.add(timer);
      next = timer;
    };
    const tick = async () => {
      if (!tunnelConnected()) report([]);
      else if (lifecycle() !== "background" && networks().some(item => item.enabled)) {
        try {
          const list = await mesh.status!();
          report(list.map(entry => meshOf(entry, networks().find(item => item.name === entry.name)?.kind ?? "")));
        } catch (error) {
          if (codeOf(error) === "unsupported_method") { none(); return; }
          console.error(`mesh: ${codeOf(error)}`);
        }
      }
      schedule(5000);
    };
    pollNow = () => schedule(0);
    void tick();
  });
  const secretOf = (id: string) => `network.${id}.secret`;
  const secrets = secretKeeper(() => Object.fromEntries(networks().map(item => [secretOf(item.id), item.secret])));
  keepInSettings("networkSettings",
    () => ({ revision: 1, networks: networks().map(({ status, address, devices, secret, ...kept }) => kept), warp: warp(), gate: gate(),
      ...droppedShown() || !dropped().length ? {} : { dropped: dropped() } }),
    stored => {
      const kept = (Array.isArray(stored.networks) ? stored.networks : []).map(restoredNetwork).filter((item): item is KeptNetwork => item !== null);
      const left = restoredDropped(stored.dropped);
      if (left.length) { dropped.set(left); droppedShown.set(false); }
      // The settings hold no secrets: one known here is kept until the credential store is read.
      const secretsHeld = new Map(networks().map(item => [item.id, item.secret]));
      networks.set(kept.map(item => ({ ...item, secret: secretsHeld.get(item.id) ?? item.secret, status: item.enabled ? "connecting" : "off" })));
      const exit = restoredExit(warpOff, stored.warp);
      warp.set({ ...exit, via: warpVia(exit.via) });
      const gateKept = restoredExit(gateOff, stored.gate);
      gate.set(stored.revision === 1 ? gateKept : gateOf(gateKept));
      restored.set(true);
      for (const item of kept) if (item.enabled) join(item.id);
      void secrets.read(kept.map(item => secretOf(item.id))).then(values => {
        networks.update(list => list.map(item => ({ ...item, secret: values[secretOf(item.id)] ?? item.secret })));
        secrets.track(values);
      });
    });
  let registration = 0;
  let accounts = 0;
  let request = 0;
  const failures = signal<{ warp: string | null; gate: string | null }>({ warp: null, gate: null });
  const failed = (exit: "warp" | "gate", code: string | null) => failures.update(old => old[exit] === code ? old : { ...old, [exit]: code });
  const registering = signal(false);
  const check = signal(unchecked);
  let checking = 0;
  const forgetCheck = () => { checking++; check.set(unchecked); };
  async function register(reset: boolean, returning = false) {
    const current = ++registration;
    const held = accounts;
    const api = business();
    const { via, protocol, enabled } = warp();
    registering.set(false);
    if (!enabled) return;
    forgetCheck();
    if (!api) {
      warp.update(old => ({ ...old, registered: { date: new Date().toISOString().slice(0, 10), device: "7c1e08", protocol } }));
      return;
    }
    registering.set(true);
    try {
      const { device, registeredAtMs } = await api.Networks.registerWarp(via, protocol, reset);
      // The account is the one in use even when a later change is already being registered.
      if (held === accounts) warp.update(old => ({ ...old, registered: { date: new Date(registeredAtMs).toISOString().slice(0, 10), device, protocol } }));
      if (current === registration && !returning) failed("warp", null);
    } catch (error) {
      if (current === registration && !returning) {
        failed("warp", codeOf(error));
        const before = warp().registered?.protocol;
        if (connected && codeOf(error) !== "not_running" && before && before !== protocol) {
          warp.update(old => ({ ...old, protocol: before }));
          void register(false, true);
        }
      }
      if (codeOf(error) !== "unsupported_method") console.error(`WARP: ${codeOf(error)}`);
    }
    finally { if (current === registration) registering.set(false); }
  }
  async function checkWarp() {
    const current = ++checking;
    const api = business();
    check.set({ ...unchecked, busy: true });
    try {
      if (!api) await new Promise(resolve => setTimeout(resolve, 800));
      await settingsSaved();
      const result = api ? await api.Networks.checkWarp() : { ip: "203.0.113.24", country: "JP", city: null, delayMs: 96 };
      if (current === checking) check.set({ ...unchecked, result });
    } catch (error) {
      if (current === checking) check.set({ ...unchecked, error: codeOf(error) });
    }
  }
  async function refresh(countries: string[], count: number) {
    if (!supports.gate()) return;
    const current = ++request;
    refreshing.set(true);
    try {
      const api = business();
      if (!api) await new Promise(resolve => setTimeout(resolve, 800));
      const servers = api ? await api.Networks.listVpnGate(gate().via, countries, count) : pick(countries, count);
      if (current === request) { gate.update(old => ({ ...old, servers })); failed("gate", null); }
    } catch (error) {
      if (current === request) failed("gate", codeOf(error));
      if (codeOf(error) !== "unsupported_method") console.error(`VPN Gate: ${codeOf(error)}`);
    }
    finally { if (current === request) refreshing.set(false); }
  }
  let connected = false;
  effect(() => {
    const online = restored() && tunnelConnected();
    if (online === connected) return;
    connected = online;
    untracked(forgetCheck);
    if (online) untracked(() => {
      if (warp().enabled) void register(false);
      if (gate().enabled) void refresh(gate().countries, gate().count);
    });
  });
  return {
    networks: () => networks(),
    find: (id: string) => networks().find(item => item.id === id),
    add(draft: NetworkDraft) {
      // Rules left over from a deleted network must not find a new one under its id.
      const id = `network-${Math.random().toString(36).slice(2, 12)}`;
      networks.update(list => [...list, { ...clean(draft), id, enabled: true, status: "connecting" }]);
      join(id);
      return id;
    },
    update(id: string, draft: NetworkDraft) {
      patch(id, item => ({ ...item, ...clean(draft) }));
      if (networks().find(item => item.id === id)?.enabled) join(id);
    },
    remove: (id: string) => networks.update(list => list.filter(item => item.id !== id)),
    setEnabled(id: string, enabled: boolean) {
      patch(id, item => ({ ...item, enabled, status: enabled ? "connecting" : "off" }));
      if (enabled) join(id);
    },
    signIn(id: string) {
      if (host.available()) host.post("network-login", { id });
      patch(id, item => ({ ...item, status: "connecting" }));
      if (business()) { if (unreported) patch(id, item => fromReport(item, [])); else pollNow(); return; }
      if (reported) return;
      const seed = ++made;
      later(() => patch(id, item => item.status !== "connecting" ? item
        : { ...item, status: "online", devices: 1, address: `100.${64 + (seed % 60)}.${(seed * 37) % 250}.${(seed * 11) % 250 + 1}` }), 1200);
    },
    report,
    resetIdentity(id: string) {
      patch(id, item => ({ ...item, secret: "", enabled: false, status: "off", address: undefined, devices: undefined }));
    },
    // WARP is chosen in the policy groups; only a rule that already goes to it still lists it.
    targets: (current?: string) => [...networks().filter(item => supports.network(item.kind)).map(item => meshTarget(item.id)),
      ...(current === exitTargets.warp ? [exitTargets.warp] : []), ...(gate().enabled && supports.gate() ? [exitTargets.gate] : [])],
    networkAt: (target: string) => networks().find(item => meshTarget(item.id) === target)?.name,
    dropped: () => dropped(),
    droppedSeen: () => droppedShown.set(true),
    warp: () => warp(),
    setWarp(next: Omit<Warp, "registered">) {
      const old = warp();
      warp.set({ ...next, registered: old.registered && { ...old.registered, protocol: old.registered.protocol ?? old.protocol } });
      forgetCheck();
      if (next.enabled && (!old.enabled || !old.registered || old.protocol !== next.protocol) && (!business() || connected)) void register(false);
      if (!next.enabled) { registration++; registering.set(false); failed("warp", null); }
    },
    resetWarp: () => register(true),
    registering: () => registering(),
    check: () => check(),
    checkWarp,
    gate: () => gate(),
    setGate(next: Omit<VpnGate, "servers">) {
      gate.set({ ...next, servers: next.enabled && !business() ? pick(next.countries, next.count) : gate().servers });
      if (next.enabled && business()) void refresh(next.countries, next.count);
      else { request++; refreshing.set(false); }
    },
    refreshing: () => refreshing(),
    refresh,
    failure: (exit: "warp" | "gate") => failures()[exit],
    online: tunnelConnected,
    legacyTailscale() {
      const first = networks().find(item => item.kind === "tailscale");
      return { enabled: !!first?.enabled, authKey: first?.login === "key" ? first.secret : "", controlUrl: first?.control ?? "", ...(first?.tailscale ?? tailscaleDefaults) };
    },
    erase() {
      registration++; accounts++; request++; refreshing.set(false); registering.set(false); forgetCheck();
      void business()?.Networks.forgetExits().catch(error => console.error(`exits: ${codeOf(error)}`));
      networks.set([]);
      dropped.set([]);
      warp.set(warpOff);
      gate.set(gateOff);
    },
    dispose: () => { stopped = true; for (const timer of timers) clearTimeout(timer); timers.clear(); },
  };
}

export const networkStore = createNetworks();
