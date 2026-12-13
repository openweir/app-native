import { batch, cleanup, computed, effect, signal } from "nsh";
import { nodes, traffic, type Node } from "./fixtures/home";
import type { zh } from "./zh";

export type Mode = keyof typeof zh.modes;
export type Phase = keyof typeof zh.title;

export function createHome() {
  const tab = signal(0);
  const phase = signal<Phase>("off");
  const mode = signal<Mode>("smart");
  const selections = signal([nodes[3], nodes[0], nodes[5], nodes[7]]);
  const globalNode = signal(nodes[3]);
  const automatic = signal(false);
  const node = computed(() => mode() === "global" ? globalNode() : automatic() ? nodes[0] : selections()[0]);
  const region = signal(-1);
  const query = signal("");
  const current = computed(() => phase() === "on" ? traffic : null);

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
      if (mode() === "global") globalNode.set(server);
      else {
        if (group === 0) automatic.set(false);
        selections.update(previous => previous.map((item, index) => index === group ? server : item));
      }
      if ((group === 0 || mode() === "global") && phase() !== "off") phase.set("connecting");
    });
  }

  return { tab, phase, mode, node, region, selections, query, current, activate, select, automatic };
}

export type HomeState = ReturnType<typeof createHome>;
