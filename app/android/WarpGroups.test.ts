import { expect, test } from "nsh/test";
import { createFixture, withWarp } from "../shared/api/fixture";
import { businessHome, createBusinessHome } from "../shared/home/business";
import { warpCheckable, warpVia, warpVias } from "../shared/home/warp";
import { useBusinessLayer } from "../shared/live";
import { networkStore } from "../shared/state/networks";
import { planStore, type Group } from "../shared/state/plans";

const settle = (ms = 50) => new Promise<void>(resolve => setTimeout(resolve, ms));

const api = createFixture();
const home = createBusinessHome();

const warp = { enabled: true, via: "Auto", protocol: "masque-h2", registered: { date: "2026-12-03", device: "4f2c91" } };
let ready: Promise<void> | undefined;

/** The business layer is opened once a file: every test starts from the settings it keeps. */
async function restored(document: object) {
  await (ready ??= withWarp(api).then(() => useBusinessLayer(api)));
  await api.Tunnel.disconnect();
  await api.Settings.update({ networkSettings: JSON.stringify(document) });
  await settle();
}
const opened = () => restored({ warp });

test("the group every earlier client saved for WARP becomes the automatic one, and a choice of the main group stays", async () => {
  for (const [saved, now] of [["Proxy", "Auto"], ["🚀 Proxy", "Auto"], ["", "Auto"], ["proxy", "proxy"], ["Netflix", "Netflix"], ["节点选择", "节点选择"]]) {
    await restored({ warp: { enabled: true, via: saved, protocol: "masque-h2" } });
    expect(networkStore.warp().via).toBe(now);
  }
});

test("VPN Gate left off with the earlier starting values gets today's, and a choice of them stays", async () => {
  const kept = { via: "Proxy", assign: "site", servers: [] };
  const old = { count: 3, countries: ["JP", "KR"] };
  for (const [document, expected] of [
    [{ warp }, [5, "JP"]],
    [{ warp, gate: { ...kept, ...old, enabled: false } }, [5, "JP"]],
    [{ warp, gate: { ...kept, ...old, enabled: true } }, [3, "JP,KR"]],
    [{ warp, revision: 1, gate: { ...kept, ...old, enabled: false } }, [3, "JP,KR"]],
  ] as const) {
    await restored(document);
    expect([networkStore.gate().count, networkStore.gate().countries.join()]).toEqual([...expected]);
  }
});

test("WARP is a member of the groups chosen by hand and never one of their nodes, so nothing picks it by itself", async () => {
  await opened();
  const group = (name: string) => home.groups().find(item => item.name === name);
  expect(group("Netflix")?.warp?.node.name).toBe("WARP 出口");
  expect(group("Netflix")?.warp?.available).toBe(true);
  expect(group("Auto")?.warp).toBe(null);
  expect(home.nodes().some(node => node.name === "WARP 出口")).toBe(false);
  await home.selectIn("Netflix", "WARP 出口");
  await settle();
  expect(group("Netflix")?.node?.name).toBe("WARP 出口");
  expect(group("Netflix")?.node?.latency).toBe(41);
  expect(group("Proxy")?.node?.name).toBe("Singapore 01");
});

test("registering again says while it goes on and why it failed, and keeps the account there was", async () => {
  await opened();
  let finish: (error?: unknown) => void = () => {};
  api.Networks.registerWarp = (_via, _protocol, reset) => reset
    ? new Promise((resolve, reject) => { finish = error => error ? reject(error) : resolve({ device: "9a90aa", registeredAtMs: Date.UTC(2026, 11, 22) }); })
    : Promise.resolve({ device: "4f2c91", registeredAtMs: Date.UTC(2026, 11, 3) });
  await api.Tunnel.connect();
  await settle();
  void networkStore.resetWarp();
  expect(networkStore.registering()).toBe(true);
  finish({ code: "timeout", message: "timeout", retryable: true });
  await settle();
  expect(networkStore.registering()).toBe(false);
  expect(networkStore.failure("warp")).toBe("timeout");
  expect(networkStore.warp().registered?.device).toBe("4f2c91");
  void networkStore.resetWarp();
  finish();
  await settle();
  expect(networkStore.failure("warp")).toBe(null);
  expect(networkStore.warp().registered?.device).toBe("9a90aa");
});

test("another protocol is kept once it has an account, and the one before serves until then", async () => {
  await opened();
  let fail = true;
  api.Networks.registerWarp = async () => {
    if (fail) throw { code: "timeout", message: "timeout", retryable: true };
    return { device: "4f2c91", registeredAtMs: Date.UTC(2026, 11, 3) };
  };
  await api.Tunnel.connect();
  await settle();
  const change = async () => {
    networkStore.setWarp({ enabled: true, via: "Auto", protocol: "wireguard" });
    expect(networkStore.warp().registered?.device).toBe("4f2c91");
    expect(warpCheckable()).toBe(false);
    await settle();
    expect(warpCheckable()).toBe(true);
    return networkStore.warp().protocol;
  };
  expect(await change()).toBe("masque-h2");
  expect(networkStore.failure("warp")).toBe("timeout");
  fail = false;
  expect(await change()).toBe("wireguard");
  expect(networkStore.failure("warp")).toBe(null);
});

test("the account held is the one asked for last that came, and a choice cut off by losing the connection stays", async () => {
  await opened();
  const answers: ((error?: unknown) => void)[] = [];
  api.Networks.registerWarp = (_via, protocol) => new Promise((resolve, reject) => {
    answers.push(error => error ? reject(error) : resolve({ device: protocol, registeredAtMs: Date.UTC(2026, 11, 3) }));
  });
  await api.Tunnel.connect();
  await settle();
  answers.shift()!();
  await settle();
  const choose = (protocol: "masque-h2" | "masque-h3" | "wireguard") => networkStore.setWarp({ enabled: true, via: "Auto", protocol });
  choose("masque-h3");
  choose("wireguard");
  answers.shift()!();
  await settle();
  expect(networkStore.registering()).toBe(true);
  expect(networkStore.warp().registered?.device).toBe("masque-h3");
  answers.shift()!({ code: "timeout", message: "timeout", retryable: true });
  await settle();
  expect(networkStore.warp().protocol).toBe("masque-h3");
  answers.shift()!();
  await settle();
  expect(networkStore.failure("warp")).toBe("timeout");
  choose("wireguard");
  await api.Tunnel.disconnect();
  answers.shift()!({ code: "not_running", message: "not running", retryable: true });
  await settle();
  expect(networkStore.warp().protocol).toBe("wireguard");
});

test("settings that could not be saved go back without losing a network's key", async () => {
  await restored({ warp, networks: [{ id: "home", kind: "tailscale", name: "Home", enabled: true, via: "DIRECT" }] });
  networkStore.update("home", { ...networkStore.find("home")!, secret: "tskey-1" });
  await settle();
  const { update, setSecret } = api.Settings;
  const written: string[] = [];
  api.Settings.setSecret = async (key, value) => { written.push(value); await setSecret(key, value); };
  api.Settings.update = async () => { throw { code: "timeout", message: "timeout", retryable: true }; };
  try {
    networkStore.setWarp({ enabled: true, via: "proxy", protocol: "masque-h2" });
    await settle();
    expect(networkStore.warp().via).toBe("Auto");
    expect(networkStore.find("home")?.secret).toBe("tskey-1");
    expect(written).toEqual([]);
  } finally { Object.assign(api.Settings, { update, setSecret }); }
});

test("WARP is checked once the settings changed before are in use", async () => {
  await opened();
  await api.Tunnel.connect();
  await settle();
  const { update } = api.Settings, { checkWarp } = api.Networks;
  const order: string[] = [];
  api.Settings.update = async patch => { await settle(20); await update(patch); order.push("saved"); };
  api.Networks.checkWarp = () => { order.push("checked"); return checkWarp(); };
  try {
    networkStore.setWarp({ enabled: true, via: "proxy", protocol: "masque-h2" });
    await networkStore.checkWarp();
    expect(order).toEqual(["saved", "checked"]);
  } finally { Object.assign(api.Settings, { update }); Object.assign(api.Networks, { checkWarp }); }
});

test("a check of WARP stands until something it depended on changes", async () => {
  await opened();
  await api.Tunnel.connect();
  await settle();
  await networkStore.checkWarp();
  expect(networkStore.check().result?.ip).toBe("203.0.113.24");
  const { via, protocol } = networkStore.warp();
  networkStore.setWarp({ enabled: true, via: "proxy", protocol });
  expect(networkStore.check().result).toBe(null);
  const late = networkStore.checkWarp();
  networkStore.setWarp({ enabled: true, via, protocol });
  await late;
  expect(networkStore.check().result).toBe(null);
  expect(networkStore.check().busy).toBe(false);
  await networkStore.checkWarp();
  await api.Tunnel.disconnect();
  await settle();
  expect(networkStore.check().result).toBe(null);
});

test("WARP's way out is a group of the plan in use, Auto while that plan lacks the one chosen", async () => {
  await opened();
  const { plans, current } = planStore;
  const base = plans().find(plan => plan.id === current())!;
  const group = (name: string, key: string): Group => ({ name, key, type: "select", options: [], nodes: true, settings: { key } });
  const use = (groups: Group[]) => { planStore.plans = () => [{ ...base, groups }]; };
  const choose = (via: string) => networkStore.setWarp({ enabled: true, via, protocol: "masque-h2" });
  try {
    const places = home.regions().map(region => `region:${region.code}`);
    expect(places.includes("region:JP")).toBe(true);
    use([group("AI Suite", "AI Suite"), group("proxy", "proxy"), group("auto", "auto")]);
    expect(warpVias().map(item => item.id)).toEqual(["Auto", "AI Suite", "proxy", "auto", ...places]);
    choose("region:JP");
    expect(warpVia().label).toBe("Tokyo");
    choose("AI Suite");
    expect(warpVia().id).toBe("AI Suite");
    use([{ ...group("AI Suite", "AI Suite"), nodes: false, options: ["Proxy"] }]);
    expect(warpVia().id).toBe("AI Suite");
    use([{ ...group("AI Suite", "AI Suite"), nodes: false, members: { regions: ["JP"] } }]);
    expect(warpVia().id).toBe("AI Suite");
    use([{ ...group("AI Suite", "AI Suite"), nodes: false }]);
    expect(warpVia().id).toBe("Auto");
    use([group("Tokyo", "Tokyo")]);
    choose("region:JP");
    expect(warpVia().label).toBe("Tokyo (JP)");
    const live = businessHome(), { regions, mode } = live;
    const listed = () => warpVias().map(item => item.id).filter(id => id.startsWith("region:"));
    Object.assign(live, { regions: () => [], mode: () => "direct" });
    expect(warpVia().label).toBe("Tokyo (JP)");
    expect(listed()).toEqual(places);
    live.mode = mode;
    expect(listed()).toEqual(["region:JP"]);
    live.regions = regions;
    choose("AI Suite");
    use([group("♻️ Auto", "Auto"), group("Proxy", "Proxy")]);
    expect(warpVias().map(item => item.id)).toEqual(["Auto", "proxy", ...places]);
    expect(warpVia().id).toBe("Auto");
    expect(networkStore.warp().via).toBe("AI Suite");
  } finally { Object.assign(planStore, { plans, current }); }
});
