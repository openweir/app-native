import { cleanup, computed, effect, openUrl, Picker, setColorScheme, signal, untracked } from "nsh";
import { confirmAction, createFeedback } from "../../ui/Feedback";
import type { Platform } from "../../ui/skin";
import type * as Api from "../api/types";
import { defaults, settingsFixtures, type Backup, type Preferences, type SettingsScenario } from "../fixtures/settings";
import { business, BusinessError, call, codeOf } from "../live";
import { exportFile, exportStamp, keepFile, type Exported } from "./export";
import { profileView } from "./subscriptions";

function preferencesOf(view: Api.SettingsView | undefined): Preferences {
  if (!view) return { ...defaults };
  return { ...defaults, appearance: view.appearance, language: view.language, notifications: view.notifications, login: view.launchAtLogin,
    background: view.closeAction === "hide",
    tun: view.tun, proxy: view.systemProxy, networks: view.includeAllNetworks, lan: view.allowLan, port: view.mixedPort, latency: view.delayTest,
    stack: view.tunStack === "system" || view.tunStack === "mixed" ? view.tunStack : "config",
    routing: view.perAppMode === "include" ? "only" : view.perAppMode === "exclude" ? "exclude" : "all", apps: view.perAppPackages };
}
function patchOf(patch: Partial<Preferences>): Api.SettingsPatch {
  const { appearance, language, notifications, login, background, tun, proxy, networks, lan, port, latency, stack, routing, apps } = patch;
  return { appearance, language, notifications, launchAtLogin: login, closeAction: background === undefined ? undefined : background ? "hide" : "quit",
    tun, systemProxy: proxy, includeAllNetworks: networks, allowLan: lan,
    mixedPort: port, delayTest: latency, tunStack: stack === undefined ? undefined : stack === "config" ? "profile" : stack,
    perAppMode: routing === undefined ? undefined : routing === "only" ? "include" : routing === "exclude" ? "exclude" : "off", perAppPackages: apps };
}
// Login Items & Extensions, where macOS asks to allow the network extension.
const extensionSettings = "x-apple.systempreferences:com.apple.LoginItems-Settings.extension";
// The largest file the backup format reads.
const backupLimit = 64 << 20;
async function pickToPath(api: Api.OpenWeir) {
  const [picked] = await Picker.pickFiles({ maxSize: backupLimit });
  if (!picked) return null;
  if (!picked.file) throw new BusinessError("too_large");
  return { path: await keepFile(api, picked.name, await picked.file.arrayBuffer()), name: picked.name };
}

export function businessSettings(api: Api.OpenWeir, failed: (error: unknown) => void, platform: Platform) {
  const drive = platform !== "ios" && platform !== "macos";
  const view = signal<{ read: Api.Accessor<Api.SettingsView> } | null>(null);
  const targets = signal<{ read: Api.Accessor<Api.BackupView> } | null>(null);
  const overlay = signal<Partial<Preferences>>({});
  const opened = Promise.all([
    api.Settings.settings().then(read => view.set({ read })),
    api.Backup.view().then(read => targets.set({ read })),
  ]);
  const cloud = () => targets()?.read().targets.find(target => target.provider === (drive ? "google_drive" : "icloud"));
  const targetId = () => {
    const target = cloud();
    if (!target) throw new BusinessError("cloud_unavailable");
    return target.id;
  };
  const entries = signal<Api.BackupEntry[]>([]);
  const listCloud = async () => {
    const id = cloud()?.id;
    entries.set(id ? await call(() => api.Backup.list(id)) : []);
  };
  let file: { path: string; backup: Backup; copied: boolean } | null = null;
  const discard = (path: string) => api.Files.discard(path).catch(error => console.error(String(error)));
  const releaseBackup = async () => {
    const held = file;
    file = null;
    if (held?.copied) await discard(held.path);
  };
  const backupOf = (name: string, info: Api.FileInfo, settings: Preferences): Backup =>
    ({ name, records: Array.from({ length: info.profiles }, (_, index) => String(index)), settings, modified: info.createdAt * 1000 });
  const reports = signal(false);
  const readReports = () => api.About.crashReports().then(list => reports.set(list.length > 0), () => reports.set(false));
  const tunnel = signal<{ read: Api.Accessor<Api.TunnelState> } | null>(null);
  void api.Tunnel.state().then(read => tunnel.set({ read }), () => undefined);
  const connected = computed(() => tunnel()?.read().phase === "connected");
  // On desktop the reports are the core's, which may answer only once connected.
  effect(() => { if (connected()) untracked(() => void readReports()); });
  const versions = api.About.versions();
  const notes = api.About.releaseNotes();
  const snapshot = () => {
    const settings = { ...preferencesOf(view()?.read()), ...overlay() };
    return {
      local: { name: "OpenWeir", records: profileView().rows.map(row => row.name), settings, modified: Date.now() },
      cloud: entries().map(entry => backupOf(entry.id, entry.info, settings)),
      signedIn: !!cloud(), running: true, reports: reports(), version: versions.app, notes, applications: [],
      lastBackupAt: cloud()?.lastBackupAt ?? null, lastBackupError: cloud()?.lastError ?? null,
    };
  };
  return {
    snapshot,
    readReports,
    async loadSettings() {
      await opened;
      await Promise.all([listCloud().catch(failed), readReports()]);
      return snapshot();
    },
    saveSettings(patch: Partial<Preferences>) {
      overlay.update(current => ({ ...current, ...patch }));
      void call(() => api.Settings.update(patchOf(patch))).catch(failed)
        .finally(() => overlay.update(current => Object.fromEntries(Object.entries(current).filter(([key]) => !(key in patch)))));
      return snapshot();
    },
    /** Resolves once the local proxy is closed to the network. */
    async stopSharing() { await call(() => api.Settings.update({ allowLan: false })); },
    async selectBackup(_legacy: boolean, opened?: string) {
      const picked = opened ? { path: opened, name: opened.split(/[\\/]/).pop() ?? opened } : await pickToPath(api);
      if (!picked) throw new BusinessError("cancelled");
      const copied = !opened;
      try {
        const info = await call(() => api.Backup.inspectFile(picked.path));
        const backup = backupOf(picked.name, info, snapshot().local.settings);
        await releaseBackup();
        file = { path: picked.path, backup, copied };
        return backup;
      } catch (error) {
        if (copied) await discard(picked.path);
        throw error;
      }
    },
    releaseBackup,
    async restoreBackup(backup: Backup, replace: boolean) {
      const mode = replace ? "replace" : "merge";
      if (file && backup === file.backup) {
        try { await call(() => api.Backup.restoreFile(file!.path, mode)); }
        finally { await releaseBackup(); }
      } else await call(() => api.Backup.restore(targetId(), backup.name, mode));
      return snapshot();
    },
    async createBackup(destination: "cloud" | "file") {
      if (destination === "cloud") {
        await call(() => api.Backup.backupNow());
        await listCloud();
        return destination;
      }
      return exportFile(api, `openweir-${exportStamp()}.owbak`, path => api.Backup.exportFile(path));
    },
    async setCloudSession(active: boolean) {
      if (drive) await call(() => active ? api.Backup.signInGoogle() : api.Backup.signOutGoogle());
      else await call(() => active ? api.Backup.enableICloud() : api.Backup.disableTarget(targetId()));
      targets.set({ read: await api.Backup.view() });
      await listCloud();
      if (!active) entries.set([]);
    },
    async deleteCloudBackups() {
      await call(() => api.Backup.deleteAll(targetId()));
      entries.set([]);
    },
    async controlService(_action: "restart" | "enable" | "disable" | "uninstall") {},
    async clearReports() {
      try { await call(() => api.About.clearCrashReports()); }
      finally { await readReports(); }
    },
    exportReport(kind: "diagnostics" | "crashes") {
      return kind === "diagnostics"
        ? exportFile(api, `openweir-diagnostics-${exportStamp()}.json`, path => api.About.exportDiagnostics(path))
        : exportFile(api, `openweir-crashes-${exportStamp()}.txt`, path => api.About.exportCrashReports(path));
    },
    async openSystem() {
      if (platform !== "macos" || !(await openUrl(extensionSettings)).opened) throw new BusinessError("unsupported_method");
    },
  };
}
import { chooseLanguage, common, language, translate } from "../strings/feedback";
import { settings } from "../strings/settings";

export type SettingsSource = ReturnType<typeof businessSettings>;
export type SettingsAdapter = (base: SettingsSource, api: Api.OpenWeir, failed: (error: unknown) => void) => SettingsSource;

export function createSettings(platform: Platform, scenario: SettingsScenario = "ready", adapt?: SettingsAdapter) {
  const layer = business();
  const failed = (error: unknown) => feedback.show({ error: true,
    message: !(error instanceof BusinessError) ? shared("failed") : codeOf(error.cause) === "too_large" ? text("tooLarge") : error.message });
  const live = layer ? businessSettings(layer, failed, platform) : null;
  const api = layer && live ? adapt ? adapt(live, layer, failed) : live : settingsFixtures(platform, scenario);
  const snapshot = signal(api.snapshot());
  if (layer) {
    effect(() => snapshot.set(api.snapshot()));
    effect(() => {
      const { language: chosen, appearance } = snapshot().local.settings;
      if (untracked(language) !== chosen) chooseLanguage(chosen);
      setColorScheme(appearance);
    });
  }
  const prefs = () => snapshot().local.settings;
  const text = (key: keyof typeof settings) => translate(prefs().language, settings[key]);
  const shared = (key: keyof typeof common) => translate(prefs().language, common[key]);
  const phase = signal<"loading" | "ready" | "error">("loading");
  const feedback = createFeedback();
  const busy = signal(false);
  const port = signal(String(prefs().port));
  const invalid = signal(false);
  const backups = signal<Backup[]>([]);
  const chosen = signal(0);
  const mode = signal<"merge" | "replace">("merge");
  let disposed = false;
  cleanup(() => { disposed = true; });
  const wait = () => new Promise<void>(resolve => setTimeout(resolve, 300));
  async function load() {
    phase.set("loading");
    await wait();
    if (disposed) return;
    try {
      snapshot.set(await api.loadSettings());
      phase.set("ready");
    } catch { phase.set("error"); }
  }
  void load();
  function save(patch: Partial<Preferences>) {
    snapshot.set(api.saveSettings(patch));
    if (patch.appearance) setColorScheme(patch.appearance);
  }
  async function stopSharing() {
    try { await api.stopSharing(); snapshot.set(api.snapshot()); return true; }
    catch (error) { failed(error); return false; }
  }
  function savePort() {
    const value = Number(port());
    invalid.set(!/^\d+$/.test(port()) || value < 1 || value > 65535);
    if (!invalid()) save({ port: value });
  }
  async function run<Result>(operation: () => Promise<Result>, message: string | ((result: Result) => string)) {
    if (busy()) return;
    busy.set(true);
    feedback.show({ busy: true, message: shared("working") });
    try {
      await wait();
      if (disposed) return;
      const result = await operation();
      snapshot.set(api.snapshot());
      const done = typeof message === "string" ? message : message(result);
      if (done) feedback.show({ message: done });
      else feedback.dismiss();
    } catch (error) {
      if (error instanceof BusinessError && error.cause === "cancelled") feedback.dismiss();
      else failed(error);
    }
    finally { busy.set(false); }
  }
  const exported = (destination: Exported) => destination === "documents" ? shared("exported") : "";
  async function ask(key: keyof typeof settings, impact: keyof typeof settings, operation: () => Promise<unknown>, message: string) {
    if (!busy() && await confirmAction(prefs().language, text(key) + text("ask"), text(impact), text(key))) await run(operation, message);
  }
  async function select(source: "fromFile" | "legacy" | "cloud", path?: string) {
    if (busy()) return;
    mode.set("merge");
    chosen.set(0);
    if (source === "cloud") backups.set(snapshot().cloud);
    else await run(async () => { backups.set([await api.selectBackup(source === "legacy", path)]); }, "");
  }
  function cancelRestore() {
    if (!backups().length) return;
    backups.set([]);
    void api.releaseBackup();
  }
  async function restore() {
    if (busy()) return;
    const backup = backups()[chosen()];
    const replace = mode() === "replace";
    backups.set([]);
    if (replace && !await confirmAction(prefs().language, text("replace") + text("ask"), text("replaceHint"), text("replace")) || busy()) return api.releaseBackup();
    await run(async () => {
      const result = await api.restoreBackup(backup, replace);
      port.set(String(result.local.settings.port));
      invalid.set(false);
      setColorScheme(result.local.settings.appearance);
    }, text("restored"));
  }
  return { phase, load, text, shared, feedback, busy, snapshot, prefs, save, stopSharing, port, invalid, savePort,
    backups, chosen, mode, select, restore, cancelRestore,
    backup: (destination: "file" | "cloud") => run(() => api.createBackup(destination), done => done === "cloud" ? text("success") : exported(done)),
    session: (active: boolean) => active ? run(() => api.setCloudSession(true), text("cloudOn"))
      : ask("signOut", "signedOutHint", () => api.setCloudSession(false), text("cloudOff")),
    remove: () => ask("remove", "irreversible", api.deleteCloudBackups, text("removed")),
    service: (key: "enable" | "restart" | "disable" | "uninstall") => key === "enable" ? run(() => api.controlService(key), text("enabled"))
      : ask(key, "interrupt", () => api.controlService(key), text(({ restart: "restarted", disable: "disabled", uninstall: "uninstalled" } as const)[key])),
    readReports: () => void api.readReports(),
    clearReports: () => ask("clearCrash", "irreversible", api.clearReports, text("crashCleared")),
    report: async (kind: "diagnostics" | "crashes") => {
      const label = text(kind === "diagnostics" ? "exportDiagnostics" : "exportCrashes");
      if (!busy() && await confirmAction(prefs().language, label + text("ask"), text(kind === "diagnostics" ? "privacy" : "crashPrivacy"), label, false)) {
        await run(() => api.exportReport(kind), exported);
      }
    },
    system: () => run(() => api.openSystem(), ""),
  };
}
