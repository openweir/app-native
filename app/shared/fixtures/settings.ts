import { samples } from "../samples";
import type { Platform } from "../../ui/skin";
import { exportDestination } from "../state/export";
import type { Language } from "../strings/feedback";

export const defaults = {
  appearance: "system" as "light" | "dark" | "system", language: "system" as Language,
  login: false, background: true, tray: true, trayRates: true, notifications: true, auto: true, frequency: "daily" as "daily" | "weekly",
  refresh: "six" as "six" | "daily", tun: true, proxy: false, networks: false, lan: false, port: 7890,
  stack: "config" as "config" | "system" | "mixed", latency: "connect" as "connect" | "tcp" | "icmp",
  routing: "all" as "all" | "only" | "exclude", apps: ["Chrome", "YouTube", "Telegram"],
};
export type Preferences = typeof defaults;
export type Backup = { name: string; records: string[]; settings: Preferences; modified: number };
export type SettingsScenario = "ready" | "empty" | "error" | "reports" | "backupError";
const applications = ["Chrome", "YouTube", "Telegram", "Maps", "Camera"].map(name => ({ name, system: name === "Camera" }));

export function settingsFixtures(platform: Platform, scenario: SettingsScenario) {
  const initial = { ...defaults, tray: platform !== "linux" };
  const file: Backup = { name: "openweir-2026-12-10.owbak", records: ["Main", "Office", "Travel"], settings: { ...initial, port: 8080 }, modified: 10 };
  let local: Backup = { name: "openweir.owbak", records: ["Main", "Home"], settings: initial, modified: 9 };
  let cloud: Backup[] = scenario === "empty" || !samples ? [] : [file, { ...file, name: "openweir-2026-12-04.owbak", records: ["Main"], modified: 4 }];
  let signedIn = samples;
  let running = true;
  let reports = scenario === "reports";
  const version = "1.0.0";
  const notes = [{ title: "Features", items: ["Pick the fastest node the first time global mode is on"] },
    { title: "Bug Fixes", items: ["Keep the tunnel connected while the core applies a config"] }];
  let unavailable = scenario === "error";
  let backupError = scenario === "backupError";
  let selectedFile = file;
  const snapshot = () => ({ local, cloud: signedIn ? cloud : [], signedIn, running, reports, version, notes, applications,
    lastBackupAt: signedIn ? Math.floor(Date.now() / 1000) - 7200 : null as number | null, lastBackupError: null as string | null });
  return {
    snapshot,
    async loadSettings() {
      if (unavailable) {
        unavailable = false;
        throw new Error("unavailable");
      }
      return snapshot();
    },
    saveSettings(patch: Partial<Preferences>) {
      local = { ...local, settings: { ...local.settings, ...patch }, modified: Date.now() };
      return snapshot();
    },
    async stopSharing() { local = { ...local, settings: { ...local.settings, lan: false } }; },
    async selectBackup(legacy: boolean, _opened?: string) {
      return legacy ? { ...file, name: "openweir-legacy.json", records: ["Legacy"], modified: 1 } : selectedFile;
    },
    async releaseBackup() {},
    async restoreBackup(backup: Backup, replace: boolean) {
      local = { ...local, modified: Date.now(),
        records: replace ? backup.records : Array.from(new Set([...local.records, ...backup.records])),
        settings: replace || backup.modified > local.modified ? backup.settings : local.settings };
      return snapshot();
    },
    async createBackup(destination: "cloud" | "file") {
      if (backupError) {
        backupError = false;
        throw new Error("writeFailed");
      }
      const backup = { ...local, name: `openweir-${Date.now()}.owbak` };
      if (destination === "cloud") {
        cloud = [backup, ...cloud];
        return destination;
      }
      selectedFile = backup;
      return exportDestination();
    },
    async setCloudSession(active: boolean) { signedIn = active; },
    async deleteCloudBackups() { cloud = []; },
    async controlService(action: "restart" | "enable" | "disable" | "uninstall") {
      running = action === "enable" || action === "restart";
    },
    async readReports() {},
    async clearReports() { reports = false; },
    async exportReport(_kind: "diagnostics" | "crashes") { return exportDestination(); },
    async openSystem(target: "software" | "systemSettings") { return target; },
  };
}
