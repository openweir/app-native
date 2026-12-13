import { cleanup, setColorScheme, signal } from "nsh";
import { confirmAction, createFeedback } from "../../ui/Feedback";
import type { Platform } from "../../ui/FormControls";
import { settingsFixtures, type Backup, type Preferences, type SettingsScenario } from "../fixtures/settings";
import { common, translate } from "../strings/feedback";
import { settings } from "../strings/settings";

export function createSettings(platform: Platform, scenario: SettingsScenario = "ready") {
  const api = settingsFixtures(platform, scenario);
  const snapshot = signal(api.snapshot());
  const prefs = () => snapshot().local.settings;
  const text = (key: keyof typeof settings) => translate(prefs().language, settings[key]);
  const shared = (key: keyof typeof common) => translate(prefs().language, common[key]);
  const phase = signal<"loading" | "ready" | "error">("loading");
  const feedback = createFeedback();
  const busy = signal(false);
  const port = signal(String(prefs().port));
  const invalid = signal(false);
  const available = signal(false);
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
  function savePort() {
    const value = Number(port());
    invalid.set(!/^\d+$/.test(port()) || value < 1 || value > 65535);
    if (!invalid()) save({ port: value });
  }
  async function run(operation: () => Promise<unknown>, message = text("simulated")) {
    if (busy()) return;
    busy.set(true);
    feedback.show({ busy: true, message: shared("working") });
    try {
      await wait();
      if (disposed) return;
      await operation();
      snapshot.set(api.snapshot());
      if (message) feedback.show({ message });
      else feedback.dismiss();
    } catch { feedback.show({ message: shared("failed"), error: true }); }
    finally { busy.set(false); }
  }
  async function ask(key: keyof typeof settings, impact: keyof typeof settings, operation: () => Promise<unknown>, message?: string) {
    if (!busy() && await confirmAction(prefs().language, text(key) + text("ask"), text(impact), text(key))) await run(operation, message);
  }
  async function select(source: "fromFile" | "legacy" | "cloud") {
    if (busy()) return;
    mode.set("merge");
    chosen.set(0);
    if (source === "cloud") backups.set(snapshot().cloud);
    else await run(async () => { backups.set([await api.selectBackup(source === "legacy")]); }, "");
  }
  function restore() {
    const backup = backups()[chosen()];
    const replace = mode() === "replace";
    const apply = async () => {
      const result = await api.restoreBackup(backup, replace);
      port.set(String(result.local.settings.port));
      invalid.set(false);
      setColorScheme(result.local.settings.appearance);
    };
    backups.set([]);
    if (replace) return ask("replace", "replaceHint", apply, text("restored"));
    return run(apply, text("restored"));
  }
  return { phase, load, text, shared, feedback, busy, snapshot, prefs, save, port, invalid, savePort,
    backups, chosen, mode, select, restore, available,
    backup: (destination: "file" | "cloud") => run(() => api.createBackup(destination), text("success")),
    session: (active: boolean) => active ? run(() => api.setCloudSession(true)) : ask("signOut", "signedOutHint", () => api.setCloudSession(false)),
    remove: () => ask("remove", "irreversible", api.deleteCloudBackups),
    service: (key: "enable" | "restart" | "disable" | "uninstall") => key === "enable" ? run(() => api.controlService(key)) : ask(key, "interrupt", () => api.controlService(key)),
    update: () => run(async () => available.set(await api.checkUpdate()), ""),
    install: () => ask("install", "interrupt", async () => { await api.installUpdate(); available.set(false); }),
    clearReports: () => ask("clearCrash", "irreversible", api.clearReports),
    report: async (kind: "diagnostics" | "crashes") => {
      const label = text(kind === "diagnostics" ? "exportDiagnostics" : "exportCrashes");
      if (!busy() && await confirmAction(prefs().language, label + text("ask"), text("privacy"), label, false)) {
        await run(() => api.exportReport(kind), shared("exported"));
      }
    },
    system: (target: "software" | "systemSettings") => run(() => api.openSystem(target)),
  };
}
