import { expect, test } from "nsh/test";
import { createFixture } from "../shared/api/fixture";
import type { LogLevel } from "../shared/api/types";
import { useBusinessLayer } from "../shared/live";
import { createDiagnostics } from "../shared/state/diagnostics";
import { businessSettings } from "../shared/state/settings";

test("cloud backups go to Google Drive: made, listed, restored, deleted, and signed out of", async () => {
  const api = createFixture();
  const asked: string[] = [];
  const { signInGoogle, signOutGoogle, restore, deleteAll } = api.Backup;
  api.Backup.enableICloud = () => Promise.reject("cloud_unavailable");
  api.Backup.signInGoogle = () => { asked.push("sign in"); return signInGoogle(); };
  api.Backup.signOutGoogle = () => { asked.push("sign out"); return signOutGoogle.call(api.Backup); };
  api.Backup.restore = (target, entry, mode) => { asked.push(`restore ${target} ${mode}`); return restore(target, entry, mode); };
  api.Backup.deleteAll = target => { asked.push(`delete ${target}`); return deleteAll(target); };
  const settings = businessSettings(api, error => { throw error; }, "android");
  await settings.loadSettings();
  expect(settings.snapshot().signedIn).toBe(false);
  await settings.setCloudSession(true);
  expect(settings.snapshot().signedIn).toBe(true);
  await settings.createBackup("cloud");
  await settings.createBackup("cloud");
  const [newest, ...older] = settings.snapshot().cloud;
  expect(older.length).toBe(1);
  await settings.restoreBackup(newest, true);
  await settings.deleteCloudBackups();
  expect(settings.snapshot().cloud).toEqual([]);
  expect(settings.snapshot().signedIn).toBe(true);
  await settings.setCloudSession(false);
  expect(settings.snapshot().signedIn).toBe(false);
  expect(asked).toEqual(["sign in", "restore google-drive replace", "delete google-drive", "sign out"]);
});

test("resetting the diagnostics gives the core its log level back", async () => {
  const api = createFixture();
  const levels: LogLevel[] = [];
  api.Activity.setLogLevel = async level => { levels.push(level); };
  await useBusinessLayer(api);
  const store = createDiagnostics();
  store.setLevel("debug");
  store.reset();
  expect(store.level()).toBe("info");
  expect(levels).toEqual(["debug", "info"]);
});
