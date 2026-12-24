import type { Plan } from "../state/plans";
import { blankOf, blankSource } from "../state/planSources";
import { sampleSetSize } from "../fixtures/rules";
import { templateGroups, templateRules } from "../fixtures/template.generated";
import { computed, signal, Storage } from "nsh";
import type * as Api from "./types";

function channel<Value>() {
  const listeners = new Set<(value: Value) => void>();
  return {
    subscribe(callback: (value: Value) => void) {
      listeners.add(callback);
      return () => { listeners.delete(callback); };
    },
    emit(value: Value) { listeners.forEach(callback => callback(value)); },
  };
}

export function createFixture(): Api.OpenWeir {
  const now = () => Math.floor(Date.now() / 1000);
  const events = channel<Api.Event>();
  const preferences = signal<Api.SettingsView>({
    language: "system", appearance: "system", closeAction: "hide", launchAtLogin: false,
    tun: false, systemProxy: true, mixedPort: 7890, allowLan: false, tunStack: "profile",
    includeAllNetworks: false, warpProtocol: "auto", delayTest: "connect",
    urlTestInterval: 600, urlTestTimeout: 3, urlTestTolerance: 50,
    urlTestUrl: "http://www.gstatic.com/generate_204", sortByLatency: true, subscriptionAutoUpdate: false, subscriptionUpdateHours: 6, perAppMode: "off",
    perAppPackages: [], notifications: true, tunnelSettings: "{}", dnsSettings: "{}", networkSettings: "{}", desktopSettings: "{}",
  });
  const secrets = new Map<string, string>();
  const Settings: Api.Settings = {
    async settings() { return preferences; },
    async update(patch) {
      const changes = Object.entries(patch).filter(([, value]) => value != null);
      preferences.set({ ...preferences(), ...Object.fromEntries(changes) });
    },
    async secret(key) { return secrets.get(key) ?? null; },
    async setSecret(key, value) { if (value) secrets.set(key, value); else secrets.delete(key); },
    async loginItem() { return computed(() => ({ enabled: preferences().launchAtLogin, needsApproval: false })); },
    async setLaunchAtLogin(launchAtLogin) { await Settings.update({ launchAtLogin }); },
    async systemProxyAvailable() { return () => true; },
  };

  const started = signal(0);
  const mode = signal<Api.Mode>("rule");
  const selected = signal("Tokyo");
  const globalSelected = signal("DIRECT");
  const measuredAt = signal(0);
  const regions = [
    { code: "JP", name: "Tokyo", lon: 139.7, lat: 35.7 },
    { code: "SG", name: "Singapore", lon: 103.8, lat: 1.3 },
  ];
  const history = (rate: number) => Array.from({ length: 40 }, (_, index) => Math.round(rate * (1 + Math.sin(index) / 2)));
  const state = computed<Api.TunnelState>(() => {
    const { tun, systemProxy } = preferences();
    const up = started() ? 4096 : 0;
    const down = up * 16;
    return {
      phase: started() ? "connected" : "idle", mode: mode(), startedAtMs: started(),
      tunEnabled: tun, systemProxyEnabled: systemProxy, canTakeOver: false, coreAvailable: true,
      takeover: !started() ? "none" : tun ? "tun" : systemProxy ? "settings" : "none",
      traffic: { up, down, upTotal: up * 60, downTotal: down * 60 },
      history: { up: history(up), down: history(down) },
    };
  });
  const connections = channel<Api.ConnectionRow[]>();
  let rows: Api.ConnectionRow[] = [];
  const setRows = (next: Api.ConnectionRow[]) => { rows = next; connections.emit(rows); };
  const cursors = channel<Api.LogsCursor>();
  let cursor = { seq: 1, paused: false };
  let logs: Api.LogRow[] = [];
  let recording = false;
  const levels = ["debug", "info", "warning", "error"];
  let minimum: Api.LogLevel = "info";
  function log(message: string) {
    if (!recording || levels.indexOf(minimum) > 1) return;
    cursor = { ...cursor, seq: cursor.seq + 1 };
    logs.push({ seq: cursor.seq, level: "info", message, timeMs: Date.now() });
    if (!cursor.paused) cursors.emit(cursor);
  }
  const Tunnel: Api.Tunnel = {
    async state() { return state; },
    async connect() {
      started.set(Date.now());
      setRows([{ id: "sample", host: "example.org", network: "tcp", rule: "MATCH",
        chains: [selected()], process: "Browser", upload: 1024, download: 8192, up: 128,
        down: 512, startedAtMs: started(), source: "127.0.0.1", destination: "192.0.2.1", ruleEntryId: "default" }]);
      log("Connected");
    },
    async disconnect() { started.set(0); setRows([]); log("Disconnected"); },
    async toggle() { await (started() ? Tunnel.disconnect() : Tunnel.connect()); },
    async setMode(value) { mode.set(value); },
    async setTun(tun) { await Settings.update({ tun }); },
    async setSystemProxy(systemProxy) { await Settings.update({ systemProxy }); },
    async takeOver() { await Tunnel.connect(); },
    async flushDnsCache() {},
    async flushFakeIp() { if (!started()) throw { code: "not_running", message: "the core is not running", retryable: false }; },
    async deactivateExtension() { await Tunnel.disconnect(); },
    async refresh() {},
  };

  const origin = "https://example.org";
  const provider = { name: "Example", origin };
  const logoUrl = `${origin}/logo.svg`;
  const usage = { upload: 2048, download: 1048576, total: 1073741824, expire: now() + 2592000 };
  const account: Api.AccountRow = {
    ...provider, id: "example", account: "demo@example.org", state: "signedIn", active: 1,
    subscriptions: [{ id: 1, planId: "demo", name: "Demo", status: "active", usable: true, condition: "active", usage }],
  };
  const accounts = signal<Api.AccountsView>({ rows: [account] });
  const sample: Api.ProfileRow = {
    id: "demo", name: "Demo", kind: "provider", providerId: account.id, remoteId: 1, active: true, inPool: true, autoUpdate: true,
    hours: 24, updatedAt: now() - 7200, usage, proxyCount: 2, status: "active", condition: "active", updateFailed: false, latencyRevision: 0,
  };
  const profiles = signal<Api.ProfilesView>({ rows: [sample], active: sample.id });
  let nextId = 1;
  function publish(items: Api.ProfileRow[], active = profiles().active) {
    if (!items.some(item => item.id === active)) active = items[0]?.id ?? null;
    profiles.set({ active, rows: items.map(item => ({ ...item, active: item.id === active })) });
  }
  const links = new Map<string, string>();
  function add(kind: Api.ProfileKind, name: string, autoUpdate = false, hours = 24, inPool = true) {
    const id = String(nextId++);
    publish([...profiles().rows, { ...sample, providerId: null, remoteId: null, id, name, kind, autoUpdate, hours, inPool, usage: null, condition: null }]);
    return id;
  }
  function change(id: string, patch: Partial<Api.ProfileRow>) {
    publish(profiles().rows.map(row => row.id === id ? { ...row, ...patch } : row));
  }
  const template: Plan = { id: "default", name: "", builtin: true, groups: templateGroups, rules: templateRules };
  const extracted = (): Plan => ({
    id: "demo-rules", name: sample.name, builtin: false, readOnly: true, source: { id: sample.id, name: sample.name },
    groups: [{ name: "Proxy", key: "Proxy", type: "select", options: [], nodes: true }],
    rules: [{ kind: "DOMAIN-SUFFIX", value: "example.org", target: "Proxy" }, { kind: "MATCH", value: "", target: "DIRECT" }],
  });
  let saved = [template, extracted()];
  let current = "default";
  let made = 0;
  const refused = () => ({ code: "invalid_config", message: "invalid routing plan", retryable: false });
  const editable = (id: string) => { if (saved.find(item => item.id === id)?.readOnly) throw refused(); };
  function unlink(id: string) {
    const plan = saved.find(item => item.source?.id === id);
    if (!plan) return;
    saved = current === plan.id ? saved.map(item => item === plan ? { ...item, source: null, readOnly: false } : item) : saved.filter(item => item !== plan);
  }
  const Plans: Api.Plans = {
    async list() { return JSON.stringify({ plans: saved, current, template }); },
    async get(id) { return JSON.stringify(saved.find(item => item.id === id)); },
    async create(name, source, icon) {
      const id = `plan-${++made}`;
      const seed = source === blankSource ? blankOf(template) : saved.find(item => item.id === source) ?? template;
      saved.push({ ...seed, id, name, builtin: false, source: null, readOnly: false, icon: icon || seed.icon });
      return id;
    },
    async update(id, document) { editable(id); saved = saved.map(item => item.id === id ? JSON.parse(document) as Plan : item); },
    async delete(id) { editable(id); saved = saved.filter(item => item.id !== id || item.builtin); if (current === id) current = "default"; },
    async usePlan(id, sources) {
      const plan = id === "subscription" ? saved.find(item => item.source?.id === profiles().active) : saved.find(item => item.id === id);
      if (!plan) throw refused();
      current = plan.id;
      if (sources.length) publish(profiles().rows.map(row => ({ ...row, inPool: sources.includes(row.id) })), sources[0]);
    },
    async restore() { saved[0] = template; },
  };
  let manual: Record<string, unknown>[] = [];
  const edits = new Map<string, Map<string, Record<string, unknown>>>();
  const subscribed = (row: Api.ProfileRow) => Array.from({ length: row.proxyCount ?? 0 }, (_, index) => {
    const region = regions[index % regions.length];
    const name = `${region.name} ${String(Math.floor(index / regions.length) + 1).padStart(2, "0")}`;
    return index % 2
      ? { name, type: "trojan", server: `${region.code.toLowerCase()}-${index + 1}.example.net`, port: 443, password: "fixture-password", sni: `${region.code.toLowerCase()}.example.net` }
      : { name, type: "vless", server: `${region.code.toLowerCase()}-${index + 1}.example.net`, port: 443, uuid: "00000000-0000-4000-8000-000000000000", tls: true };
  });
  function proxiesOf(id: string): Record<string, unknown>[] {
    if (id === "manual") return manual;
    const row = profiles().rows.find(item => item.id === id);
    if (!row) throw { code: "not_found", message: "Profile not found", retryable: false };
    const edited = edits.get(id);
    return subscribed(row).map(node => edited?.get(node.name) ?? node);
  }
  function proxyNamed(id: string, name: string) {
    const found = proxiesOf(id).find(node => node.name === name);
    if (!found) throw { code: "not_found", message: "Node not found", retryable: false };
    return found;
  }
  function changeManual(name?: string, document?: string) {
    const rows = profiles().rows.filter(row => row.id !== "manual");
    const next = manual.filter(node => node.name !== name);
    if (document) {
      next.push(JSON.parse(document));
    }
    manual = next;
    if (manual.length) rows.push({ ...sample, ...profiles().rows.find(row => row.id === "manual"), id: "manual", kind: "manual", name: "我的节点", providerId: null, remoteId: null, usage: null, hasRules: false, autoUpdate: false, hours: 0, proxyCount: manual.length });
    publish(rows);
  }
  const delays = new Map<string, number>();
  const testedAt = new Map<string, number>();
  const Profiles: Api.Profiles = {
    async setInPool(id, inPool) { change(id, { inPool }); },
    async setEnabled(id, on) {
      const ids = profiles().rows.filter(row => row.id === id ? on : row.inPool).map(row => row.id);
      if (!ids.length) throw new Error("no_profile");
      await Plans.usePlan(current, ids);
    },
    async nodes(id) {
      return proxiesOf(id).map(node => ({ name: String(node.name), protocol: String(node.type), edited: !!edits.get(id)?.has(String(node.name)), editable: true,
        region: regions.find(region => String(node.name).startsWith(region.name))?.code ?? "", delayMs: delays.get(String(node.name)) ?? null,
        testedAt: testedAt.get(String(node.name)) ?? null }));
    },
    async test(id) {
      const at = Date.now();
      proxiesOf(id).forEach((node, index) => { delays.set(String(node.name), 40 + index * 12); testedAt.set(String(node.name), at); });
      change(id, { latencyRevision: (profiles().rows.find(row => row.id === id)?.latencyRevision ?? 0) + 1 });
      return { method: "connect", fallback: false };
    },
    async node(id, name) { return JSON.stringify(proxyNamed(id, name)); },
    async editNode(id, name, document) {
      proxyNamed(id, name);
      const edited = JSON.parse(document) as Record<string, unknown>;
      if (id === "manual" || edited.name !== name) throw { code: "invalid_config", message: "invalid node", retryable: false };
      edits.set(id, new Map(edits.get(id)).set(name, edited));
    },
    async restoreNode(id, name) {
      proxyNamed(id, name);
      edits.get(id)?.delete(name);
    },
    async addManualNode(document) { changeManual(undefined, document); },
    async editManualNode(name, document) { changeManual(name, document); },
    async removeManualNode(name) { changeManual(name); },
    async checkTemplate() { return "up to date"; },
    async view() { return profiles; },
    async importUrl(url, name, auto, hours, inPool) {
      const id = add("link", name || "Subscription", auto ?? true, hours ?? 24, inPool ?? true);
      links.set(id, url);
      if (url.endsWith("/mesh")) change(id, { meshSkipped: ["家里", "公司"] });
    },
    async importFile(path) { add("file", (path.split(/[\\/]/).pop() ?? "").replace(/(.)\.[^.]*$/, "$1") || "File"); },
    async importLinks(_text, name) { add("file", name); },
    async link(id) { return links.get(id) ?? null; },
    async edit(id, { name, url, autoUpdate, hours }) {
      if (url != null && links.has(id)) links.set(id, url);
      change(id, { ...(name != null && { name }), ...(autoUpdate != null && { autoUpdate }), ...(hours != null && { hours }) });
    },
    async update(id) { change(id, { updatedAt: now(), updateFailed: false }); },
    async activate(id) { publish(profiles().rows, id); },
    async setAutoUpdate(id, autoUpdate) { change(id, { autoUpdate }); },
    async removal(id) {
      const profile = profiles().rows.find(row => row.id === id);
      if (!profile) throw { code: "not_found", message: "Profile not found", retryable: false };
      return { profile, active: profile.active, successor: profiles().rows.find(row => row.id !== id) };
    },
    async remove(id) { unlink(id); edits.delete(id); publish(profiles().rows.filter(row => row.id !== id)); },
  };
  class SignInFlow implements Api.SignInFlow {
    private disposed = false;
    private check() {
      if (this.disposed) throw { code: "cancelled", message: "Sign-in cancelled", retryable: false };
    }
    async probe() { this.check(); return { ...provider, methods: ["password", "email"], captcha: [], captchaWidget: false, codeLength: 6 }; }
    async verifyCaptcha() { this.check(); return Date.now() / 1000 + 300; }
    async signInPassword(): Promise<Api.Step> { this.check(); return { kind: "twoFactor", methods: ["totp"] }; }
    async sendEmailCode() { this.check(); }
    async signInEmailCode(): Promise<Api.Step> { return this.verifyTwoFactor(); }
    async verifyTwoFactor(): Promise<Api.Step> {
      this.check(); return { kind: accounts().rows.length ? "replace" : "confirm", methods: [] };
    }
    async complete(replace: boolean) {
      this.check();
      if (!replace && accounts().rows.length) throw { code: "conflict", message: "Already signed in", retryable: false };
      accounts.set({ rows: [account] });
      if (!profiles().rows.some(row => row.id === sample.id)) {
        if (!saved.some(item => item.id === extracted().id)) saved.push(extracted());
        publish([...profiles().rows, sample]);
      }
      this.dispose();
      return { provider: account, profiles: profiles() };
    }
    dispose() { this.disposed = true; }
  }
  const Accounts: Api.Accounts = {
    SignInFlow, async view() { return accounts; }, async directory() { return [{ ...provider, logo: logoUrl }]; },
    async logo(url) {
      return url === logoUrl ? "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI+PGNpcmNsZSBjeD0iMTIiIGN5PSIxMiIgcj0iMTAiIGZpbGw9IiM0ZjQ2ZTUiLz48L3N2Zz4=" : null;
    },
    async sync(id) { accounts.set({ rows: accounts().rows.map(row => row.id === id ? { ...row, syncedAt: now() } : row) }); },
    async syncAll() { await Accounts.sync(account.id); },
    async signOutRemoval() {
      return { provider: account, profiles: profiles().rows.filter(row => row.id === sample.id),
        active: profiles().active === sample.id, successor: profiles().rows.find(row => row.id !== sample.id) };
    },
    async signOut() { accounts.set({ rows: [] }); await Profiles.remove(sample.id); },
    async use() { await Profiles.activate(sample.id); },
    securityUrl: () => `${origin}/security`, devicesUrl: () => `${origin}/devices`,
  };
  const backup = signal<Api.BackupView>({ targets: [], icloudAvailable: true, busy: false });
  const info = () => ({ legacy: false, createdAt: now(), device: "Demo", appVersion: "0.1.0", profiles: profiles().rows.length, plans: 0 });
  const entries = new Map<string, Api.BackupEntry[]>();
  function enable(id: string, provider: string) {
    if (!backup().targets.some(target => target.id === id)) {
      backup.set({ ...backup(), targets: [...backup().targets, { id, provider, account: "Demo" }] });
    }
  }
  const restored = async () => events.emit({ kind: "restoreCompleted" });
  const Activity: Api.Activity = {
    onConnections(callback) { callback(rows); return connections.subscribe(callback); },
    async closeConnection(id) { setRows(rows.filter(row => row.id !== id)); }, async closeAll() { setRows([]); },
    logs(since, level, query) {
      return { rows: logs.filter(row => row.seq > since && levels.indexOf(row.level) >= levels.indexOf(level)
        && row.message.toLowerCase().includes(query.toLowerCase())), nextSeq: cursor.seq, truncated: false };
    },
    onLogs(callback) { callback(cursor); return cursors.subscribe(callback); },
    async setLogLevel(level) { minimum = level; },
    async setRecording(on) {
      recording = on;
      if (!on) logs = logs.filter(row => levels.indexOf(row.level) > 1);
    },
    pauseLogs(paused) { cursor = { ...cursor, paused }; cursors.emit(cursor); },
    clearLogs() { logs = []; cursors.emit(cursor); },
    exportLogs(level, query) { return Activity.logs(0, level, query).rows.map(row => row.message).join("\n"); },
  };
  let kept = 0;
  const size = (bytes: number) => bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
  return {
    Tunnel, Profiles, Plans, Accounts, Settings, Activity,
    App: {
      setForeground() {}, setPage() {}, onEvent: events.subscribe,
      handleLink(raw) { return raw.startsWith("openweir://install") ? { kind: "install", handle: "demo" } : { kind: "ignored" }; },
      async quit() { return "quit"; },
    },
    Home: {
      async panel() {
        return computed<Api.HomePanel>(() => {
          const global = mode() === "global";
          const now = global ? globalSelected() : selected();
          return { source: started() ? "kernel" : "configuration", mode: mode(), groups: mode() === "direct" ? [] : [{
            name: global ? "GLOBAL" : "Proxy", kind: "Selector", now, follow: null, applying: false, selectable: true, others: global ? ["DIRECT"] : [],
            regions: regions.map(({ code, name }, index) => ({ code, nodes: [{ name, kind: "Proxy",
              selected: name === now, delayMs: measuredAt() ? [147, 64][index] : null, testedAt: measuredAt() || null }] })),
          }] };
        });
      },
      async selectProxy(group, proxy) { (group === "GLOBAL" ? globalSelected : selected).set(proxy); },
      async delayProgress() { return () => ({ done: 0, total: 0 }); },
      async chooseRegion(group, region) {
        const node = regions.find(item => item.code === region);
        if (node) (group === "GLOBAL" ? globalSelected : selected).set(node.name);
      },
      async testNodes() { return this.testDelays(); },
      async testDelays() {
        measuredAt.set(Date.now());
        const method = preferences().delayTest;
        return { method: started() ? method : "tcp", fallback: !started() && method !== "tcp" };
      },
      regions: () => regions, async flag() { return null; },
      async localPlace() { return () => ({ ip: "192.0.2.10", countryCode: "JP", city: "Tokyo", longitude: 139.7, latitude: 35.7 }); },
      async exitPlaces() { return () => []; },
    },
    Backup: {
      async view() { return backup; }, async exportFile() {},
      async inspectFile(path) { return { ...info(), legacy: path.includes("legacy") }; },
      restoreFile: restored, restore: restored,
      async enableICloud() { enable("icloud", "icloud"); },
      async signInGoogle() { enable("google-drive", "google_drive"); },
      async signOutGoogle() { await this.disableTarget("google-drive"); },
      async disableTarget(id) { backup.set({ ...backup(), targets: backup().targets.filter(target => target.id !== id) }); },
      async backupNow() {
        if (!backup().targets.length) return;
        for (const { id } of backup().targets) {
          entries.set(id, [{ id: String(nextId++), info: info(), size: 4096 }, ...entries.get(id) ?? []]);
        }
        backup.set({ ...backup(), targets: backup().targets.map(target => ({ ...target, lastBackupAt: now() })) });
      },
      async list(id) { return entries.get(id) ?? []; }, async deleteAll(id) { entries.delete(id); },
    },
    Routing: {
      async rules() { return []; },
      async test() { return { matched: false, index: -1, kind: "", payload: "", target: "", chain: [], resolvedIp: "" }; },
      async ruleSets() {
        const names = new Set(templateRules.filter(rule => rule.kind === "RULE-SET").map(rule => rule.value));
        const sizes = [...names].map(name => ({ name, count: sampleSetSize(name) }));
        return () => sizes;
      },
    },
    Networks: {
      async status() { return []; }, async login() { return ""; },
      async registerWarp() { return { device: "7c1e08", registeredAtMs: Date.now() }; },
      async checkWarp() { return { ip: "203.0.113.24", country: "JP", city: "Tokyo", delayMs: 96 }; },
      async listVpnGate(_via, countries, count) {
        return countries.slice(0, count).map(country => ({ name: `vpn-${country}`, country, latency: 42 }));
      },
      async forgetExits() {},
    },
    About: {
      versions: () => ({ app: "0.1.0", core: "fixture", service: "fixture" }),
      releaseNotes: () => [], updateFeeds: () => [], parseReleaseNotes: () => [], appStoreId: () => null, releaseDownloads: () => [],
      storeRelease: async () => null,
      async exportDiagnostics() {}, async exportCrashReports() {}, async crashReports() { return []; }, async clearCrashReports() {},
    },
    Files: {
      exportPath: async name => `/tmp/export/${name}`, async writeText() {}, readText: async () => "",
      keep: async name => `/tmp/picked/${++kept}/${name}`, async discard() {}, async clear() {},
    },
    I18n: {
      async language() { return computed(() => { const value = preferences().language; return value === "system" ? "en-US" : value; }); },
      t: (key, args) => key.replace(/\{(\w+)\}/g, (match, name) => args?.[name] ?? match),
      errorText: error => error.message || error.code,
      format: {
        size, rate: bytes => `${size(bytes)}/s`, uptime: seconds => `${Math.floor(seconds / 60)}m ${seconds % 60}s`,
        latency: ms => ms == null ? { text: "—", level: "unknown" } : { text: `${ms} ms`, level: ms < 100 ? "good" : ms < 250 ? "fair" : "poor" },
        date: ts => new Date(ts * 1000).toISOString().slice(0, 10), ago: ts => `${Math.max(0, now() - ts)}s ago`,
      },
    },
    Desktop: {
      async tray() { return computed(() => ({ connected: !!started(), items: [{ id: "toggle", label: started() ? "Disconnect" : "Connect", enabled: true, checked: !!started() }] })); },
      closeRequested: () => preferences().closeAction, launchedAtLogin: false,
    },
  };
}

export function withRegionGroups(api: Api.OpenWeir, applyAfterMs = 1500) {
  const now = signal<Record<string, string>>({ Proxy: "Auto", Auto: "Singapore 01", "JP-Auto": "Tokyo 01", "SG-Auto": "Singapore 01", "US-Auto": "Los Angeles 01" });
  const testedAt = Date.now() - 2 * 60_000;
  const tokyo = { code: "JP", nodes: [{ name: "Tokyo 01", kind: "Vless", selected: false, delayMs: 147, testedAt }] };
  const singapore = { code: "SG", nodes: [{ name: "Singapore 01", kind: "Trojan", selected: false, delayMs: 64, testedAt },
    { name: "Singapore 02", kind: "Trojan", selected: false, delayMs: 88, testedAt }] };
  const states = { code: "US", nodes: [{ name: "Los Angeles 01", kind: "Hysteria2", selected: false, delayMs: 182, testedAt }] };
  const panel = computed<Api.HomePanel>(() => ({ source: "kernel", mode: "rule", groups: [
    { name: "Proxy", kind: "Selector", now: now().Proxy, selectable: true, autoMember: "Auto", regions: [tokyo, singapore], others: ["JP-Auto", "SG-Auto", "US-Auto", "DIRECT"], follow: null, applying: false },
    { name: "Auto", kind: "URLTest", now: now().Auto, selectable: false, regions: [tokyo, singapore, states], others: [], follow: null, applying: false },
    { name: "JP-Auto", kind: "URLTest", now: now()["JP-Auto"], selectable: false, regions: [tokyo], others: [], follow: null, applying: false },
    { name: "SG-Auto", kind: "URLTest", now: now()["SG-Auto"], selectable: false, regions: [singapore], others: [], follow: null, applying: false },
    { name: "US-Auto", kind: "URLTest", now: now()["US-Auto"], selectable: false, regions: [states], others: [], follow: null, applying: false },
  ] }));
  const known = api.Home.regions();
  api.Home.regions = () => [...known, { code: "US", name: "United States", lon: -118.2, lat: 34.1 }];
  api.Home.panel = async () => panel;
  api.Home.selectProxy = (group, proxy) => new Promise(resolve => setTimeout(() => { now.update(previous => ({ ...previous, [group]: proxy })); resolve(); }, applyAfterMs));
}

export async function withGlobalAuto(api: Api.OpenWeir) {
  const tunnel = await api.Tunnel.state();
  const now = signal<Record<string, string>>({ GLOBAL: "DIRECT", Proxy: "Auto", Auto: "Tokyo 01", "JP-Auto": "Tokyo 01", "SG-Auto": "Singapore 01" });
  const testedAt = Date.now() - 2 * 60_000;
  const tokyo = { code: "JP", nodes: [{ name: "Tokyo 01", kind: "Vless", selected: false, delayMs: 147, testedAt }] };
  const singapore = { code: "SG", nodes: [{ name: "Singapore 01", kind: "Trojan", selected: false, delayMs: 64, testedAt },
    { name: "Singapore 02", kind: "Trojan", selected: false, delayMs: 88, testedAt }] };
  const automatic = (name: string, regions: Api.Region[]): Api.Group =>
    ({ name, kind: "URLTest", now: now()[name], selectable: false, regions, others: [], follow: null, applying: false });
  const panel = computed<Api.HomePanel>(() => {
    const { mode, phase } = tunnel();
    const groups = mode === "direct" ? [] : [
      mode === "global"
        ? { name: "GLOBAL", kind: "Selector", now: now().GLOBAL, selectable: true, autoMember: "Auto", regions: [tokyo, singapore], others: ["DIRECT", "Proxy", "JP-Auto", "SG-Auto"], follow: null, applying: false }
        : { name: "Proxy", kind: "Selector", now: now().Proxy, selectable: true, autoMember: "Auto", regions: [tokyo, singapore], others: ["JP-Auto", "SG-Auto", "DIRECT"], follow: null, applying: false },
      automatic("Auto", [tokyo, singapore]), automatic("JP-Auto", [tokyo]), automatic("SG-Auto", [singapore]),
    ];
    return { source: phase === "connected" ? "kernel" : "configuration", mode, groups };
  });
  api.Home.panel = async () => panel;
  api.Home.selectProxy = async (group, proxy) => { now.update(previous => ({ ...previous, [group]: proxy })); };
}

export async function withUntestedAndFailed(api: Api.OpenWeir) {
  const tunnel = await api.Tunnel.state();
  const now = signal<Record<string, string>>({ GLOBAL: "DIRECT", Proxy: "Tokyo 01" });
  const testedAt = Date.now() - 2 * 60_000;
  const tokyo = { code: "JP", nodes: [{ name: "Tokyo 01", kind: "Vless", selected: false, delayMs: null, testedAt: null }] };
  const singapore = { code: "SG", nodes: [{ name: "Singapore 01", kind: "Trojan", selected: false, delayMs: 0, testedAt },
    { name: "Singapore 02", kind: "Trojan", selected: false, delayMs: 88, testedAt }] };
  const panel = computed<Api.HomePanel>(() => {
    const { mode, phase } = tunnel();
    const name = mode === "global" ? "GLOBAL" : "Proxy";
    const groups = mode === "direct" ? [] : [{ name, kind: "Selector", now: now()[name], selectable: true, regions: [tokyo, singapore], others: ["DIRECT"], follow: null, applying: false }];
    return { source: phase === "connected" ? "kernel" : "configuration", mode, groups };
  });
  api.Home.panel = async () => panel;
  api.Home.selectProxy = async (group, proxy) => { now.update(previous => ({ ...previous, [group]: proxy })); };
}

export async function withNestedAuto(api: Api.OpenWeir) {
  const tunnel = await api.Tunnel.state();
  const now = signal<Record<string, string>>({ GLOBAL: "Auto", Proxy: "Auto", Auto: "Pick", Pick: "Singapore 01" });
  const delays = signal<Record<string, number>>({});
  const node = (name: string, kind: string) =>
    ({ name, kind, selected: false, delayMs: delays()[name] ?? null, testedAt: delays()[name] === undefined ? null : Date.now() });
  const panel = computed<Api.HomePanel>(() => {
    const { mode, phase } = tunnel();
    const singapore = { code: "SG", nodes: [node("Singapore 01", "Snell")] };
    const tokyo = { code: "JP", nodes: [node("Tokyo 01", "Vless")] };
    const main = mode === "global"
      ? { name: "GLOBAL", kind: "Selector", now: now().GLOBAL, selectable: true, autoMember: "Auto", regions: [singapore, tokyo], others: ["DIRECT", "Proxy", "Pick"], follow: null, applying: false }
      : { name: "Proxy", kind: "Selector", now: now().Proxy, selectable: true, autoMember: "Auto", regions: [singapore, tokyo], others: ["Pick", "DIRECT"], follow: null, applying: false };
    const groups = mode === "direct" ? [] : [main,
      { name: "Auto", kind: "URLTest", now: now().Auto, selectable: false, regions: [tokyo], others: ["Pick"], follow: null, applying: false },
      { name: "Pick", kind: "Selector", now: now().Pick, selectable: true, regions: [singapore, tokyo], others: [], follow: null, applying: false }];
    return { source: phase === "connected" ? "kernel" : "configuration", mode, groups };
  });
  api.Home.panel = async () => panel;
  api.Home.selectProxy = async (group, proxy) => { now.update(previous => ({ ...previous, [group]: proxy })); };
  const measure = api.Home.testDelays.bind(api.Home);
  api.Home.testDelays = async group => {
    delays.set({ "Singapore 01": 64, "Tokyo 01": 147 });
    now.update(previous => ({ ...previous, Auto: "Pick" }));
    return measure(group);
  };
}

/** WARP is on: a member of the groups chosen by hand, and of the global group. */
export async function withWarp(api: Api.OpenWeir, saved: { via?: string; enabled?: boolean } = {}) {
  await api.Settings.update({ networkSettings: JSON.stringify({ networks: [],
    warp: { enabled: true, via: "Auto", protocol: "masque-h2", registered: { date: "2026-12-03", device: "4f2c91" }, ...saved } }) });
  const [tunnel, settings] = [await api.Tunnel.state(), await api.Settings.settings()];
  const warpExit = "WARP 出口";
  const now = signal<Record<string, string>>({ GLOBAL: "Auto", Proxy: "Auto", Netflix: "Proxy", Auto: "Singapore 01" });
  const testedAt = Date.now() - 2 * 60_000;
  const tokyo = { code: "JP", nodes: [{ name: "Tokyo 01", kind: "Vless", selected: false, delayMs: 147, testedAt }] };
  const singapore = { code: "SG", nodes: [{ name: "Singapore 01", kind: "Trojan", selected: false, delayMs: 64, testedAt }] };
  const panel = computed<Api.HomePanel>(() => {
    const { mode, phase } = tunnel();
    const { enabled, via } = JSON.parse(settings().networkSettings).warp as { enabled: boolean; via: string };
    const manual = (name: string, others: string[], autoMember: string | null = "Auto"): Api.Group => {
      const kept = now()[name] === warpExit && !enabled ? autoMember ?? others[0] : now()[name];
      return { name, kind: "Selector", now: kept, selectable: true, autoMember, regions: [tokyo, singapore], others, follow: null, applying: false,
        warp: enabled ? { name: warpExit, delayMs: 41, available: name !== (via === "proxy" ? "Proxy" : via) } : null };
    };
    const groups = mode === "direct" ? [] : [
      ...mode === "global" ? [manual("GLOBAL", ["DIRECT", "Proxy", "Netflix"])] : [],
      manual("Proxy", ["DIRECT"]), manual("Netflix", ["Proxy", "DIRECT"]),
      { name: "Auto", kind: "URLTest", now: now().Auto, selectable: false, regions: [tokyo, singapore], others: [], follow: null, applying: false },
    ];
    return { source: phase === "connected" ? "kernel" : "configuration", mode, groups };
  });
  api.Home.panel = async () => panel;
  api.Home.selectProxy = async (group, proxy) => { now.update(previous => ({ ...previous, [group]: proxy })); };
}

/** A picked file is readable until it is discarded, as in the business layer; the app's storage lists the paths kept, for a test to read. */
export function withHeldFiles(api: Api.OpenWeir) {
  let held: string[] = [];
  const show = (next: string[]) => { held = next; return Storage.setItem("held", JSON.stringify(held)); };
  const read = (path: string) => {
    if (path.startsWith("/tmp/picked/") && !held.includes(path)) throw { code: "file_unreadable", message: path, retryable: false };
  };
  const { Files, Backup, Profiles } = api;
  const { keep } = Files;
  Files.keep = async (name, data) => {
    const path = await keep(name, data);
    await show([...held, path]);
    return path;
  };
  Files.discard = path => show(held.filter(item => item !== path));
  Files.clear = () => show([]);
  const { inspectFile, restoreFile } = Backup;
  Backup.inspectFile = async path => {
    read(path);
    if (path.includes("broken")) throw { code: "not_a_backup", message: "not a backup", retryable: false };
    return inspectFile(path);
  };
  Backup.restoreFile = async (path, mode) => { read(path); return restoreFile(path, mode); };
  const { importFile } = Profiles;
  Profiles.importFile = async path => { read(path); return importFile(path); };
}
