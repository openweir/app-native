import { batch, cleanup, computed, effect, signal } from "nsh";
import { nodes, traffic, type Node, type Region } from "./fixtures/home";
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

export function createHome() {
  const tab = signal(0);
  const phase = signal<Phase>("off");
  const mode = signal<Mode>("smart");
  const selections = signal([nodes[3], nodes[0], nodes[5], nodes[7]]);
  const globalNode = signal(nodes[3]);
  const automatic = signal(false);
  const globalVia = signal<GlobalVia>("node");
  // A region chosen instead of one node (D40): each group's (smart mode), or Global mode's.
  const regionChoice = signal<(number | null)[]>([null, null, null, null]);
  const globalRegion = signal(0);
  const node = computed(() => {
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
  const current = computed(() => phase() === "on" ? traffic : null);
  // Smart mode routes through every strategy group at once (decisions D20): the node each group
  // uses, in group order, and the distinct exit regions they reach.
  const groupNodes = computed(() => [node(), ...selections().slice(1)]);
  const exits = computed(() => {
    const seen: Region[] = [];
    for (const server of groupNodes()) if (!seen.includes(server.region)) seen.push(server.region);
    return seen;
  });

  effect(() => {
    const pending = phase();
    if (pending !== "connecting" && pending !== "disconnecting") return;
    const timer = setTimeout(() => {
      if (pending === "disconnecting") phase.set("off");
      else phase.set(mode() !== "direct" && node().latency === null ? "failed" : "on");
    }, pending === "connecting" ? 900 : 500);
    cleanup(() => clearTimeout(timer));
  });

  function activate() {
    const next = { off: "connecting", connecting: "off", on: "disconnecting", disconnecting: "disconnecting", failed: "connecting" } as const;
    phase.set(next[phase()]);
  }

  function select(server: Node, group = 0) {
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
    chooseRegion, chosenRegion };
}

export type HomeState = ReturnType<typeof createHome>;
