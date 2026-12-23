import { expect, test } from "nsh/test";
import { createPerApp } from "../shared/state/apps";
import { createDns, dnsDefaults, dnsFrom, entryFrom } from "../shared/state/dns";
import { createTunnel, loginProblem, tunnelDefaults, tunnelFrom, validLogin } from "../shared/state/tunnel";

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

test("a DNS server is saved in the one form both kernels take, or refused", () => {
  for (const [text, saved] of [
    [" 1.1.1.1 ", "1.1.1.1"], ["8.8.8.8:53", "udp://8.8.8.8:53"], ["2400:3200::1", "2400:3200::1"], ["::FFFF:1.2.3.4", "::ffff:1.2.3.4"],
    ["[2400:3200::1]", "2400:3200::1"], ["[2400:3200::1]:5353", "udp://[2400:3200::1]:5353"], ["TCP://[::1]", "tcp://[::1]"],
    ["TLS://DNS.Google:0853", "tls://dns.google:853"],
    ["HTTPS://DNS.Google/Dns-Query/%20a", "https://dns.google/Dns-Query/%20a"], ["https://1.1.1.1", "https://1.1.1.1/dns-query"],
    ["https://dns.google/", "https://dns.google/dns-query"], ["::1.2.3.4", "::1.2.3.4"],
  ]) expect(entryFrom("overseas", text)).toBe(saved);
  for (const text of ["", "dns.google", "999.1.1.1", "01.1.1.1", "dead:beef", "::1::", ":::", ":::1.2.3.4", "1:::1.2.3.4", "1:2:3:4:5:6:7:8::", "1.2.3.4::", "[::1", "2001:db8::1]", "1.1.1.1:0",
    "1.1.1.1:70000", "udp://dns.google", "udp://2001:db8::1", "tls://1.1.1.1/x", "tls://1.1.1.1:853:1", "tls://-a.example", "tls://inv!lid", "http://dns.google/dns-query",
    "https://", "https://[::1]/dns-query", "https://dns.google/%zz", "https://dns.google/a b", "https://dns.google/dns-query#x", "https://dns.google/dns-query?x=1", "https://dns.google?x=1", "https://dns.google/%2F", "https://me:pw@dns.google/x", "h3://dns.google/x"])
    expect(entryFrom("nodes", text)).toBe(null);
  expect(entryFrom("bootstrap", "[2400:3200::1]")).toBe("2400:3200::1");
  for (const text of ["8.8.8.8:53", "dns.google", "tls://1.1.1.1"]) expect(entryFrom("bootstrap", text)).toBe(null);
  expect(entryFrom("filter", "+.Example.com")).toBe("+.example.com");
  expect(entryFrom("filter", "geosite:geolocation-!cn")).toBe("geosite:geolocation-!cn");
  for (const text of [".lan", "a..b", "a.+.b", "+", "*foo.com", "foo.com.", "geosite:!cn", "geosite:cn@ads"]) expect(entryFrom("filter", text)).toBe(null);
});

test("every built-in DNS entry is already in its saved form", () => {
  for (const list of ["overseas", "domestic", "nodes", "bootstrap", "filter"] as const)
    expect(dnsDefaults[list].map(entry => entryFrom(list, entry))).toEqual(dnsDefaults[list]);
});

test("a kept DNS document of the wrong shape keeps the defaults where it is wrong", () => {
  expect(dnsFrom({})).toEqual(dnsDefaults);
  expect(dnsFrom({ mode: "smart", overseas: "1.1.1.1", domestic: [], nodes: ["bad"], filter: [1] })).toEqual(dnsDefaults);
  expect(dnsFrom({ mode: "redir-host", overseas: ["bad", "1.1.1.1"], filter: [] })).toEqual({ ...dnsDefaults, mode: "redir-host", overseas: ["1.1.1.1"], filter: [] });
});

test("the DNS store takes only usable entries and knows its defaults again", () => {
  const store = createDns();
  store.put("overseas", 0, "not a server");
  expect(store.isDefault()).toBe(true);
  store.put("overseas", 0, "9.9.9.9:53");
  expect(store.value().overseas[0]).toBe("udp://9.9.9.9:53");
  expect(store.isDefault()).toBe(false);
  store.put("overseas", 0, dnsDefaults.overseas[0]);
  expect(store.isDefault()).toBe(true);
});

test("the sharing port and login are usable or not shared", () => {
  expect(tunnelFrom({ proxy: { httpPort: 8899, socksPort: 7891 } }).proxy).toEqual({ ...tunnelDefaults.proxy, httpPort: 8899 });
  for (const httpPort of [80, 65536, 8080.5, "8899"]) expect(tunnelFrom({ proxy: { httpPort } }).proxy.httpPort).toBe(7890);
  expect(loginProblem({ user: "", password: "" })).toBe(null);
  expect(loginProblem({ user: "ann", password: "p:w" })).toBe(null);
  expect(loginProblem({ user: "ann", password: "" })).toBe("incomplete");
  expect(loginProblem({ user: "", password: "pw" })).toBe("incomplete");
  expect(loginProblem({ user: "a:b", password: "pw" })).toBe("invalid");
  expect(validLogin("password", "密".repeat(85))).toBe(true);
  expect(validLogin("password", "密".repeat(86))).toBe(false);
  expect(validLogin("password", "a\u0085")).toBe(false);
});
