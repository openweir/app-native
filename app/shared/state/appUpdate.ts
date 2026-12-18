import { effect, openUrl, platform, signal, Storage, untracked } from "nsh";
import { checkForUpdate, downloadUpdate, installAndRestart, shellInfo, type AppUpdate } from "nsh/updater";
import type * as Api from "../api/types";
import { business, codeOf } from "../live";

/** How an update arrives: macOS replaces itself, Android downloads and opens the system installer,
 * Windows and Linux download it in the browser, iOS opens the App Store. */
export type UpdateWay = "install" | "android" | "browser" | "store";
export interface UpdateOffer { version: string; current: string; notes: Api.NoteSection[]; way: UpdateWay }
export type UpdatePhase =
  | { kind: "idle" }
  | { kind: "downloading"; done: number | null }
  | { kind: "ready" }
  | { kind: "installing" }
  | { kind: "permission" }
  | { kind: "failed"; error: string };

/** Android's own installer in the app's host: it downloads the APK for the device from the first
 * folder that has it and hands it to the system, answering through `progress` and `result`. */
export interface Installer { install(version: string, bases: string[]): void; cancel(): void }

const os = platform.os;
const skippedKey = "appUpdate.skipped";
const checkedKey = "appUpdate.checked";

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
  return timed.sort((a, b) => a.took - b.took || a.index - b.index);
}

/** App Store release notes are plain lines; each becomes an item. */
const storeNotes = (text: string): Api.NoteSection[] => {
  const items = text.split(/\r?\n/).map(line => line.replace(/^\s*(?:[-*•·]|\d+[.)、])\s*/, "").trim()).filter(Boolean);
  return items.length ? [{ title: "", items }] : [];
};
const country = () => /-([A-Z]{2})(?:-|$)/.exec(Intl.DateTimeFormat().resolvedOptions().locale)?.[1] ?? null;

function createAppUpdate() {
  const offer = signal<UpdateOffer | null>(null);
  const shown = signal(false);
  const phase = signal<UpdatePhase>({ kind: "idle" });
  const checking = signal(false);
  let found: AppUpdate | null = null;
  let hosts: number[] = [];
  let abort: AbortController | null = null;
  let sampleInstalled = false;
  let installer: Installer | null = null;

  function progress(received: number, total: number | null) {
    phase.set({ kind: "downloading", done: total ? Math.min(1, received / total) : null });
  }

  function result(outcome: "installing" | "permission" | "cancelled" | "failed", error?: string) {
    if (outcome === "installing") phase.set({ kind: "installing" });
    else if (outcome === "permission") phase.set({ kind: "permission" });
    else if (outcome === "cancelled") phase.set({ kind: "idle" });
    else phase.set({ kind: "failed", error: error ?? "failed" });
  }

  /** Whether this build can learn of a newer version at all: iOS once the build has its App Store id,
   * the others once they were packaged with an update source. */
  function supported() {
    const api = business();
    if (!api) return true;
    if (os === "ios") return !!api.About.appStoreId();
    return !!shellInfo().version;
  }

  async function lookUp(): Promise<UpdateOffer | null> {
    const api = business();
    if (!api) return sampleInstalled ? null : sampleOffer();
    const current = api.About.versions().app;
    if (os === "ios") {
      const release = await api.About.storeRelease(country());
      return release && { version: release.version, current, notes: storeNotes(release.notes), way: "store" };
    }
    const feeds = api.About.updateFeeds();
    let failure: unknown;
    found = null;
    for (const feed of await fastest(feeds)) {
      try {
        found = await checkForUpdate({ url: feed.url });
        hosts = [feed.index, ...feeds.map((_, index) => index).filter(index => index !== feed.index)];
        break;
      } catch (error) {
        failure ??= error;
      }
    }
    if (!found && failure) throw failure;
    if (!found) return null;
    const way: UpdateWay = os === "android" ? "android" : os === "macos" && found.canInstall ? "install" : "browser";
    return { version: found.version, current, notes: found.notes ? api.About.parseReleaseNotes(found.notes) : [], way };
  }

  /** Asks for a newer version. A quiet check (at launch, on schedule) shows nothing unless there is
   * one the user did not skip; a check the user asked for also says when the app is up to date. */
  async function check(quiet = false): Promise<"found" | "latest" | "failed"> {
    if (checking() || phase().kind !== "idle" && phase().kind !== "failed") {
      if (offer()) shown.set(true);
      return offer() ? "found" : "latest";
    }
    checking.set(true);
    try {
      const next = await lookUp();
      await Storage.setItem(checkedKey, String(Date.now())).catch(() => undefined);
      if (!next) { offer.set(null); return "latest"; }
      if (quiet && await Storage.getItem(skippedKey).catch(() => null) === next.version) return "latest";
      offer.set(next);
      phase.set({ kind: "idle" });
      shown.set(true);
      return "found";
    } catch (error) {
      if (!quiet) console.error(`update check: ${codeOf(error)}`);
      return "failed";
    } finally {
      checking.set(false);
    }
  }

  async function install() {
    const next = offer();
    const api = business();
    if (!next) return;
    if (!api) {
      if (next.way === "android") phase.set({ kind: "downloading", done: 0.42 });
      else if (next.way === "install" && phase().kind !== "ready") phase.set({ kind: "ready" });
      else {
        sampleInstalled = next.way === "install";
        if (sampleInstalled) offer.set(null);
        shown.set(false);
        phase.set({ kind: "idle" });
      }
      return;
    }
    if (next.way === "store") {
      const release = await api.About.storeRelease(country()).catch(() => null);
      await openUrl(release?.url ?? `itms-apps://apps.apple.com/app/id${api.About.appStoreId()}`);
      shown.set(false);
      return;
    }
    if (next.way === "browser") {
      const file = found!.url.slice(found!.url.lastIndexOf("/") + 1);
      const folder = api.About.releaseDownloads(next.version)[0];
      if ((await openUrl(folder ? folder + file : found!.url)).opened) shown.set(false);
      else phase.set({ kind: "failed", error: "browser_failed" });
      return;
    }
    if (next.way === "android") {
      if (!installer) return;
      const bases = api.About.releaseDownloads(next.version);
      phase.set({ kind: "downloading", done: null });
      installer.install(next.version, hosts.map(index => bases[index]).filter(Boolean));
      return;
    }
    if (phase().kind === "ready") {
      phase.set({ kind: "installing" });
      try { await installAndRestart(); }
      catch (error) { phase.set({ kind: "failed", error: codeOf(error) }); }
      return;
    }
    abort = new AbortController();
    phase.set({ kind: "downloading", done: 0 });
    try {
      await downloadUpdate(({ received, total }) => phase.set({ kind: "downloading", done: total ? Math.min(1, received / total) : null }), { signal: abort.signal });
      phase.set({ kind: "ready" });
    } catch (error) {
      phase.set((error as { name?: string }).name === "AbortError" ? { kind: "idle" } : { kind: "failed", error: codeOf(error) });
    } finally {
      abort = null;
    }
  }

  /** Stops a download; with nothing downloading, puts the prompt away until the next check. */
  function later() {
    if (phase().kind === "downloading") {
      installer?.cancel();
      abort?.abort();
      if (!business()) phase.set({ kind: "idle" });
      return;
    }
    shown.set(false);
    if (phase().kind !== "ready") phase.set({ kind: "idle" });
  }

  async function skip() {
    const next = offer();
    shown.set(false);
    phase.set({ kind: "idle" });
    if (next) await Storage.setItem(skippedKey, next.version).catch(() => undefined);
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Checks quietly a few seconds after launch, then every `every()` milliseconds while the app
   * runs; `every()` null turns the automatic checks off. */
  function start(every: () => number | null) {
    const plan = async (gap: number | null) => {
      clearTimeout(timer);
      if (gap == null || !business() || !supported()) return;
      const last = Number(await Storage.getItem(checkedKey).catch(() => null)) || 0;
      timer = setTimeout(async () => { await check(true); void plan(every()); }, Math.max(8000, last + gap - Date.now()));
    };
    effect(() => {
      const gap = business() ? every() : null;
      untracked(() => void plan(gap));
    });
  }

  function sampleOffer(): UpdateOffer {
    return {
      version: "1.1.0", current: "1.0.0", way: os === "ios" ? "store" : os === "android" ? "android" : os === "macos" ? "install" : "browser",
      notes: [
        { title: "Features", items: ["Latency results are kept for every subscription, enabled or not", "A new version is offered as it comes out"] },
        { title: "Bug Fixes", items: ["Dragging a row no longer opens it"] },
      ],
    };
  }

  return {
    offer: () => offer(), shown: () => shown(), phase: () => phase(), checking: () => checking(),
    supported, check, install, later, skip, start, progress, result,
    show: () => { if (offer()) shown.set(true); },
    useInstaller: (next: Installer) => { installer = next; },
  };
}

export const appUpdate = createAppUpdate();
