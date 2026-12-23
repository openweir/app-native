import { computed, effect, lifecycle, signal, untracked } from "nsh";
import type * as Api from "../api/types";
import type { Node, Region } from "../fixtures/home";
import { quickest } from "./latency";
import { mapPoint } from "../geo";
import { business, codeOf, errorText, size, watched } from "../live";
import { exitPlace } from "../state/place";
import { longRate } from "../traffic";
import { say, shown } from "../strings/feedback";

export type Phase = "off" | "connecting" | "on" | "disconnecting" | "failed";
export type Mode = "smart" | "global" | "direct";

export interface LiveRegion {
  region: Region; nodes: Node[];
  via: string | null;
  own: boolean;
}

export interface LiveGroup {
  name: string; kind: string; now: string; selectable: boolean;
  regions: LiveRegion[];
  others: string[];
  /** The WARP exit as a member of its own: never among the nodes, so nothing picks it by itself. */
  warp: { node: Node; available: boolean } | null;
  node: Node | null;
  follow: string | null;
}

type Pick = { member: string } | { region: string; member: string | null };
export const automatic = new Set(["URLTest", "Fallback", "LoadBalance"]);
export const OTHER_REGION = "ZZ";
const GLOBAL = "GLOBAL";

export interface TrafficView {
  elapsed: string; down: string; up: string; total: string; received: string; sent: string;
  bytesPerSecond: { down: number; up: number };
  samples: { down: number; up: number }[];
}

const toMode = { rule: "smart", global: "global", direct: "direct" } as const satisfies Record<Api.Mode, Mode>;
const fromMode = { smart: "rule", global: "global", direct: "direct" } as const satisfies Record<Mode, Api.Mode>;

const idle: Api.TunnelState = {
  phase: "idle", mode: "rule", startedAtMs: 0, tunEnabled: false, systemProxyEnabled: false, takeover: "none",
  canTakeOver: false, coreAvailable: false, traffic: { up: 0, down: 0, upTotal: 0, downTotal: 0 },
  history: { up: [], down: [] }, lastError: null,
};
const stopped = new Set<Api.Phase>(["recoveryFailed", "needsApproval", "needsReboot", "otherUser"]);
const other: readonly [string, string] = ["其他", "Other"];

const clock = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(Math.floor(seconds / 3600))}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
};

export function createBusinessHome() {
  const tunnel = watched(api => api.Tunnel.state(), idle);
  const panel = watched(api => api.Home.panel(), { source: "configuration", mode: "rule", groups: [] } satisfies Api.HomePanel);
  const info = computed(() => { shown(); return business()?.Home.regions() ?? []; });

  const known = new Map<string, Region>();
  function regionOf(code: string): Region {
    let region = known.get(code);
    if (!region) {
      let land: number[] = [];
      region = {
        get name() { return info().find(item => item.code === code)?.name ?? say(other); },
        get point() {
          if (!land.length) {
            const place = info().find(item => item.code === code);
            if (place) land = mapPoint(place.lon, place.lat);
          }
          return cityOf(code) ?? land;
        },
        index: known.size, code,
      };
      known.set(code, region);
    }
    return region;
  }
  function cityOf(code: string): number[] | null {
    for (const group of groups()) {
      if (group.node?.region.code !== code) continue;
      const exit = exitPlace(group.node.name);
      if (exit?.country === code && exit.latitude != null && exit.longitude != null) return mapPoint(exit.longitude, exit.latitude);
    }
    return null;
  }

  const choosing = signal<Record<string, Pick>>({});
  const groups = computed<LiveGroup[]>(() => {
    const raw = panel().groups;
    const pending = choosing();
    const views = raw.map(group => {
      const regions = group.regions.map(row => {
        const region = regionOf(row.code);
        const nodes = row.nodes.map(item => ({ region, name: item.name, protocol: item.kind, latency: item.delayMs == null ? undefined : item.delayMs > 0 ? item.delayMs : null, testedAt: item.testedAt ?? null }));
        return { region, nodes, via: null as string | null, own: true };
      });
      const others = group.autoMember ? [group.autoMember, ...group.others] : group.others;
      const exit = group.warp;
      const warp = exit ? { available: exit.available, node: { region: regionOf(exitPlace(exit.name)?.country ?? OTHER_REGION), name: exit.name, protocol: "WARP",
        latency: exit.delayMs == null ? undefined : exit.delayMs > 0 ? exit.delayMs : null } } : null;
      const pick = pending[group.name];
      return { name: group.name, kind: group.kind, now: pick?.member ?? group.now, selectable: group.selectable,
        others, regions, warp, node: null as Node | null, follow: pick ? "region" in pick ? pick.region : null : group.follow ?? null };
    });
    for (const view of views) {
      let at: typeof view | undefined = view;
      for (let hop = 0; at && hop < 8; hop++) {
        const now: string = at.now;
        const found = at.warp?.node.name === now ? at.warp.node : at.regions.flatMap(row => row.nodes).find(item => item.name === now);
        if (found) { view.node = found; break; }
        at = views.find(item => item.name === now);
      }
    }
    const regionIn = (name: string) => {
      const member = views.find(item => item.name === name);
      return member && automatic.has(member.kind) && member.regions.length === 1 && member.others.length === 0 ? member.regions[0] : null;
    };
    for (const view of views) {
      const standing = view.others.filter(name => regionIn(name));
      for (const name of standing) {
        const row = regionIn(name)!;
        const mine = view.regions.find(item => item.region === row.region);
        if (mine?.via) continue;
        if (mine) mine.via = name;
        else view.regions.push({ region: row.region, nodes: row.nodes, via: name, own: false });
        view.others = view.others.filter(other => other !== name);
      }
      if (standing.length) view.regions.sort((a, b) => Number(a.region.code === OTHER_REGION) - Number(b.region.code === OTHER_REGION));
    }
    return views;
  });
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

  const tunnelPhase = computed(() => tunnel().phase);
  const tunnelMode = computed(() => tunnel().mode);
  const chosenMode = signal<Mode | null>(null);
  effect(() => { if (chosenMode() && fromMode[chosenMode()!] === tunnelMode()) chosenMode.set(null); });
  const mode = computed(() => chosenMode() ?? toMode[tunnelMode()]);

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
  const refusal = signal<unknown>(null);
  let refusalTimer: ReturnType<typeof setTimeout> | undefined;
  const settleGlobal = signal(false);
  function setMode(next: Mode) {
    const api = business();
    if (!api) return;
    chosenMode.set(next);
    settleGlobal.set(next === "global");
    refusal.set(null);
    api.Tunnel.setMode(fromMode[next]).catch(error => {
      chosenMode.set(null);
      settleGlobal.set(false);
      refusal.set(error);
      clearTimeout(refusalTimer);
      refusalTimer = setTimeout(() => refusal.set(null), 6000);
    });
  }
  const notice = computed(() => refusal() === null ? null : errorText(refusal()));

  const testing = signal(false);
  const lastTest = signal<Api.DelayResult | null>(null);
  const delayProgress = watched(async api => api.Home.delayProgress(), { done: 0, total: 0 } satisfies Api.DelayProgress);
  const testedAt = new Map<string, number>();
  const keptTimes = computed(() => new Map(panel().groups.flatMap(group => group.regions.flatMap(row => row.nodes.map(node => [node.name, node.testedAt ?? 0] as const)))));
  const stale = (name: string) => Date.now() - Math.max(testedAt.get(name) ?? 0, keptTimes().get(name) ?? 0) > 5 * 60_000;
  const minute = signal(0);
  effect(() => {
    if (lifecycle() === "background") return;
    minute.set(Date.now());
    const timer = setInterval(() => minute.set(Date.now()), 60_000);
    return () => clearInterval(timer);
  });
  /** Whole minutes since the latest delay test the business layer keeps, none before the first. */
  const testedMinutes = () => {
    minute();
    let at = 0;
    for (const value of keptTimes().values()) at = Math.max(at, value);
    return at ? Math.max(0, Math.floor((Date.now() - at) / 60_000)) : null;
  };
  const tested = (names: string[]) => { const at = Date.now(); for (const name of names) testedAt.set(name, at); };
  async function testDelays(group?: string) {
    const api = business();
    if (!api || testing()) return;
    testing.set(true);
    try {
      const result = await api.Home.testDelays(group ?? null);
      lastTest.set(result);
      tested(groups().filter(item => group === undefined || item.name === group).flatMap(item => item.regions.flatMap(row => row.nodes.map(node => node.name))));
      return result;
    }
    catch (error) { console.error(`delay test: ${codeOf(error)}`); }
    finally { testing.set(false); }
  }
  const probing = signal<ReadonlySet<string>>(new Set());
  async function testNames(list: string[]) {
    const api = business();
    const names = list.filter(name => !probing().has(name));
    if (!api || testing() || !names.length) return;
    probing.update(previous => new Set([...previous, ...names]));
    try { await api.Home.testNodes(names); }
    catch (error) { console.error(`node test: ${codeOf(error)}`); }
    finally {
      tested(names);
      probing.update(previous => new Set([...previous].filter(name => !names.includes(name))));
    }
  }
  async function testRegion(row: LiveRegion) {
    if (mode() === "direct") return;
    await testNames(row.nodes.map(node => node.name).filter(stale));
  }
  const measuring = (name: string) => testing() || probing().has(name);

  const settle = (group: string, pick: Pick) => {
    if (choosing()[group] === pick) choosing.update(({ [group]: _, ...rest }) => rest);
  };
  effect(() => {
    const pending = choosing();
    for (const [name, pick] of Object.entries(pending)) {
      const group = panel().groups.find(item => item.name === name);
      const done = !group ? true : "region" in pick
        ? group.follow === pick.region || !group.regions.some(row => row.code === pick.region)
        : group.follow == null && group.now === pick.member || !(group.autoMember === pick.member || group.warp?.name === pick.member || group.others.includes(pick.member)
          || group.regions.some(row => row.nodes.some(item => item.name === pick.member)));
      if (done) untracked(() => settle(name, pick));
    }
  });
  async function pickFor(group: string, pick: Pick, call: () => Promise<void> | undefined) {
    choosing.update(previous => ({ ...previous, [group]: pick }));
    try { await call(); }
    catch (error) { settle(group, pick); throw error; }
  }
  const select = (group: string, proxy: string) => pickFor(group, { member: proxy }, () => business()?.Home.selectProxy(group, proxy));
  const fastestOf = (members: Node[]) => quickest(members) ?? members.find(item => item.latency !== null) ?? members[0] ?? null;
  async function chooseRegion(group: LiveGroup, row: LiveRegion) {
    if (row.via) return select(group.name, row.via);
    const code = row.region.code;
    await pickFor(group.name, { region: code, member: fastestOf(row.nodes)?.name ?? null }, () => business()?.Home.chooseRegion(group.name, code));
  }

  const globalGroup = () => groups().find(item => item.name === GLOBAL);
  const globalNodes = () => (globalGroup()?.regions ?? []).filter(row => row.own).flatMap(row => row.nodes);
  const regionGroups = computed(() => new Set(groups().flatMap(group => group.regions.flatMap(row => row.via ? [row.via] : []))));
  const regionGroup = (name: string) => regionGroups().has(name);
  const regionShaped = (group: LiveGroup) => automatic.has(group.kind) && group.regions.length === 1 && group.regions[0].own && group.others.length === 0;
  const listedGroups = computed(() => groups().filter(group => !regionGroups().has(group.name) && !regionShaped(group)));
  const globalAuto = () => globalGroup()?.others.find(name => automatic.has(groups().find(item => item.name === name)?.kind ?? "") && !regionGroup(name)) ?? null;
  const onGroup = (group: LiveGroup) => groups().some(item => item.name === group.now) || group.regions.some(row => row.via === group.now);
  const unsettled = (group: LiveGroup) => group.selectable && !group.node && !onGroup(group);
  async function chooseFastestGlobal() {
    if (!quickest(globalNodes())) await testDelays(GLOBAL);
    const group = globalGroup();
    const fastest = fastestOf(globalNodes());
    if (mode() !== "global" || !group || !unsettled(group) || !fastest) return;
    await select(GLOBAL, fastest.name).catch(error => console.error(`global node: ${codeOf(error)}`));
  }
  effect(() => {
    if (!settleGlobal() || mode() !== "global" || testing()) return;
    const group = globalGroup();
    if (!group) return;
    settleGlobal.set(false);
    if (unsettled(group)) untracked(() => void chooseFastestGlobal());
  });
  const regionChosen = (group: LiveGroup, row: LiveRegion) => row.via !== null ? group.now === row.via : group.follow === row.region.code;
  const loneChosen = (group: LiveGroup, row: LiveRegion) => regionChosen(group, row) || row.own && group.follow == null && group.now === row.nodes[0]?.name;
  const chooseLone = (group: LiveGroup, row: LiveRegion) => row.own ? select(group.name, row.nodes[0].name) : chooseRegion(group, row);
  const regionsChosen = (only?: string) => groups().filter(group => only === undefined || group.name === only)
    .flatMap(group => group.regions.filter(row => regionChosen(group, row)).map(row => row.region));

  const second = signal(0);
  effect(() => {
    if (tunnelPhase() !== "connected" || lifecycle() === "background") return;
    const timer = setInterval(() => second.set(Date.now()), 1000);
    return () => clearInterval(timer);
  });
  const traffic = computed<TrafficView>(() => {
    second();
    const state = tunnel();
    const megabytes = (value: number) => value / 1048576;
    return {
      elapsed: clock(state.startedAtMs ? Date.now() - state.startedAtMs : 0),
      down: longRate(state.traffic.down), up: longRate(state.traffic.up), bytesPerSecond: { down: state.traffic.down, up: state.traffic.up },
      total: size(state.traffic.upTotal + state.traffic.downTotal),
      received: size(state.traffic.downTotal), sent: size(state.traffic.upTotal),
      samples: state.history.down.map((down, index) => ({ down: megabytes(down), up: megabytes(state.history.up[index] ?? 0) })),
    };
  });

  const source = () => panel().source;
  return { tunnel, tunnelPhase, groups, nodes, regions, mode, setMode, phase, problem, notice, activate, testing, testDelays, delayProgress, lastTest,
    selectIn: select, chooseRegion, regionChosen, chooseLone, loneChosen, regionsChosen, traffic, source, regionOf, globalAuto, listedGroups, testRegion, testNames, measuring,
    testedMinutes };
}

export type BusinessHome = ReturnType<typeof createBusinessHome>;

let shared: BusinessHome | undefined;
export const businessHome = () => shared ??= createBusinessHome();
