import type { MenuItem } from "nsh/desktop";
import type { LiveGroup } from "../home/business";
import { nodeLabel } from "../home/label";
import { codeOf } from "../live";
import type { HomeState } from "../state";
import { say } from "../strings/feedback";
import { longRate, shortRate } from "../traffic";
import { zh } from "../zh";
import { t } from "./settings/strings";
import { shell } from "./strings";

type Rates = { up: number; down: number };
type OS = "macos" | "linux" | "windows";
const separator: MenuItem = { type: "separator" };
const join = (...pieces: string[]) => pieces.filter(Boolean).join(" · ");
const delay = (value: number | null | undefined) => value === null ? zh.timeout : value ? `${value} ms` : "";

export function stackedRates(rates: Rates) {
  const line = (bytes: number, arrow: string) => shortRate(bytes).padStart(5) + "/s" + arrow;
  return [line(rates.up, "↑"), line(rates.down, "↓")] as const;
}

// Bound the native menu even for subscriptions with thousands of nodes.
// The searchable Home list always remains available for the full selection.
function groupChoices(home: HomeState, group: LiveGroup, browse: MenuItem): MenuItem[] {
  const choices: MenuItem[] = [];
  let count = 0;
  function add(name: string, latency?: number | null) {
    count++;
    const checked = group.now === name && group.follow == null;
    if (choices.length >= 24) {
      if (!checked) return;
      choices.pop();
    }
    choices.push({
      label: join(nodeLabel(name), delay(latency)), checked,
      onSelect: () => {
        if (!checked) void home.selectIn(group.name, name).catch(error => console.error(`node choice: ${codeOf(error)}`));
      },
    });
  }
  if (group.warp?.available) add(group.warp.node.name, group.warp.node.latency);
  for (const member of group.others) add(member);
  for (const row of group.regions) {
    // A nested region selector may be selected as a group, but its children
    // are not necessarily direct members of the parent.
    if (row.via) add(row.via);
    if (row.own) for (const node of row.nodes) add(node.name, node.latency);
  }
  if (count > choices.length) choices.push(separator, browse);
  return choices;
}

export function nodeChoices(home: HomeState, showHome: () => void): MenuItem[] {
  if (home.mode() === "direct") return [];
  const groups = (home.mode() === "global" ? home.groups().filter(group => group.name === "GLOBAL") :
    home.listedGroups().filter(group => group.name !== "GLOBAL")).filter(group => group.selectable);
  const browse = { label: say(["显示全部节点…", "Show Nodes"]), onSelect: showHome };
  if (groups.length === 1) return groupChoices(home, groups[0], browse);
  const items: MenuItem[] = [];
  for (const group of groups.slice(0, 8)) {
    const submenu = groupChoices(home, group, browse);
    if (submenu.length) items.push({ label: join(nodeLabel(group.name), nodeLabel(group.now)), submenu });
  }
  if (groups.length > 8) {
    if (items.length) items.push(separator);
    items.push(browse);
  }
  return items;
}

export function trayMenu(os: OS, home: HomeState, actions: {
  show: () => void; quit: () => void; toggle: string; modes: MenuItem[]; nodes: MenuItem[];
  test: (name: string) => void; showRates: boolean; toggleRates: () => void;
}): MenuItem[] {
  const mac = os === "macos";
  const phase = home.phase();
  const direct = home.mode() === "direct";
  const node = direct ? null : home.node();
  const name = node?.name ?? "";
  const testing = !!name && home.measuring(name);
  const lines: MenuItem[] = [];
  if (!mac || !actions.showRates) {
    const rates = phase === "on" ? home.traffic().bytesPerSecond : null;
    lines.push({ label: `↑  ${rates ? longRate(rates.up) : "—"}`, disabled: true },
      { label: `↓  ${rates ? longRate(rates.down) : "—"}`, disabled: true });
  }
  const status = phase === "failed" ? zh.title.failed : zh.states[phase];
  const detail = direct ? zh.modes.direct : home.mode() === "smart" ? shell.byRules : "";
  return [
    { label: say(["打开 OpenWeir", "Open OpenWeir"]), onSelect: actions.show },
    { label: join(status, phase === "on" ? detail : ""), disabled: true },
    { label: actions.toggle, shortcut: mac ? "mod+k" : undefined, disabled: phase === "disconnecting", onSelect: home.activate },
    separator,
    { label: join(zh.mode, zh.modes[home.mode()]), submenu: actions.modes },
    { label: join(zh.nodes, nodeLabel(name)), disabled: !actions.nodes.length, submenu: actions.nodes.length ? actions.nodes : undefined },
    { label: testing ? `${zh.measuring}…` : join(t.method, delay(node?.latency)), disabled: !name || testing,
      onSelect: () => { if (name && !testing) actions.test(name); } },
    separator,
    { label: t.trayRates[os], checked: actions.showRates, onSelect: actions.toggleRates },
    ...lines,
    separator,
    { label: t.quitApp, shortcut: mac ? "mod+q" : undefined, onSelect: actions.quit },
  ];
}
