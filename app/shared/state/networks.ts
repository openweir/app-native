import { effect, host, lifecycle, platform, signal, untracked } from "nsh";
import { business, codeOf, keepInSettings, secretKeeper, whenLive } from "../live";
import type { MeshNetwork, NetworksModule } from "../api/types";
import { businessHome } from "../home/business";
import { samples } from "../samples";

// 组网 and 链式出口 (D28, D105), one store for all five platforms: networks that reach the user's own
// devices (Tailscale, ZeroTier, EasyTier), used only as rules' targets, and exits that leave through a
// proxy node first (WARP, VPN Gate). Phones show them under 设置's tunnel entries, the desktops in
// 规则 › 策略组. Tailscale's own options (D68: low power, exit node, DERP, subnets) belong to each
// tailnet, so the phone's former 隧道 › Tailscale page is a Tailscale network here. With the samples
// their states are simulated: a network added with a key comes online, one that needs approval or a
// browser sign-in waits for it. On the business layer a network's state is the kernel's word (D164,
// D159): what `Networks.status` reports while connected, on every platform, and off where nothing
// reports (disconnected, or a phone backend without mesh status yet).

export type NetworkKind = "tailscale" | "zerotier" | "easytier";
/** Joined, waiting for the network's admin (or a browser sign-in), joining, or turned off. */
export type NetworkStatus = "online" | "waiting" | "connecting" | "off";

/** Tailscale's own options (D68), kept with each tailnet; the other kinds keep the defaults. */
export interface TailscaleOptions {
  /** Phones: after the first sync, releases its resources while idle and reconnects when needed. */ lowPower: boolean;
  /** A device of the tailnet used as the exit, or "" for tailnet traffic only. */ exitNode: string;
  /** Always through DERP relays, never a direct UDP path. */ alwaysDerp: boolean;
  /** Routes to the subnets the tailnet's devices advertise. */ acceptRoutes: boolean;
}
export const tailscaleDefaults: TailscaleOptions = { lowPower: true, exitNode: "", alwaysDerp: false, acceptRoutes: true };

export interface Network {
  id: string; kind: NetworkKind; name: string;
  /** The name this device joins as (Tailscale's and EasyTier's hostname). */ device: string;
  /** Tailscale: through the browser or with an auth key. */ login: "browser" | "key";
  /** Tailscale's auth key, EasyTier's network secret. */ secret: string;
  /** Tailscale's control server (Headscale), "" for Tailscale's own. */ control: string;
  /** ZeroTier's 16-digit network ID, EasyTier's network name. */ network: string;
  /** EasyTier's peers, comma-separated. */ peers: string;
  /** What carries it: "DIRECT", or a policy group (relays only, no direct path). */ via: string;
  /** Joined while on; off keeps its settings and sign-in without joining. */ enabled: boolean;
  tailscale: TailscaleOptions;
  status: NetworkStatus;
  /** What it says once joined: an address (ZeroTier: this device's node ID), a count of devices. */ address?: string; devices?: number;
}
/** What a network's form edits: everything but its id, whether it is on, and what joining it told. */
export type NetworkDraft = Omit<Network, "id" | "enabled" | "status" | "address" | "devices">;

export type WarpProtocol = "masque-h2" | "masque-h3" | "wireguard";
export interface Warp { enabled: boolean; via: string; protocol: WarpProtocol; registered?: { date: string; device: string } }
export type GateAssign = "site" | "rotate";
export interface VpnGate {
  enabled: boolean; via: string; count: number; countries: string[]; assign: GateAssign;
  servers: { name: string; country: string; latency: number }[];
}

/** What this platform's kernel can join and dial (D105): the iOS kernel doesn't support ZeroTier, EasyTier
 * or VPN Gate, so iOS has Tailscale and WARP; the others have all five. iOS still lists the rest, greyed. */
export const supports = {
  network: (kind: NetworkKind) => platform.os !== "ios" || kind === "tailscale",
  gate: () => platform.os !== "ios",
};

/** The chained exits as rules and groups name them (the config's proxy names). */
export const exitTargets = { warp: "WARP", gate: "VPN Gate" } as const;
/** The countries VPN Gate's volunteers serve from, in the order the forms list them. */
export const gateCountries = ["JP", "KR", "US", "TH"];

/** A new network's draft: a Tailscale network signing in with a key, direct. */
export function blankNetwork(kind: NetworkKind, device: string): NetworkDraft {
  return { kind, name: "", device, login: "key", secret: "", control: "", network: "", peers: "", via: "DIRECT", tailscale: { ...tailscaleDefaults } };
}

/** What is wrong with a network's draft, by field ("" for none): `taken` says whether a name is another network's. */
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

/** A draft as saved: trimmed, the ZeroTier ID in lower case, only the fields a form edits. */
function clean(draft: NetworkDraft): NetworkDraft {
  return { kind: draft.kind, name: draft.name.trim(), device: draft.device.trim(), login: draft.login, secret: draft.secret.trim(), control: draft.control.trim(),
    network: draft.kind === "zerotier" ? draft.network.trim().toLowerCase() : draft.network.trim(), peers: draft.peers.trim(), via: draft.via,
    tailscale: { ...draft.tailscale, exitNode: draft.tailscale.exitNode.trim() } };
}

const sampleNetworks: Network[] = [
  { id: "home", kind: "tailscale", name: "家里", device: "macbook", login: "key", secret: "tskey-auth-k3x9", control: "", network: "", peers: "", via: "DIRECT",
    enabled: true, tailscale: { ...tailscaleDefaults }, status: "online", address: "100.101.12.4", devices: 4 },
  { id: "office", kind: "zerotier", name: "办公室", device: "macbook", login: "browser", secret: "", control: "", network: "8f2a91c3d04e5b17", peers: "",
    via: "🚀 Proxy", enabled: true, tailscale: { ...tailscaleDefaults }, status: "waiting", address: "a1c93e70b2" },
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

const warpOff: Warp = { enabled: false, via: "🚀 Proxy", protocol: "masque-h2" };
const gateOff: VpnGate = { enabled: false, via: "🚀 Proxy", count: 3, countries: ["JP", "KR"], assign: "site", servers: [] };

/** What is kept of a network (D152): its settings and whether it is on, not what joining told. */
type KeptNetwork = Omit<Network, "status" | "address" | "devices">;
const kinds: NetworkKind[] = ["tailscale", "zerotier", "easytier"];
const text = (value: unknown, fallback: string) => typeof value === "string" ? value : fallback;
/** A kept network as the store holds it again, or null when it isn't one. */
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
/** A kept exit over its defaults: values of the wrong kind keep the default. */
function restoredExit<T extends object>(off: T, value: unknown): T {
  if (!value || typeof value !== "object") return off;
  const out = { ...off } as Record<string, unknown>;
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const old = (off as Record<string, unknown>)[key];
    if (old === undefined ? key === "registered" && item && typeof item === "object" : typeof item === typeof old && Array.isArray(item) === Array.isArray(old)) out[key] = item;
  }
  return out as T;
}

/** What a platform's kernel says of a network it runs (D164), matched by name. */
export interface NetworkReport { name: string; status: NetworkStatus; address?: string; devices?: number }

/** A network's report from the kernel's mesh status (D164). */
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
  let made = 0;
  let ids = 0;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (run: () => void, ms: number) => {
    const timer = setTimeout(() => { timers.delete(timer); run(); }, ms);
    timers.add(timer);
  };
  const patch = (id: string, change: (item: Network) => Network) => networks.update(list => list.map(item => item.id === id ? change(item) : item));
  // Once a platform reports what its kernel says (`report`, the desktops' GetMeshStatus), a network
  // that joins takes the last report's word instead of joining being played here.
  let reported: NetworkReport[] | null = null;
  const fromReport = (item: Network, list: NetworkReport[]): Network => {
    const found = item.enabled ? list.find(entry => entry.name === item.name) : undefined;
    return found ? { ...item, status: found.status, address: found.address, devices: found.devices }
      : { ...item, status: "off", address: undefined, devices: undefined };
  };
  /** Joins a network as the host would: online after a moment, or waiting for the network's admin
   * (ZeroTier) or for the browser sign-in (Tailscale). */
  function join(id: string) {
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
  // What the kernel says of the networks it runs (D164), read every 5 seconds while connected, on every
  // platform; disconnected, none runs. A business layer that can't say (a phone backend without mesh
  // status answers unsupported_method; the fixtures have no status) reports none, once: nothing is
  // played as joining (D159).
  let unreported = false;
  let stopped = false;
  whenLive(api => {
    // A fixture may leave the mesh calls out.
    const mesh = api.Networks as Partial<NetworksModule>;
    const none = () => { unreported = true; report([]); };
    if (!mesh.status) { none(); return; }
    const tick = async () => {
      if (!tunnelConnected()) report([]);
      else if (lifecycle() !== "background") {
        if (!networks().some(item => item.enabled)) report([]);
        else {
          try {
            const list = await mesh.status!();
            report(list.map(entry => meshOf(entry, networks().find(item => item.name === entry.name)?.kind ?? "")));
          } catch (error) {
            if (codeOf(error) === "unsupported_method") { none(); return; }
            console.error(`mesh: ${codeOf(error)}`);
          }
        }
      }
      if (!stopped) later(() => void tick(), 5000);
    };
    void tick();
  });
  // Kept in the business layer's settings (D152): the networks' settings and sign-ins, and both
  // exits. Restored networks that were on join again, as they do when turned on. Each network's
  // key or secret goes to the platform's credential store (D155); one an older document still
  // carries moves there, and a removed network's goes with it.
  const secretOf = (id: string) => `network.${id}.secret`;
  const secrets = secretKeeper(() => Object.fromEntries(networks().map(item => [secretOf(item.id), item.secret])));
  keepInSettings("networkSettings",
    () => ({ networks: networks().map(({ status, address, devices, secret, ...kept }) => kept), warp: warp(), gate: gate() }),
    stored => {
      const kept = (Array.isArray(stored.networks) ? stored.networks : []).map(restoredNetwork).filter((item): item is KeptNetwork => item !== null);
      networks.set(kept.map(item => ({ ...item, status: item.enabled ? "connecting" : "off" })));
      warp.set(restoredExit(warpOff, stored.warp));
      gate.set(restoredExit(gateOff, stored.gate));
      restored.set(true);
      for (const item of kept) if (item.enabled) join(item.id);
      void secrets.read(kept.map(item => secretOf(item.id))).then(values => {
        networks.update(list => list.map(item => ({ ...item, secret: values[secretOf(item.id)] ?? item.secret })));
        secrets.track(values);
      });
    });
  let registration = 0;
  let request = 0;
  /** Why the business layer last couldn't register WARP or list VPN Gate's servers: its error code,
   * until it next succeeds (D176). */
  const failures = signal<{ warp: string | null; gate: string | null }>({ warp: null, gate: null });
  const failed = (exit: "warp" | "gate", code: string | null) => failures.update(old => old[exit] === code ? old : { ...old, [exit]: code });
  async function register(reset: boolean) {
    const current = ++registration;
    const api = business();
    const { via, protocol, enabled } = warp();
    if (!enabled) return;
    if (!api) {
      warp.update(old => ({ ...old, registered: { date: new Date().toISOString().slice(0, 10), device: "7c1e08" } }));
      return;
    }
    try {
      const { device, registeredAtMs } = await api.Networks.registerWarp(via, protocol, reset);
      if (current === registration) warp.update(old => ({ ...old, registered: { date: new Date(registeredAtMs).toISOString().slice(0, 10), device } }));
      if (current === registration) failed("warp", null);
    } catch (error) {
      if (current === registration) failed("warp", codeOf(error));
      if (codeOf(error) !== "unsupported_method") console.error(`WARP: ${codeOf(error)}`);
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
    if (online) untracked(() => {
      if (warp().enabled) void register(false);
      if (gate().enabled) void refresh(gate().countries, gate().count);
    });
  });
  return {
    networks: () => networks(),
    find: (id: string) => networks().find(item => item.id === id),
    /** Adds a network and joins it. */
    add(draft: NetworkDraft) {
      // A new id, also among networks kept from an earlier launch.
      let id = `network-${++ids}`;
      while (networks().some(item => item.id === id)) id = `network-${++ids}`;
      networks.update(list => [...list, { ...clean(draft), id, enabled: true, status: "connecting" }]);
      join(id);
      return id;
    },
    /** Saves a network's form; one that is on joins again with it. */
    update(id: string, draft: NetworkDraft) {
      patch(id, item => ({ ...item, ...clean(draft) }));
      if (networks().find(item => item.id === id)?.enabled) join(id);
    },
    remove: (id: string) => networks.update(list => list.filter(item => item.id !== id)),
    /** Turns a network on (it joins) or off (it leaves, keeping its settings and sign-in). */
    setEnabled(id: string, enabled: boolean) {
      patch(id, item => ({ ...item, enabled, status: enabled ? "connecting" : "off" }));
      if (enabled) join(id);
    },
    /** Opens the tailnet's sign-in page (the host does; it comes back signed in). D105. */
    signIn(id: string) {
      if (host.available()) host.post("network-login", { id });
      patch(id, item => ({ ...item, status: "connecting" }));
      // The next report says how the sign-in went; with none to come it stays as it was.
      if (reported) { if (unreported) { const list = reported; patch(id, item => fromReport(item, list)); } return; }
      const seed = ++made;
      later(() => patch(id, item => item.status !== "connecting" ? item
        : { ...item, status: "online", devices: 1, address: `100.${64 + (seed % 60)}.${(seed * 37) % 250}.${(seed * 11) % 250 + 1}` }), 1200);
    },
    /** What the kernel says of the networks it runs (D164): each one it reports takes its state,
     * address and devices; one it doesn't run (or one turned off) is off. From then on the store no
     * longer plays joining itself. */
    report,
    /** Forgets this device's Tailscale identity (D68): its key goes and it is off; turned on again it joins as a new device. */
    resetIdentity(id: string) {
      patch(id, item => ({ ...item, secret: "", enabled: false, status: "off", address: undefined, devices: undefined }));
    },
    /** What rules can send traffic to besides groups: the networks, then the exits that are on (those this platform supports). */
    targets: () => [...networks().filter(item => supports.network(item.kind)).map(item => item.name),
      ...(warp().enabled ? [exitTargets.warp] : []), ...(gate().enabled && supports.gate() ? [exitTargets.gate] : [])],
    warp: () => warp(),
    setWarp(next: Omit<Warp, "registered">) {
      const old = warp();
      warp.set({ ...next, registered: old.protocol === next.protocol ? old.registered : undefined });
      if (next.enabled && (!old.enabled || !warp().registered)) void register(false);
      if (!next.enabled) registration++;
    },
    resetWarp: () => register(true),
    gate: () => gate(),
    setGate(next: Omit<VpnGate, "servers">) {
      gate.set({ ...next, servers: next.enabled && !business() ? pick(next.countries, next.count) : gate().servers });
      if (next.enabled && business()) void refresh(next.countries, next.count);
      else { request++; refreshing.set(false); }
    },
    refreshing: () => refreshing(),
    refresh,
    /** Why the business layer last couldn't register WARP or list VPN Gate's servers (its error code),
     * null once it did or before it was asked (D176). */
    failure: (exit: "warp" | "gate") => failures()[exit],
    /** Whether the tunnel is connected: WARP registers and VPN Gate lists through it (D172). */
    online: tunnelConnected,
    /** The first Tailscale network in the shape D68's tunnel settings carried it, for a host that still
     * reads it there (iOS, until it reads `network-settings`). */
    legacyTailscale() {
      const first = networks().find(item => item.kind === "tailscale");
      return { enabled: !!first?.enabled, authKey: first?.login === "key" ? first.secret : "", controlUrl: first?.control ?? "", ...(first?.tailscale ?? tailscaleDefaults) };
    },
    /** Erases everything (抹掉所有内容和设置, D74): the networks with their sign-ins, and both exits. */
    erase() {
      registration++; request++; refreshing.set(false);
      void business()?.Networks.forgetExits().catch(error => console.error(`exits: ${codeOf(error)}`));
      networks.set([]);
      warp.set(warpOff);
      gate.set(gateOff);
    },
    dispose: () => { stopped = true; for (const timer of timers) clearTimeout(timer); timers.clear(); },
  };
}

export type NetworkStore = ReturnType<typeof createNetworks>;
/** The app's one store of networks and exits (module-level: it outlives the pages that show it). */
export const networkStore = createNetworks();
