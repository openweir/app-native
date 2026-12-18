import { zh } from "../zh";

export interface NodeSummary {
  mode: keyof typeof zh.modes;
  testing: boolean;
  progress: { done: number; total: number } | null;
  groups: number;
  nodes: number;
  /** Whole minutes since the latest delay test, none before the first. */
  tested?: number | null;
}

export function nodeSummary(view: NodeSummary) {
  const running = view.progress && view.progress.done < view.progress.total;
  const progress = running ? zh.testingAll(view.progress!.done, view.progress!.total) : zh.measuring;
  const smart = view.mode === "smart";
  return [
    view.testing ? progress : "",
    smart ? zh.groupCount(view.groups) : "",
    view.mode === "direct" ? "" : zh.count(view.nodes),
    view.testing || view.mode === "direct" || view.tested == null ? "" : zh.testedAgo(view.tested),
  ].filter(Boolean).join(" · ");
}
