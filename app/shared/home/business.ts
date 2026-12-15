import { computed, effect, lifecycle, signal } from "nsh";
import type * as Api from "../api/types";
import type { Node, Region } from "../fixtures/home";
import { mapPoint } from "../geo";
import { business, codeOf, errorText, size, watched } from "../live";
import { say, shown } from "../strings/feedback";
import { latencyStore } from "../state/latency";

// The home on the business layer (D141): the tunnel's state (phase, mode, traffic, its last error)
// and the policy groups from the next configuration or the running kernel (D156).

export type Phase = "off" | "connecting" | "on" | "disconnecting" | "failed";
export type Mode = "smart" | "global" | "direct";

/** A region a group can use: its nodes there, and the member group that stands for it, if any. */
export interface LiveRegion {
  region: Region; nodes: Node[];
  /** The group's member that picks among this region's nodes on its own (a plan's region group, or a
   * subscription's): choosing the region chooses it, and the kernel keeps it on the fastest (D40). */
  via: string | null;
  /** Whether the nodes are the group's own members, each a choice; a region group's are only shown. */
  own: boolean;
}

/** A policy group of the running kernel: what it uses now (`node`, the node it resolves to through
 * nested groups), and what it can use, by region and otherwise (groups, DIRECT, REJECT). */
export interface LiveGroup {
  name: string; kind: string; now: string; selectable: boolean;
  /** Its automatic member (URLTest, Fallback, LoadBalance), offered first. */ auto: string | null;
  regions: LiveRegion[];
  others: string[];
  node: Node | null;
}
/** Groups that pick their node themselves. */
const automatic = new Set(["URLTest", "Fallback", "LoadBalance"]);

/** The traffic the home and the iPad show, as text. */
export interface TrafficView {
  elapsed: string; down: string; up: string; total: string; received: string; sent: string;
  samples: { down: number; up: number }[];
}

const toMode = { rule: "smart", global: "global", direct: "direct" } as const satisfies Record<Api.Mode, Mode>;
const fromMode = { smart: "rule", global: "global", direct: "direct" } as const satisfies Record<Mode, Api.Mode>;

const idle: Api.TunnelState = {
  phase: "idle", mode: "rule", startedAtMs: 0, tunEnabled: false, systemProxyEnabled: false, takeover: "none",
  canTakeOver: false, coreAvailable: false, traffic: { up: 0, down: 0, upTotal: 0, downTotal: 0 },
  history: { up: [], down: [] }, lastError: null,
};
/** Phases where the tunnel stopped on its own and says why. */
const stopped = new Set<Api.Phase>(["recoveryFailed", "needsApproval", "needsReboot", "otherUser"]);
const other: readonly [string, string] = ["其他地区", "Other"];

const clock = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(Math.floor(seconds / 3600))}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
};

export function createBusinessHome() {
  const tunnel = watched(api => api.Tunnel.state(), idle);
  const panel = watched(api => api.Home.panel(), { source: "configuration", mode: "rule", groups: [] } satisfies Api.HomePanel);
  // The regions' names follow the language: read again when it changes.
  const info = computed(() => { shown(); return business()?.Home.regions() ?? []; });

  // One object per region, so a region stays itself while the groups change (lists key on it).
  const known = new Map<string, Region>();
  function regionOf(code: string): Region {
    let region = known.get(code);
    if (!region) {
      const place = info().find(item => item.code === code);
      region = {
        get name() { return info().find(item => item.code === code)?.name ?? say(other); },
        index: known.size, code, point: place ? mapPoint(place.lon, place.lat) : [], landIndex: null,
      };
      known.set(code, region);
    }
    return region;
  }

  const groups = computed<LiveGroup[]>(() => {
    const raw = panel().groups;
    const views = raw.map(group => {
      const regions = group.regions.map(row => {
        const region = regionOf(row.code);
        const nodes = row.nodes.map(item => ({ region, name: item.name, protocol: item.kind, latency: item.delayMs ?? null }));
        return { region, nodes, via: null as string | null, own: true };
      });
      return { name: group.name, kind: group.kind, now: group.now, selectable: group.selectable, auto: group.autoMember ?? null,
        others: group.others, regions, node: null as Node | null };
    });
    // What each group uses in the end: its choice, followed through the groups it names.
    for (const view of views) {
      let at: typeof view | undefined = view;
      for (let hop = 0; at && hop < 8; hop++) {
        const now: string = at.now;
        const found = at.regions.flatMap(row => row.nodes).find(item => item.name === now);
        if (found) { view.node = found; break; }
        at = views.find(item => item.name === now);
      }
    }
    // A member that picks among the nodes of one region on its own stands for that region (D40): a plan's
    // region groups (节点选择 holds them, not nodes) and a subscription's read and choose as regions.
    const regionIn = (name: string) => {
      const member = views.find(item => item.name === name);
      return member && automatic.has(member.kind) && member.regions.length === 1 && member.others.length === 0 ? member.regions[0] : null;
    };
    const order = (region: Region) => { const at = info().findIndex(item => item.code === region.code); return at < 0 ? Infinity : at; };
    for (const view of views) {
      const standing = view.others.filter(name => name !== view.auto && regionIn(name));
      for (const name of standing) {
        const row = regionIn(name)!;
        const mine = view.regions.find(item => item.region === row.region);
        if (mine?.via) continue;
        if (mine) mine.via = name;
        else view.regions.push({ region: row.region, nodes: row.nodes, via: name, own: false });
        view.others = view.others.filter(other => other !== name);
      }
      if (standing.length) view.regions.sort((a, b) => order(a.region) - order(b.region));
    }
    return views;
  });
  /** Every node the groups can use, each once, in region order. */
  const nodes = computed(() => {
    const seen = new Map<string, Node>();
    for (const group of groups()) for (const row of group.regions) for (const item of row.nodes) if (!seen.has(item.name)) seen.set(item.name, item);
    return [...seen.values()];
  });
  const regions = computed(() => {
    const list: Region[] = [];
    for (const item of nodes()) if (!list.includes(item.region)) list.push(item.region);
    return list;
  });

  // The mode chosen here shows at once; the tunnel's own takes over when it has caught up.
  const tunnelPhase = computed(() => tunnel().phase);
  const tunnelMode = computed(() => tunnel().mode);
  const chosenMode = signal<Mode | null>(null);
  effect(() => { if (chosenMode() && fromMode[chosenMode()!] === tunnelMode()) chosenMode.set(null); });
  const mode = computed(() => chosenMode() ?? toMode[tunnelMode()]);

  // A press shows at once (connecting, disconnecting) until the tunnel moves; a refusal stays on
  // the home as the reason it failed, until the next press.
  const intent = signal<"connect" | "disconnect" | null>(null);
  const failure = signal<unknown>(null);
  effect(() => {
    const now = tunnelPhase();
    const wanted = intent();
    if (wanted === "connect" && (now === "connected" || stopped.has(now))) intent.set(null);
    if (wanted === "disconnect" && (now === "idle" || now === "unavailable")) intent.set(null);
  });
  const phase = computed<Phase>(() => {
    const now = tunnelPhase();
    if (intent() === "connect") return now === "connected" ? "on" : "connecting";
    if (intent() === "disconnect") return "disconnecting";
    if (now === "connected") return "on";
    if (now === "connecting" || now === "recovering") return "connecting";
    if (now === "disconnecting") return "disconnecting";
    if (failure() !== null || stopped.has(now)) return "failed";
    return "off";
  });
  /** Why the tunnel isn't up, as the user reads it: the call's refusal, or the tunnel's last error
   * (for a refused configuration, the kernel's words with the node or option). */
  const problem = computed(() => {
    if (phase() !== "failed") return null;
    const last = tunnel().lastError;
    const refused = failure();
    if (refused !== null) return errorText(last && last.code === codeOf(refused) ? last : refused);
    return last ? errorText(last) : errorText(tunnelPhase());
  });

  async function run(wanted: "connect" | "disconnect", call: () => Promise<void>) {
    failure.set(null);
    refusal.set(null);
    intent.set(wanted);
    try { await call(); }
    catch (error) {
      intent.set(null);
      if (wanted === "connect") failure.set(error);
    }
  }
  function activate() {
    const api = business();
    if (!api || phase() === "disconnecting") return;
    if (phase() === "on" || phase() === "connecting") void run("disconnect", () => api.Tunnel.disconnect());
    else void run("connect", () => api.Tunnel.connect());
  }
  // A refused mode change isn't a failed connection: the switch goes back and the status says why,
  // for a few seconds.
  const refusal = signal<unknown>(null);
  let refusalTimer: ReturnType<typeof setTimeout> | undefined;
  function setMode(next: Mode) {
    const api = business();
    if (!api) return;
    chosenMode.set(next);
    refusal.set(null);
    api.Tunnel.setMode(fromMode[next]).catch(error => {
      chosenMode.set(null);
      refusal.set(error);
      clearTimeout(refusalTimer);
      refusalTimer = setTimeout(() => refusal.set(null), 6000);
    });
  }
  /** Why the last change was refused (a mode), while it is shown. */
  const notice = computed(() => refusal() === null ? null : errorText(refusal()));

  const testing = signal(false);
  /** How the last delay test measured: offline it dials the servers over TCP (D156). */
  const lastTest = signal<Api.DelayResult | null>(null);
  async function testDelays(group?: string) {
    const api = business();
    if (!api || testing()) return;
    testing.set(true);
    try {
      const result = await api.Home.testDelays(group ?? null, latencyStore.value());
      lastTest.set(result);
      return result;
    }
    catch (error) { console.error(`delay test: ${codeOf(error)}`); }
    finally { testing.set(false); }
  }
  // What each group is being switched to, so a choice isn't sent twice while the panel catches up.
  const switching = new Map<string, string>();
  async function select(group: string, proxy: string) {
    switching.set(group, proxy);
    try { await business()?.Home.selectProxy(group, proxy); }
    finally { if (switching.get(group) === proxy) switching.delete(group); }
  }

  // A region chosen where the kernel has no group for it (D40): the app chooses its fastest node, and
  // again when another becomes the fastest, while it runs. Choosing anything else in the group ends it.
  const picks = signal<Record<string, string>>({});
  const release = (group: string) => {
    if (picks()[group] !== undefined) picks.update(({ [group]: _, ...rest }) => rest);
  };
  const fastestIn = (row: LiveRegion) => row.nodes.reduce<Node | null>((found, item) =>
    item.latency !== null && (found?.latency == null || item.latency < found.latency) ? item : found, null) ?? row.nodes[0] ?? null;
  effect(() => {
    for (const [name, code] of Object.entries(picks())) {
      const group = groups().find(item => item.name === name);
      const row = group?.regions.find(item => item.region.code === code);
      const fastest = row && fastestIn(row);
      if (group?.selectable && fastest && fastest.name !== group.now && switching.get(name) !== fastest.name) {
        void select(name, fastest.name).catch(() => release(name));
      }
    }
  });
  const forgetRegionPicks = () => { if (Object.keys(picks()).length) picks.set({}); };
  /** Chooses `proxy` in the kernel's group `group`, ending a region chosen there. */
  async function selectIn(group: string, proxy: string) {
    release(group);
    await select(group, proxy);
  }
  /** Chooses a region in a group (D40): its region group, or its fastest node, kept fastest. */
  async function chooseRegion(group: LiveGroup, row: LiveRegion) {
    if (row.via) return selectIn(group.name, row.via);
    const fastest = fastestIn(row);
    if (!fastest) return;
    picks.update(previous => ({ ...previous, [group.name]: row.region.code }));
    try { if (fastest.name !== group.now) await select(group.name, fastest.name); }
    catch (error) { release(group.name); throw error; }
  }
  /** Whether a group uses a region as a region (its region group, or its fastest node kept). */
  const regionChosen = (group: LiveGroup, row: LiveRegion) => row.via !== null ? group.now === row.via : picks()[group.name] === row.region.code;
  /** The regions the groups in use use as regions, for the map's labels (D40). */
  const regionsChosen = (only?: string) => groups().filter(group => only === undefined || group.name === only)
    .flatMap(group => group.regions.filter(row => regionChosen(group, row)).map(row => row.region));

  // The connected time counts each second on its own: the tunnel's state changes only when its traffic
  // or phase does (and not at all while the app is in the background).
  const second = signal(0);
  effect(() => {
    if (tunnelPhase() !== "connected" || lifecycle() === "background") return;
    const timer = setInterval(() => second.set(Date.now()), 1000);
    return () => clearInterval(timer);
  });
  const traffic = computed<TrafficView>(() => {
    second();
    const state = tunnel();
    const rate = (value: number) => business()?.I18n.format.rate(value) ?? `${size(value)}/s`;
    const megabytes = (value: number) => value / 1048576;
    return {
      elapsed: clock(state.startedAtMs ? Date.now() - state.startedAtMs : 0),
      down: rate(state.traffic.down), up: rate(state.traffic.up),
      total: size(state.traffic.upTotal + state.traffic.downTotal),
      received: size(state.traffic.downTotal), sent: size(state.traffic.upTotal),
      samples: state.history.down.map((down, index) => ({ down: megabytes(down), up: megabytes(state.history.up[index] ?? 0) })),
    };
  });

  /** Where the groups come from: the next connection's configuration, or the running kernel (D156). */
  const source = () => panel().source;
  return { tunnel, tunnelPhase, groups, nodes, regions, mode, setMode, phase, problem, notice, activate, testing, testDelays, lastTest, selectIn,
    chooseRegion, regionChosen, regionsChosen, forgetRegionPicks, traffic, source };
}

export type BusinessHome = ReturnType<typeof createBusinessHome>;

let shared: BusinessHome | undefined;
/** The one business home of the app, made where the home state is first made (module level). */
export const businessHome = () => shared ??= createBusinessHome();
