import { openUrl, signal } from "nsh";
import { checkForUpdate, downloadUpdate, installAndRestart, shellInfo, type AppUpdate } from "nsh/updater";
import { os } from "../../../ui/Desktop";
import type * as Api from "../../api/types";
import { defaults, type Preferences } from "../../fixtures/settings";
import { BusinessError, call, keepInSettings } from "../../live";
import type { SettingsAdapter } from "../../state/settings";
import type { DesktopBusiness } from "../business";

const unsupported = () => new BusinessError("unsupported_method");

/** The feeds in the order to try them: those that answered within three seconds, fastest first. */
async function fastest(feeds: string[]) {
  const started = Date.now();
  const timed = await Promise.all(feeds.map(async (url, index) => {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 3000);
    try {
      const reply = await fetch(url, { method: "HEAD", signal: abort.signal });
      return { url, index, took: reply.ok ? Date.now() - started : Infinity };
    } catch {
      return { url, index, took: Infinity };
    } finally {
      clearTimeout(timer);
    }
  }));
  return timed.sort((a, b) => a.took - b.took || a.index - b.index).map(feed => feed.url);
}

const versions = signal<Api.Versions | null>(null);
export const liveKernel = () => versions()?.core.split("+")[0];

type DesktopPreferences = Pick<Preferences, "tray" | "auto" | "frequency" | "refresh">;
const keys = ["tray", "auto", "frequency", "refresh"] as const;
const desktopDefaults: DesktopPreferences = { tray: os !== "linux", auto: defaults.auto, frequency: defaults.frequency, refresh: defaults.refresh };
function restored(stored: Record<string, unknown>): DesktopPreferences {
  return {
    tray: typeof stored.tray === "boolean" ? stored.tray : desktopDefaults.tray,
    auto: typeof stored.auto === "boolean" ? stored.auto : desktopDefaults.auto,
    frequency: stored.frequency === "weekly" || stored.frequency === "daily" ? stored.frequency : desktopDefaults.frequency,
    refresh: stored.refresh === "six" || stored.refresh === "daily" ? stored.refresh : desktopDefaults.refresh,
  };
}
const kept = signal<DesktopPreferences>({ ...desktopDefaults });
keepInSettings("desktopSettings", () => kept(), stored => kept.set(restored(stored)));

export const desktopSettings: SettingsAdapter = (base, api) => {
  const reports = signal<Api.CrashReport[]>([]);
  const readReports = () => api.About.crashReports().then(list => reports.set(list), () => reports.set([]));
  const desktop = (api as Partial<DesktopBusiness>).Desktop;
  const running = signal(false);
  let update: AppUpdate | null = null;
  const snapshot = () => {
    const shown = base.snapshot();
    return { ...shown, local: { ...shown.local, settings: { ...shown.local.settings, ...kept() } },
      running: running(), reports: reports().length > 0, version: versions()?.app ?? shown.version };
  };
  const readVersions = () => (api as Partial<DesktopBusiness>).Desktop?.versions().then(read => versions.set(read), () => undefined);
  return {
    ...base,
    snapshot,
    async loadSettings() {
      await base.loadSettings();
      await Promise.all([readReports(), readVersions(), desktop?.service?.("status").then(value => running.set(value), () => running.set(false))]);
      return snapshot();
    },
    saveSettings(patch) {
      const own = Object.fromEntries(Object.entries(patch).filter(([key]) => (keys as readonly string[]).includes(key))) as Partial<DesktopPreferences>;
      const rest = Object.fromEntries(Object.entries(patch).filter(([key]) => !(keys as readonly string[]).includes(key))) as Partial<Preferences>;
      if (Object.keys(own).length) kept.update(current => ({ ...current, ...own }));
      if (Object.keys(rest).length) base.saveSettings(rest);
      return snapshot();
    },
    async controlService(action) {
      if (!desktop?.service) throw unsupported();
      running.set(await call(() => desktop.service(action)));
    },
    async checkUpdate() {
      update = null;
      if (!shellInfo().version) throw unsupported();
      let failure: unknown;
      for (const url of await fastest(api.About.updateFeeds())) {
        try {
          update = await checkForUpdate({ url });
          return update?.version ?? null;
        } catch (error) {
          failure ??= error;
        }
      }
      try {
        update = await checkForUpdate();
      } catch (error) {
        throw new BusinessError(failure ?? error);
      }
      return update?.version ?? null;
    },
    async installUpdate() {
      if (!update) throw unsupported();
      if (os !== "macos" || !update.canInstall) {
        // The browser does not check the archive against the signed manifest, so it gets GitHub's copy, never a proxy's.
        const github = api.About.updateFeeds()[0] ?? update.url;
        const archive = github.slice(0, github.lastIndexOf("/") + 1) + update.url.slice(update.url.lastIndexOf("/") + 1);
        if (!(await openUrl(archive)).opened) throw new BusinessError("browser_failed");
        return;
      }
      await call(() => downloadUpdate());
      await call(() => installAndRestart());
    },
    async clearReports() {
      if (!desktop?.clearReports) throw unsupported();
      try { await call(() => desktop.clearReports()); }
      finally { await readReports(); }
    },
  };
};
