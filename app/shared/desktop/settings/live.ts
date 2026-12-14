import { signal } from "nsh";
import { os } from "../../../ui/Desktop";
import type * as Api from "../../api/types";
import { defaults, type Preferences } from "../../fixtures/settings";
import { businessHome } from "../../home/business";
import { BusinessError, keepInSettings } from "../../live";
import type { SettingsAdapter } from "../../state/settings";
import type { DesktopBusiness } from "../business";

// 设置 on the business layer, the desktops' part (D162). The phones' settings source (preferences,
// backup files, versions and licences) with what a desktop adds or lacks:
// - 服务: running while the business layer reaches its service (the dev socket, the Windows service, the
//   Linux unit, the macOS system extension); the app doesn't start, stop or remove the system's
//   service itself yet, so those refuse and say the platform doesn't support it.
// - 更新: no update feed is configured for the desktops yet (NSH's updater needs the release
//   manifest and its signing key): checking refuses and says so, nothing pretends to be current.
// - 崩溃报告: the business layer's own list (it never uploads them); clearing them has no call yet.
// - 云备份: iCloud is iOS's and Drive needs a desktop sign-in redirect: not offered.
// - The tray icon, automatic update checks and their frequency, and the rule data refresh are the
//   desktops' own: kept in the business layer's `desktopSettings` document (D162).

const unsupported = () => new BusinessError("unsupported_method");

/** The components' versions as the service reported them when 设置 loaded (null before). */
const versions = signal<Api.Versions | null>(null);
/** The kernel's version on the business layer, once read. */
export const liveKernel = () => versions()?.core;

/** The preferences only the desktops have. */
type DesktopPreferences = Pick<Preferences, "tray" | "auto" | "frequency" | "refresh">;
const keys = ["tray", "auto", "frequency", "refresh"] as const;
// GNOME shows no tray icon without the AppIndicator extension: off there by default.
const desktopDefaults: DesktopPreferences = { tray: os !== "linux", auto: defaults.auto, frequency: defaults.frequency, refresh: defaults.refresh };
/** A stored document over the defaults: a value of the wrong kind keeps the default. */
function restored(stored: Record<string, unknown>): DesktopPreferences {
  return {
    tray: typeof stored.tray === "boolean" ? stored.tray : desktopDefaults.tray,
    auto: typeof stored.auto === "boolean" ? stored.auto : desktopDefaults.auto,
    frequency: stored.frequency === "weekly" || stored.frequency === "daily" ? stored.frequency : desktopDefaults.frequency,
    refresh: stored.refresh === "six" || stored.refresh === "daily" ? stored.refresh : desktopDefaults.refresh,
  };
}
const kept = signal<DesktopPreferences>({ ...desktopDefaults });
// Written to the business layer at each change, read back at launch and after a restore (D152's way).
keepInSettings("desktopSettings", () => kept(), stored => kept.set(restored(stored)));

export const desktopSettings: SettingsAdapter = (base, api) => {
  const reports = signal<Api.CrashReport[]>([]);
  const readReports = () => api.About.crashReports().then(list => reports.set(list), () => reports.set([]));
  const running = () => businessHome().tunnel().phase !== "unavailable";
  const snapshot = () => {
    const shown = base.snapshot();
    return { ...shown, local: { ...shown.local, settings: { ...shown.local.settings, ...kept() } },
      running: running(), reports: reports().length > 0, cloud: [], signedIn: false, version: versions()?.app ?? shown.version };
  };
  // Read off the window's thread: the service answers within a few seconds.
  const readVersions = () => (api as Partial<DesktopBusiness>).Desktop?.versions().then(read => versions.set(read), () => undefined);
  return {
    ...base,
    snapshot,
    async loadSettings() {
      await base.loadSettings();
      await Promise.all([readReports(), readVersions()]);
      return snapshot();
    },
    saveSettings(patch) {
      const own = Object.fromEntries(Object.entries(patch).filter(([key]) => (keys as readonly string[]).includes(key))) as Partial<DesktopPreferences>;
      const rest = Object.fromEntries(Object.entries(patch).filter(([key]) => !(keys as readonly string[]).includes(key))) as Partial<Preferences>;
      if (Object.keys(own).length) kept.update(current => ({ ...current, ...own }));
      if (Object.keys(rest).length) base.saveSettings(rest);
      return snapshot();
    },
    async setCloudSession() { throw unsupported(); },
    async deleteCloudBackups() { throw unsupported(); },
    async controlService() { throw unsupported(); },
    async checkUpdate() { throw unsupported(); },
    async installUpdate() { throw unsupported(); },
    async clearReports() { throw unsupported(); },
  };
};
