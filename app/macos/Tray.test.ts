import { expect, test } from "nsh/test";
import type { MenuItem } from "nsh/desktop";
import { nodeChoices, stackedRates, trayMenu } from "../shared/desktop/trayMenu";
import type { LiveGroup } from "../shared/home/business";
import type { HomeState, Mode } from "../shared/state";
import { nodes } from "../shared/fixtures/home";
import { language } from "../shared/strings/feedback";

const rates = { up: 3584, down: 11264 };
const first = { ...nodes[0], name: "Tokyo", latency: 16 };
const second = { ...nodes[1], name: "Seoul", latency: 22 };
const region = { region: first.region, nodes: [first, second], own: true, via: null };
const group: LiveGroup = {
  name: "GLOBAL", kind: "Selector", now: first.name, selectable: true, follow: null,
  regions: [region], others: [], warp: null, node: first,
};
function model(mode: Mode, groups: LiveGroup[] = [group], selected: string[] = []) {
  return {
    mode: () => mode, groups: () => groups, listedGroups: () => groups, node: () => first,
    phase: () => "on", traffic: () => ({ bytesPerSecond: rates }), measuring: () => false,
    async selectIn(group: string, name: string) { selected.push(group, name); },
  } as unknown as HomeState;
}
const rows = (items: MenuItem[]) => items.filter((item): item is Exclude<MenuItem, { type: "separator" }> => !("type" in item));

test("tray: macOS keeps aligned upload then download at zero, mixed and maximum rates", () => {
  expect(stackedRates(rates)).toEqual([" 3.5K/s↑", "  11K/s↓"]);
  expect(stackedRates({ up: 0, down: 10 ** 12 })).toEqual(["   0K/s↑", "9999M/s↓"]);
});

test("tray: WARP is offered ahead of the nodes, which the menu may cut short, and not in the group it connects through", () => {
  const selected: string[] = [];
  const warp = { node: { ...first, name: "WARP 出口", latency: 41 }, available: true };
  const offered = rows(nodeChoices(model("global", [{ ...group, warp }], selected), () => {}));
  const at = offered.findIndex(item => item.label?.startsWith("WARP 出口"));
  expect(at).toBe(0);
  offered[at].onSelect!();
  expect(selected).toEqual(["GLOBAL", "WARP 出口"]);
  const crowded = { ...group, warp, others: Array.from({ length: 30 }, (_, index) => `Group ${index}`) };
  expect(rows(nodeChoices(model("global", [crowded]), () => {}))[0].label?.startsWith("WARP 出口")).toBe(true);
  const looped = rows(nodeChoices(model("global", [{ ...group, warp: { ...warp, available: false } }]), () => {}));
  expect(looped.some(item => item.label?.startsWith("WARP 出口"))).toBe(false);
});

test("tray: switch real members by raw name, never an indirect child or a read-only group", () => {
  const selected: string[] = [];
  const home = model("global", [group], selected);
  const choices = rows(nodeChoices(home, () => {}));
  expect(choices[0].checked).toBe(true);
  choices[0].onSelect!();
  expect(selected).toEqual([]);
  choices[1].onSelect!();
  expect(selected).toEqual(["GLOBAL", second.name]);
  const byRegion = { ...group, name: "Proxy", regions: [{ ...region, own: false, via: "Regional" }] };
  const nested = model("smart", [byRegion, { ...group, name: "Auto", selectable: false }], selected);
  const members = rows(nodeChoices(nested, () => {}));
  expect(members.length).toBe(1);
  members[0].onSelect!();
  expect(selected.slice(-2)).toEqual(["Proxy", "Regional"]);
  expect(nodeChoices(model("direct"), () => {})).toEqual([]);
});

test("tray: native menus offer the full list instead of expanding large subscriptions", () => {
  const many = Array.from({ length: 500 }, (_, index) => ({ ...first, name: String(index) }));
  const home = model("global", [{ ...group, now: "499", regions: [{ ...region, nodes: many }] }]);
  let opened = false;
  const choices = rows(nodeChoices(home, () => { opened = true; }));
  expect(choices.length).toBe(25);
  expect(choices.find(item => item.checked)?.label).toBe("499 · 16 ms");
  choices[24].onSelect!();
  expect(opened).toBe(true);
});

test("tray: testing is manual, direct mode is inert, and the speed switch keeps both menu rows where needed", () => {
  language.set("zh-CN");
  const calls: string[] = [];
  const menu = (os: "macos" | "windows" | "linux", showRates: boolean, mode: Mode = "global") => {
    const home = model(mode);
    return rows(trayMenu(os, home, {
      show: () => calls.push("show"), quit: () => calls.push("quit"), toggle: "断开",
      modes: [], nodes: nodeChoices(home, () => {}), test: name => calls.push(name),
      showRates, toggleRates: () => calls.push("toggle"),
    }));
  };
  const lines = (items: ReturnType<typeof menu>) => items.filter(item => item.disabled && /^[↑↓]/.test(item.label!)).map(item => item.label);
  const expected = ["↑  3.5 KB/s", "↓  11 KB/s"];
  const hidden = menu("macos", false);
  expect(lines(hidden)).toEqual(expected);
  expect(lines(menu("macos", true))).toEqual([]);
  expect(lines(menu("windows", true))).toEqual(expected);
  expect(lines(menu("linux", false))).toEqual(expected);
  expect(menu("macos", true, "direct").find(item => item.label === "连通性测试")?.disabled).toBe(true);
  expect(calls).toEqual([]);
  hidden.find(item => item.label === "打开 OpenWeir")!.onSelect!();
  hidden.find(item => item.label === "连通性测试 · 16 ms")!.onSelect!();
  hidden.find(item => item.label === "在菜单栏显示网速")!.onSelect!();
  hidden.find(item => item.label === "退出 OpenWeir")!.onSelect!();
  expect(calls).toEqual(["show", first.name, "toggle", "quit"]);
  language.set("system");
});
