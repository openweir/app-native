import { Clipboard, openUrl, signal } from "nsh";
import { os } from "../../../ui/Desktop";
import type * as Api from "../../api/types";
import { defaults, type Preferences } from "../../fixtures/settings";
import { business, BusinessError, call, errorText, keepInSettings } from "../../live";
import { networkStore, type Network } from "../../state/networks";
import type { SettingsAdapter } from "../../state/settings";
import type { DesktopBusiness } from "../business";
import { networkWords } from "./strings";

const unsupported = () => new BusinessError("unsupported_method");

const versions = signal<Api.Versions | null>(null);
export const liveKernel = () => versions()?.core.split("+")[0];

type DesktopPreferences = Pick<Preferences, "tray" | "trayRates" | "auto" | "frequency" | "refresh">;
const keys = ["tray", "trayRates", "auto", "frequency", "refresh"] as const;
const desktopDefaults: DesktopPreferences = { tray: os !== "linux", trayRates: os !== "windows" && defaults.trayRates, auto: defaults.auto, frequency: defaults.frequency, refresh: defaults.refresh };
function restored(stored: Record<string, unknown>): DesktopPreferences {
  return {
    tray: typeof stored.tray === "boolean" ? stored.tray : desktopDefaults.tray,
    trayRates: typeof stored.trayRates === "boolean" ? stored.trayRates : desktopDefaults.trayRates,
    auto: typeof stored.auto === "boolean" ? stored.auto : desktopDefaults.auto,
    frequency: stored.frequency === "weekly" || stored.frequency === "daily" ? stored.frequency : desktopDefaults.frequency,
    refresh: stored.refresh === "six" || stored.refresh === "daily" ? stored.refresh : desktopDefaults.refresh,
  };
}
const kept = signal<DesktopPreferences>({ ...desktopDefaults });
keepInSettings("desktopSettings", () => kept(), stored => kept.set(restored(stored)));
export const updateEvery = () => kept().auto ? (kept().frequency === "weekly" ? 7 : 1) * 86_400_000 : null;

export const desktopSettings: SettingsAdapter = (base, api) => {
  const reports = signal<Api.CrashReport[]>([]);
  const readReports = () => api.About.crashReports().then(list => reports.set(list), () => reports.set([]));
  const desktop = (api as Partial<DesktopBusiness>).Desktop;
  const running = signal(false);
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
    async clearReports() {
      if (!desktop?.clearReports) throw unsupported();
      try { await call(() => desktop.clearReports()); }
      finally { await readReports(); }
    },
  };
};

export function networkAction(network: Network): "signIn" | "copyId" | null {
  if (network.status !== "waiting") return null;
  if (network.kind === "tailscale") return "signIn";
  return network.kind === "zerotier" && network.address ? "copyId" : null;
}

export async function takeNetworkAction(network: Network): Promise<{ message: string; error?: boolean }> {
  const t = networkWords;
  if (networkAction(network) === "copyId") {
    const done = await Clipboard.writeText(network.address ?? "").catch(() => "failed");
    return done === "failed" ? { message: t.copyFailed, error: true } : { message: t.nodeIdCopied };
  }
  const api = (business() as Partial<DesktopBusiness> | null)?.Networks;
  if (!api) {
    networkStore.signIn(network.id);
    return { message: t.signInOpened };
  }
  try {
    const url = await api.login(network.name);
    const { opened } = await openUrl(url).catch(() => ({ opened: false }));
    return opened ? { message: t.signInOpened } : { message: t.signInBlocked, error: true };
  } catch (error) { return { message: errorText(error), error: true }; }
}
