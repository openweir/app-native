import { signal } from "nsh";
import { createFixture, withGlobalAuto, withHeldFiles, withNestedAuto, withRegionGroups, withUntestedAndFailed, withWarp } from "../api/fixture";
import type { DesktopBusiness, MeshNetwork } from "./business";

export async function createDesktopFixture(params: Record<string, unknown> = {}): Promise<DesktopBusiness> {
  const base = createFixture();
  const state = await base.Tunnel.state();
  const panel = await base.Home.panel();
  const tray = signal(true);
  let serviceRunning = true;
  let reports = params.crashed === true || params.crashedCore === true ? [{ id: "crash", createdAt: Math.floor(Date.now() / 1000), summary: "panic" }] : await base.About.crashReports();
  const running = () => state().phase === "connected";
  const route = () => panel().groups[0];
  const signedIn = signal(params.meshLogin !== true);
  let nodesFail = params.nodesFailOnce === true;
  let refuseIpv4 = params.refuseIpv4Once === true;
  let tunnelRefusals = typeof params.tunnelRefusals === "number" ? params.tunnelRefusals : 0;
  const readOnly = params.nodesReadOnly === true;
  // "port" refuses another port, "lan" refuses to close the proxy, "password" can't read the one it keeps.
  const shared = params.shared as "port" | "lan" | "password" | undefined;
  let unreadable = shared === "password";
  const mesh = (): MeshNetwork[] => !running() ? [] : signedIn()
    ? [{ name: "家里", id: "home", kind: "Tailscale", state: "online", loginUrl: "", addresses: ["100.101.102.103"], peerCount: 3, nodeId: "", networkName: "", error: "" }]
    : [{ name: "家里", id: "home", kind: "Tailscale", state: "needsLogin", loginUrl: "https://login.example.org/a", addresses: [], peerCount: 0, nodeId: "", networkName: "", error: "" }];
  const api: DesktopBusiness = {
    ...base,
    About: { ...base.About, async crashReports() { return running() || !params.crashedCore ? reports : []; }, async clearCrashReports() { reports = []; } },
    Files: { ...base.Files, async readText() { return typeof params.fileText === "string" ? params.fileText : ""; } },
    Desktop: {
      async open() {},
      async service(action) {
        if (action !== "status") serviceRunning = action === "enable" || action === "restart";
        return serviceRunning;
      },
      async versions() { return base.About.versions(); },
      async tray() { return base.Desktop!.tray(); },
      setTrayAvailable: available => tray.set(available),
      setTrayRates() {},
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
      ruleSets: () => base.Routing.ruleSets(),
    },
    Settings: {
      ...base.Settings,
      async secret(key) {
        if (unreadable && key === "tunnel.proxy.password") throw { code: "credentials_unavailable", message: "no keyring", retryable: false };
        return base.Settings.secret(key);
      },
      async setSecret(key, value) {
        if (key === "tunnel.proxy.password") unreadable = false;
        await base.Settings.setSecret(key, value);
      },
      async update(patch) {
        if (shared === "port" && patch.mixedPort != null || shared === "lan" && patch.allowLan === false) {
          await new Promise(resolve => setTimeout(resolve, Number(params.lanDelay ?? 0)));
          throw { code: "inbound_failed", message: "port taken", retryable: true };
        }
        if (tunnelRefusals > 0 && patch.tunnelSettings != null) {
          tunnelRefusals--;
          throw { code: "unavailable", message: "tunnel unavailable", retryable: true };
        }
        if (!refuseIpv4 || patch.tunnelSettings == null || JSON.parse(patch.tunnelSettings).ipStack !== "ipv4") return base.Settings.update(patch);
        refuseIpv4 = false;
        throw { code: "engine", message: "reload refused", retryable: false };
      },
    },
    Profiles: {
      ...base.Profiles,
      async nodes(id) {
        if (!nodesFail) return (await base.Profiles.nodes(id)).map(node => readOnly ? { ...node, editable: false } : node);
        nodesFail = false;
        throw { code: "io", message: "profile unreadable", retryable: true };
      },
    },
    Networks: {
      ...base.Networks,
      async status() { return mesh(); },
      async login(name) { signedIn.set(true); return `https://login.example.org/${encodeURIComponent(name)}`; },
    },
  };
  if (params.networks === true || params.droppedMesh === true) await base.Settings.update({ networkSettings: JSON.stringify({
    networks: [{ id: "network-1", kind: "tailscale", name: "家里", enabled: true }], ...params.droppedMesh === true && { dropped: [{ kind: "tailscale", name: "备用" }] } }) });
  if (shared) {
    await base.Settings.update({ allowLan: true, tunnelSettings: JSON.stringify({ proxy: { user: "ann" } }) });
    await base.Settings.setSecret("tunnel.proxy.password", "secret");
  }
  if (params.heldFiles === true) withHeldFiles(api);
  if (params.regionGroups === true) withRegionGroups(api);
  if (params.globalAuto === true) await withGlobalAuto(api);
  if (params.nestedAuto === true) await withNestedAuto(api);
  if (params.untestedAndFailed === true) await withUntestedAndFailed(api);
  if (params.warp === true) await withWarp(api);
  if (params.warpRefused === true) {
    api.Networks.registerWarp = async (_via, _protocol, reset) => { if (reset) throw { code: "timeout", message: "timeout", retryable: true }; return { device: "4f2c91", registeredAtMs: Date.UTC(2026, 11, 3) }; };
    api.Networks.checkWarp = async () => { throw { code: "warp_unreachable", message: "WARP can't be reached", retryable: true }; };
  }
  if (params.connected === true) await api.Tunnel.connect();
  if (params.empty === true) await api.Accounts.signOut("example");
  return api;
}
