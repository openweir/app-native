import { batch, cleanup, computed, effect, signal, type Signal } from "nsh";
import { nodes, regions, traffic, type Node, type Region } from "./fixtures/home";
import { businessHome, type LiveGroup, type TrafficView } from "./home/business";
import { business } from "./live";
import type { zh } from "./zh";

export type Mode = keyof typeof zh.modes;
export type Phase = keyof typeof zh.title;
/** What Global mode sends everything through: one node, a region (its fastest node), the 自动选择 or
 * 节点选择 group, or DIRECT. */
export type GlobalVia = "node" | "region" | "auto" | "group" | "direct";

/** A region's fastest node (the first one when none has answered). */
export function fastest(region: number): Node {
  const members = nodes.filter(server => server.region.index === region);
  return [...members].filter(server => server.latency !== null).sort((a, b) => a.latency! - b.latency!)[0] ?? members[0];
}

function sameList<T>(before: T[], after: T[], same: (a: T, b: T) => boolean) {
  return before.length === after.length && before.every((item, at) => same(item, after[at]));
}

/** What stands for the node in use while the business layer's kernel lists none (not connected). */
const nobody: Node = { region: { name: "", index: -1, code: "", point: [], landIndex: null }, name: "", protocol: "", latency: null };

export function createHome() {
  const tab = signal(0);
  // On the business layer (D141) the tunnel and the running kernel decide the phase, the mode and
  // the nodes; without it, the sample session below does.
  const live = businessHome();
  const isLive = () => business() !== null;
  const samplePhase = signal<Phase>("off");
  const phase = Object.assign(() => isLive() ? live.phase() : samplePhase(), { set: samplePhase.set });
  const sampleMode = signal<Mode>("smart");
  const mode: Signal<Mode> = Object.assign(() => isLive() ? live.mode() : sampleMode(), {
    set: (next: Mode) => { if (isLive()) live.setMode(next); else sampleMode.set(next); },
    update: (change: (value: Mode) => Mode) => mode.set(change(mode())),
  });
  const selections = signal([nodes[3], nodes[0], nodes[5], nodes[7]]);
  const globalNode = signal(nodes[3]);
  const automatic = signal(false);
  const globalVia = signal<GlobalVia>("node");
  // A region chosen instead of one node (D40): each group's (smart mode), or Global mode's.
  const regionChoice = signal<(number | null)[]>([null, null, null, null]);
  const globalRegion = signal(0);
  /** The group whose choice is the node in use: GLOBAL in Global mode, otherwise the first group
   * that resolves to a node (the subscription's main choice comes first). */
  const mainGroup = computed(() => live.groups().find(group => mode() === "global" ? group.name === "GLOBAL" : group.node !== null) ?? null);
  const node = computed(() => {
    if (isLive()) return mainGroup()?.node ?? nobody;
    if (mode() === "global") {
      if (globalVia() === "auto") return nodes[0];
      if (globalVia() === "region") return fastest(globalRegion());
      if (globalVia() !== "group") return globalNode();
    }
    return automatic() ? nodes[0] : selections()[0];
  });
  /** Traffic bypasses the proxy: Direct mode, or Global mode through DIRECT. */
  const bypass = computed(() => mode() === "direct" || (mode() === "global" && globalVia() === "direct"));
  const region = signal(-1);
  const query = signal("");
  const trafficNow = (): TrafficView => isLive() ? live.traffic() : traffic;
  const current = computed(() => phase() === "on" ? trafficNow() : null);
  // Smart mode routes through every strategy group at once (decisions D20): the node each group
  // uses, in group order, and the distinct exit regions they reach.
  const groupNodes = computed(() => isLive()
    ? (mode() === "global" ? [node()] : live.groups().flatMap(group => group.node ? [group.node] : [])).filter((item, at, list) => list.indexOf(item) === at)
    : [node(), ...selections().slice(1)], { equals: (before, after) => sameList(before, after, (a, b) => a.name === b.name && a.region === b.region && a.latency === b.latency && a.protocol === b.protocol) });
  const exits = computed(() => {
    const seen: Region[] = [];
    for (const server of groupNodes()) if (!seen.includes(server.region)) seen.push(server.region);
    return seen;
  }, { equals: (before, after) => sameList(before, after, (a, b) => a === b) });

  effect(() => {
    if (isLive()) return;
    const pending = phase();
    if (pending !== "connecting" && pending !== "disconnecting") return;
    const timer = setTimeout(() => {
      if (pending === "disconnecting") phase.set("off");
      else phase.set(mode() !== "direct" && node().latency === null ? "failed" : "on");
    }, pending === "connecting" ? 900 : 500);
    cleanup(() => clearTimeout(timer));
  });

  function activate() {
    if (isLive()) return live.activate();
    const next = { off: "connecting", connecting: "off", on: "disconnecting", disconnecting: "disconnecting", failed: "connecting" } as const;
    phase.set(next[phase()]);
  }

  function select(server: Node, group = 0) {
    // On the business layer, "use instead" picks the node in the main group, then connects again.
    if (isLive()) {
      const main = mainGroup() ?? live.groups().find(item => item.selectable);
      if (main) void live.selectIn(main.name, server.name).then(() => { if (phase() === "failed") live.activate(); });
      return;
    }
    batch(() => {
      if (mode() === "global") {
        globalNode.set(server);
        globalVia.set("node");
      }
      else {
        if (group === 0) automatic.set(false);
        selections.update(previous => previous.map((item, index) => index === group ? server : item));
        regionChoice.update(previous => previous.map((item, index) => index === group ? null : item));
      }
      if ((group === 0 || mode() === "global") && phase() !== "off") phase.set("connecting");
    });
  }

  /** Uses a region rather than one node: its fastest node, chosen again as latencies change. */
  function chooseRegion(region: number, group = 0) {
    batch(() => {
      if (mode() === "global") {
        globalRegion.set(region);
        globalVia.set("region");
      }
      else {
        if (group === 0) automatic.set(false);
        regionChoice.update(previous => previous.map((item, index) => index === group ? region : item));
        selections.update(previous => previous.map((item, index) => index === group ? fastest(region) : item));
      }
      if ((group === 0 || mode() === "global") && phase() !== "off") phase.set("connecting");
    });
  }
  /** The region a group (or Global mode) uses, or null when it uses one node or another way. */
  const chosenRegion = (group = 0) => mode() === "global" ? (globalVia() === "region" ? globalRegion() : null)
    : group === 0 && automatic() ? null : regionChoice()[group];

  function chooseGlobal(via: GlobalVia) {
    batch(() => {
      globalVia.set(via);
      if (phase() !== "off") phase.set("connecting");
    });
  }

  return { tab, phase, mode, node, region, selections, query, current, groupNodes, exits, activate, select, automatic, globalVia, bypass, chooseGlobal,
    chooseRegion, chosenRegion,
    /** Whether the business layer drives this home (otherwise the sample session does). */ isLive,
    /** Every node there is to use: the samples, or the running kernel's (none while it is off). */
    nodes: (): Node[] => isLive() ? live.nodes() : nodes,
    /** The regions those nodes are in. */ regions: (): Region[] => isLive() ? live.regions() : regions,
    /** The session's traffic as text (the sample's, or the tunnel's). */ traffic: trafficNow,
    /** Why connecting failed, in the user's words (business layer only; the samples say it their way). */
    problem: () => isLive() ? live.problem() : null,
    /** Why a change was just refused (business layer only), shown for a moment. */ notice: () => isLive() ? live.notice() : null,
    /** The running kernel's policy groups (business layer only). */ groups: (): LiveGroup[] => isLive() ? live.groups() : [],
    /** Chooses `proxy` in the kernel's group `group`. */ selectIn: live.selectIn,
    /** Chooses a region in one of the kernel's groups: its region group, or its fastest node, kept fastest (D40). */
    chooseRegionIn: live.chooseRegion,
    /** Whether a kernel group uses a region as a region. */ regionChosenIn: live.regionChosen,
    /** The regions the exits in use are used as (business layer only), for the map's labels (D40). */
    regionsChosen: () => isLive() ? live.regionsChosen(mode() === "global" ? "GLOBAL" : undefined) : [],
    /** Measures the delays of one group's nodes, or every group's. */ testDelays: live.testDelays,
    /** Whether a delay test runs. */ testing: () => live.testing(),
    /** How the last delay test measured (business layer only; offline it falls back to TCP, D156). */
    lastTest: () => isLive() ? live.lastTest() : null,
    /** Whether the groups preview the next connection's configuration rather than the running kernel's (D156). */
    previewing: () => isLive() && live.source() === "configuration",
  };
}

export type HomeState = ReturnType<typeof createHome>;
