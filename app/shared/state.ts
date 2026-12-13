import { batch, cleanup, computed, effect, signal } from "nsh";
import { nodes, traffic, type Node, type Region } from "./fixtures/home";
import type { zh } from "./zh";

export type Mode = keyof typeof zh.modes;
export type Phase = keyof typeof zh.title;
/** What Global mode sends everything through: one node, the 自动选择 or 节点选择 group, or DIRECT. */
export type GlobalVia = "node" | "auto" | "group" | "direct";

export function createHome() {
  const tab = signal(0);
  const phase = signal<Phase>("off");
  const mode = signal<Mode>("smart");
  const selections = signal([nodes[3], nodes[0], nodes[5], nodes[7]]);
  const globalNode = signal(nodes[3]);
  const automatic = signal(false);
  const globalVia = signal<GlobalVia>("node");
  const node = computed(() => {
    if (mode() === "global") {
      if (globalVia() === "auto") return nodes[0];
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
      }
      if ((group === 0 || mode() === "global") && phase() !== "off") phase.set("connecting");
    });
  }

  function chooseGlobal(via: GlobalVia) {
    batch(() => {
      globalVia.set(via);
      if (phase() !== "off") phase.set("connecting");
    });
  }

  return { tab, phase, mode, node, region, selections, query, current, groupNodes, exits, activate, select, automatic, globalVia, bypass, chooseGlobal };
}

export type HomeState = ReturnType<typeof createHome>;
