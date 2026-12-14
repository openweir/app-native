import { signal } from "nsh";
import { createFixture } from "../api/fixture";
import type { DesktopBusiness, MeshNetwork } from "./business";

// The desktops' business layer without a kernel (D160), for the headless live tests: the shared fixture
// (api/fixture.ts) with what the desktops add — opening, the tray, the kernel's rules and tester, and the
// running configuration's mesh networks (one Tailscale network, 家里, online while connected).

export async function createDesktopFixture(params: Record<string, unknown> = {}): Promise<DesktopBusiness> {
  const base = createFixture();
  const state = await base.Tunnel.state();
  const panel = await base.Home.panel();
  const tray = signal(true);
  const running = () => state().phase === "connected";
  const route = () => panel().groups[0];
  const mesh = (): MeshNetwork[] => running() ? [{ name: "家里", id: "home", kind: "Tailscale", state: "online", loginUrl: "",
    addresses: ["100.101.102.103"], peerCount: 3, nodeId: "", networkName: "", error: "" }] : [];
  const api: DesktopBusiness = {
    ...base,
    Desktop: {
      async open() {},
      async versions() { return base.About.versions(); },
      async tray() { return base.Desktop!.tray(); },
      setTrayAvailable: available => tray.set(available),
      closeRequested: () => tray() ? base.Desktop!.closeRequested() : "quit",
      launchedAtLogin: false,
    },
    Routing: {
      async rules() {
        if (!running()) return [];
        const target = route()?.name ?? "Proxy";
        return [{ kind: "DomainSuffix", payload: "example.org", target }, { kind: "IPCIDR", payload: "10.0.0.0/8", target: "DIRECT" }, { kind: "Match", payload: "", target }];
      },
      async test(host) {
        const target = route()?.name ?? "Proxy";
        const index = /(^|\.)example\.org$/.test(host) ? 0 : /^10\./.test(host) ? 1 : 2;
        return { matched: index < 2, index, kind: ["DomainSuffix", "IPCIDR", "Match"][index], payload: "", target: index === 1 ? "DIRECT" : target,
          chain: index === 1 ? ["DIRECT"] : [target, route()?.now ?? ""], resolvedIp: "" };
      },
    },
    Networks: {
      async status() { return mesh(); },
      async login(name) { return `https://login.example.org/${encodeURIComponent(name)}`; },
    },
  };
  // A network kept from an earlier run (D152): 家里, a Tailscale network the kernel runs.
  if (params.networks === true) await base.Settings.update({ networkSettings: JSON.stringify({ networks: [{ id: "network-1", kind: "tailscale", name: "家里", enabled: true }] }) });
  if (params.connected === true) await api.Tunnel.connect();
  if (params.empty === true) await api.Accounts.signOut("example");
  return api;
}
