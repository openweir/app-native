import { effect, lifecycle, signal, untracked } from "nsh";
import type * as Api from "./api/types";
import { samples } from "./samples";
import { say } from "./strings/feedback";

// The business layer behind the stores (D140). An entry that links it (iOS, through its native
// module) hands it over with `useBusinessLayer` before it mounts; from then on the stores read and
// write through it. Without one (headless tests, the entries that don't register it yet) or with
// the sample data on, nothing here runs and the stores keep their fixtures.

const layer = signal<Api.OpenWeir | null>(null);
const waiting: ((api: Api.OpenWeir) => void)[] = [];
const opening: Promise<unknown>[] = [];

/** The business layer, or null: the stores' fixtures are in use. */
export const business = () => layer();

/** Hands the business layer to the stores, once; ignored while the sample data is on. Resolves when
 * every store has read its first value, so the first page shows the user's own data. */
export async function useBusinessLayer(api: Api.OpenWeir) {
  if (samples || layer()) return;
  // A host can link the module without starting the business layer (a test runner, a host built
  // before it starts it): its first call fails then, and nothing is handed over.
  api.App.setForeground(lifecycle() !== "background");
  layer.set(api);
  for (const attach of waiting.splice(0)) attach(api);
  // The business layer slows its polling while the app is away (and draws no traffic then). Away is
  // the background: a desktop window behind another app ("inactive") is still in front of the user.
  effect(() => api.App.setForeground(lifecycle() !== "background"));
  await Promise.allSettled(opening);
}

/** Runs `attach` when the business layer arrives, at once when it is already here. Call it where a
 * store is made (module level), never in a render. */
export function whenLive(attach: (api: Api.OpenWeir) => void) {
  const api = layer();
  const start = (host: Api.OpenWeir) => {
    const result: unknown = attach(host);
    if (result instanceof Promise) opening.push(result);
  };
  if (api) start(api);
  else waiting.push(start);
}

/** The business layer's preferences (null until they have arrived, or without it), one watch for
 * every store that keeps something there. */
export const preferences = watched(api => api.Settings.settings(), null as Api.SettingsView | null);

/** Keeps an app-owned document in one of the business layer's settings (D152): written there each
 * time `current()` changes, read back when it arrives and when it changes outside (a restore). A
 * write's own echo is not read back, so a form being edited doesn't jump. Call it where a store is
 * made; without a business layer it does nothing. */
export function keepInSettings(field: "tunnelSettings" | "networkSettings" | "desktopSettings", current: () => unknown, restore: (stored: Record<string, unknown>) => void) {
  // The text read or written last; null until the stored document has been read.
  let saved: string | null = null;
  let pending = 0;
  effect(() => {
    const text = business() ? preferences()?.[field] : undefined;
    if (text === undefined || pending > 0 || text === saved) return;
    saved = text;
    let stored: unknown;
    try { stored = JSON.parse(text); } catch { return; }
    if (stored && typeof stored === "object" && !Array.isArray(stored)) untracked(() => restore(stored as Record<string, unknown>));
  });
  effect(() => {
    const text = JSON.stringify(current());
    const api = business();
    if (!api || saved === null || text === saved) return;
    saved = text;
    pending++;
    api.Settings.update({ [field]: text })
      .catch(error => console.error(`${field}: ${codeOf(error)}`))
      .finally(() => { pending--; });
  });
}

/** Keeps a store's secrets in the platform's credential store rather than in a settings document
 * (D155). Once the store has read them back (`read`) and says what it holds (`track`), every change
 * of `current()` writes what changed and forgets what is gone or emptied. Without a business layer
 * nothing is read or written. */
export function secretKeeper(current: () => Record<string, string>) {
  let saved: Record<string, string> | null = null;
  const tracked = signal(0);
  effect(() => {
    tracked();
    const now = current();
    const api = business();
    if (!api || saved === null) return;
    const write = (key: string, value: string) => void api.Settings.setSecret(key, value).catch(error => console.error(`secret ${key}: ${codeOf(error)}`));
    for (const [key, value] of Object.entries(now)) if ((saved[key] ?? "") !== value) write(key, value);
    for (const key of Object.keys(saved)) if (!(key in now) && saved[key]) write(key, "");
    saved = { ...now };
  });
  return {
    /** The secrets kept under `keys` (null: none kept). */
    async read(keys: string[]): Promise<Record<string, string | null>> {
      const api = business();
      if (!api) return Object.fromEntries(keys.map(key => [key, null]));
      const values = await Promise.all(keys.map(key => api.Settings.secret(key).catch(() => null)));
      return Object.fromEntries(keys.map((key, index) => [key, values[index]]));
    },
    /** From now on changes are written; `kept` is what the credential store holds already, so a
     * value the store has that it doesn't (one an older document carried) moves over. */
    track(kept: Record<string, string | null>) {
      saved = Object.fromEntries(Object.entries(kept).map(([key, value]) => [key, value ?? ""]));
      tracked.update(count => count + 1);
    },
  };
}

/** One of the business layer's watched values as an accessor: `fallback` until it has arrived (or
 * without a business layer). `open` runs once, when the layer arrives. */
export function watched<T>(open: (api: Api.OpenWeir) => Promise<Api.Accessor<T>>, fallback: T): Api.Accessor<T> {
  const source = signal<{ read: Api.Accessor<T> } | null>(null);
  whenLive(api => {
    const pending = open(api).then(read => source.set({ read }));
    opening.push(pending);
    pending.catch(error => console.error(`business layer: ${describe(error)}`));
  });
  return () => source()?.read() ?? fallback;
}

/** An error from the business layer: its stable code (calls reject with it) and, for a configuration
 * the kernel refused, the kernel's own words (which node, which option). */
export function codeOf(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "code" in error) return String((error as { code: unknown }).code);
  return error instanceof Error ? error.message : String(error);
}

function describe(error: unknown) {
  return error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : codeOf(error);
}

/** What the user reads for a business-layer error, in the app's language: the business layer's
 * catalogue (for a refused configuration with the kernel's own words: which node, which option). */
export function errorText(error: unknown): string {
  const api = layer();
  const app = typeof error === "object" && error !== null && "code" in error ? error as Api.AppError : null;
  const code = codeOf(error);
  if (!api) return app?.message || code;
  let text = "";
  try { text = api.I18n.errorText({ code, message: app?.message ?? code, retryable: app?.retryable ?? false, retryAfterS: app?.retryAfterS ?? null }); }
  catch (failure) { console.error(`errorText(${code}): ${String(failure)}`); }
  // A catalogue that doesn't know the code gives it back: still a sentence, with the code to look up.
  return text && text !== code ? text : `${say(unfinished)}${say(open)}${code}${say(close)}`;
}
const unfinished = ["未能完成", "Couldn't finish"] as const;
const open = ["（", " ("] as const;
const close = ["）", ")"] as const;

/** A business-layer refusal a page shows as it is: `message` is already in the user's words. */
export class BusinessError extends Error {
  constructor(readonly cause: unknown) {
    super(errorText(cause));
  }
}

/** Runs a business-layer call; a refusal becomes a `BusinessError` that says why in the user's words. */
export async function call<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); }
  catch (error) { throw new BusinessError(error); }
}

// Times and sizes as the business layer formats them; without it (headless tests), the same way here.
const agoWords = { now: ["刚刚", "Just now"], minutes: ["分钟前", "min ago"], hours: ["小时前", "h ago"] } as const;
/** A time (Unix seconds) relative to now: just now, minutes or hours ago, then its day. */
export function ago(seconds: number) {
  const api = business();
  if (api) return api.I18n.format.ago(seconds);
  const elapsed = Math.max(0, Date.now() / 1000 - seconds);
  const gap = say(["", " "]);
  if (elapsed < 60) return say(agoWords.now);
  if (elapsed < 3600) return `${Math.floor(elapsed / 60)}${gap}${say(agoWords.minutes)}`;
  if (elapsed < 86400) return `${Math.floor(elapsed / 3600)}${gap}${say(agoWords.hours)}`;
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}
/** Bytes as the home writes them (860 KB, 12.4 MB, 5.2 GB). */
export function size(bytes: number) {
  const api = business();
  if (api) return api.I18n.format.size(bytes);
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) { value /= 1000; unit++; }
  return `${unit >= 2 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}
