import { expect, test } from "nsh/test";
import { createPerApp } from "../shared/state/apps";
import { createTunnel, tunnelDefaults, tunnelFrom } from "../shared/state/tunnel";

test("without a host, VPN permission uses the preview transition", async () => {
  const tunnel = createTunnel();
  expect(tunnel.tileResult()).toBe(null);
  expect(tunnel.profile()).toBe("installed");
  tunnel.allow();
  expect(tunnel.profile()).toBe("installing");
  await new Promise<void>(resolve => setTimeout(resolve, 1250));
  expect(tunnel.profile()).toBe("installed");
});

test("the IPv6 choice is read from ipStack, and the old switch maps on to automatic or IPv4 only", () => {
  expect(tunnelFrom({}).ipStack).toBe("auto");
  expect(tunnelFrom({ ipv6: true }).ipStack).toBe("auto");
  expect(tunnelFrom({ ipv6: false }).ipStack).toBe("ipv4");
  expect(tunnelFrom({ ipv6: false, ipStack: "prefer-ipv6" }).ipStack).toBe("prefer-ipv6");
  expect(tunnelFrom({ ipStack: "ipv6-only" }).ipStack).toBe("auto");
  expect("ipv6" in tunnelFrom({ ipv6: true })).toBe(false);
});

test("the old TCP read size upgrades once and can be selected again", () => {
  const upgraded = tunnelFrom({ tcp: { readSize: 4096 } });
  expect(upgraded.tcp.readSize).toBe(tunnelDefaults.tcp.readSize);
  expect(upgraded.revision).toBe(tunnelDefaults.revision);
  const saved = { ...upgraded, tcp: { ...upgraded.tcp, readSize: 4096 } };
  expect(tunnelFrom(saved).tcp.readSize).toBe(4096);
});

test("other saved TCP read sizes survive the upgrade", () => {
  for (const readSize of [2048, 16384]) {
    const settings = tunnelFrom({ tcp: { readSize } });
    expect(settings.tcp.readSize).toBe(readSize);
    expect(settings.revision).toBe(tunnelDefaults.revision);
  }
});

test("fresh tunnel settings start with the platform TCP read size and the upgrade recorded", () => {
  const settings = tunnelFrom({});
  expect(settings.tcp.readSize).toBe(tunnelDefaults.tcp.readSize);
  expect(settings.revision).toBe(tunnelDefaults.revision);
});

test("defaults that changed reach settings saved before, once, and leave choices alone", () => {
  const home = { id: "home", network: "wifi", ssids: ["Home"], action: "disconnect" };
  const before = { readSizeUpgraded: true, onDemand: "off", rules: [home, ...tunnelDefaults.rules], tcp: { readSize: 4096 }, udp: { timeout: 30 } };
  const moved = tunnelFrom(before);
  expect(moved.udp.timeout).toBe(60);
  expect(moved.tcp.readSize).toBe(4096);
  expect(moved.rules).toEqual(tunnelDefaults.rules);
  expect(tunnelFrom({ ...moved, udp: { ...moved.udp, timeout: 30 } }).udp.timeout).toBe(30);
  expect(tunnelFrom({ ...before, udp: { timeout: 120 } }).udp.timeout).toBe(120);
  expect(tunnelFrom({ ...before, onDemand: "rules" }).rules.length).toBe(3);
  expect(tunnelFrom({ ...before, rules: [{ ...home, ssids: ["Office"] }, ...tunnelDefaults.rules] }).rules.length).toBe(3);
});

test("without a host, sample apps respect the system filter and reset", () => {
  const store = createPerApp();
  expect(store.apps().map(app => app.name)).toContain("Chrome");
  expect(store.apps().some(app => app.system)).toBe(false);
  store.showSystem(true);
  expect(store.apps().map(app => app.name)).toContain("Settings");
  store.setMode("only");
  store.toggle("com.android.chrome");
  expect(store.picked()).toContain("com.android.chrome");
  store.reset();
  expect(store.mode()).toBe("all");
  expect(store.picked().length).toBe(0);
  expect(store.system()).toBe(false);
});
