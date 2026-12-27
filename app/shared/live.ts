import { effect, lifecycle, signal, untracked } from "nsh";
import type * as Api from "./api/types";
import { samples } from "./samples";
import { say } from "./strings/feedback";
import { flagsFrom } from "../ui/Flag";

const layer = signal<Api.OpenWeir | null>(null);
const waiting: ((api: Api.OpenWeir) => void)[] = [];
const opening: Promise<unknown>[] = [];

export const business = () => layer();

export async function useBusinessLayer(api: Api.OpenWeir) {
  if (samples || layer()) return;
  api.App.setForeground(lifecycle() !== "background");
  layer.set(api);
  flagsFrom(code => api.Home.flag(code));
  for (const attach of waiting.splice(0)) attach(api);
  effect(() => api.App.setForeground(lifecycle() !== "background"));
  await Promise.allSettled(opening);
}

export function whenLive(attach: (api: Api.OpenWeir) => void) {
  const api = layer();
  const start = (host: Api.OpenWeir) => {
    const result: unknown = attach(host);
    if (result instanceof Promise) opening.push(result);
  };
  if (api) start(api);
  else waiting.push(start);
}

export const preferences = watched(api => api.Settings.settings(), null as Api.SettingsView | null);

const saving = new Set<Promise<void>>();
/** Resolves once the changes made so far are saved and the running configuration has them. */
export async function settingsSaved() {
  // The effects that start the saves run only after the event handler that made the changes returns.
  await Promise.resolve();
  await Promise.all(saving);
}

export function keepInSettings(field: "tunnelSettings" | "dnsSettings" | "networkSettings" | "desktopSettings", current: () => unknown,
  restore: (stored: Record<string, unknown>, refused?: unknown) => void) {
  let saved: string | null = null;
  let kept = "";
  let turn = 0;
  let pending = 0;
  let reverting = false;
  effect(() => {
    const text = business() ? preferences()?.[field] : undefined;
    if (text === undefined || pending > 0 || text === saved) return;
    saved = kept = text;
    let stored: unknown;
    try { stored = JSON.parse(text); } catch { return; }
    if (stored && typeof stored === "object" && !Array.isArray(stored)) untracked(() => restore(stored as Record<string, unknown>));
  });
  effect(() => {
    const text = JSON.stringify(current());
    const api = business();
    if (!api || saved === null || reverting || text === saved) return;
    saved = text;
    pending++;
    const mine = ++turn;
    const write: Promise<void> = api.Settings.update({ [field]: text })
      .then(() => { kept = text; }, error => {
        console.error(`${field}: ${codeOf(error)}`);
        if (mine !== turn) return;
        saved = kept;
        let stored: unknown;
        try { stored = JSON.parse(kept); } catch { return; }
        if (!stored || typeof stored !== "object" || Array.isArray(stored)) return;
        reverting = true;
        try { untracked(() => restore(stored as Record<string, unknown>, error)); }
        finally { reverting = false; }
        saved = untracked(() => JSON.stringify(current()));
      })
      .finally(() => { pending--; saving.delete(write); });
    saving.add(write);
  });
}

export function secretKeeper(current: () => Record<string, string>, revert?: (key: string, value: string, error: unknown) => void) {
  let saved: Record<string, string> | null = null;
  const kept = new Map<string, string>();
  const turns = new Map<string, number>();
  const tracked = signal(0);
  effect(() => {
    tracked();
    const now = current();
    const api = business();
    if (!api || saved === null) return;
    const write = (key: string, value: string) => {
      const mine = (turns.get(key) ?? 0) + 1;
      turns.set(key, mine);
      void api.Settings.setSecret(key, value).then(() => { kept.set(key, value); }, error => {
        console.error(`secret ${key}: ${codeOf(error)}`);
        if (!revert || !saved || turns.get(key) !== mine) return;
        const before = kept.get(key) ?? "";
        saved[key] = before;
        revert(key, before, error);
      });
    };
    for (const [key, value] of Object.entries(now)) if ((saved[key] ?? "") !== value) write(key, value);
    for (const key of Object.keys(saved)) if (!(key in now) && saved[key]) write(key, "");
    saved = { ...now };
  });
  return {
    async read(keys: string[], unreadable?: (key: string) => void): Promise<Record<string, string | null>> {
      const api = business();
      if (!api) return Object.fromEntries(keys.map(key => [key, null]));
      const values = await Promise.all(keys.map(key => api.Settings.secret(key).catch(() => { unreadable?.(key); return null; })));
      return Object.fromEntries(keys.map((key, index) => [key, values[index]]));
    },
    track(values: Record<string, string | null>) {
      saved = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value ?? ""]));
      for (const [key, value] of Object.entries(saved)) kept.set(key, value);
      tracked.update(count => count + 1);
    },
  };
}

export function watched<T>(open: (api: Api.OpenWeir) => Promise<Api.Accessor<T>>, fallback: T): Api.Accessor<T> {
  const source = signal<{ read: Api.Accessor<T> } | null>(null);
  whenLive(api => {
    const pending = open(api).then(read => source.set({ read }));
    opening.push(pending);
    pending.catch(error => console.error(`business layer: ${describe(error)}`));
  });
  return () => source()?.read() ?? fallback;
}

export function codeOf(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "code" in error) return String((error as { code: unknown }).code);
  return error instanceof Error ? error.message : String(error);
}

function describe(error: unknown) {
  return error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : codeOf(error);
}

export function errorText(error: unknown): string {
  const api = layer();
  const app = typeof error === "object" && error !== null && "code" in error ? error as Api.AppError : null;
  const code = codeOf(error);
  if (!api) return app?.message || code;
  let text = "";
  try { text = api.I18n.errorText({ code, message: app?.message ?? code, retryable: app?.retryable ?? false, retryAfterS: app?.retryAfterS ?? null, args: app?.args ?? null }); }
  catch (failure) { console.error(`errorText(${code}): ${String(failure)}`); }
  return text && text !== code ? text : `${say(unfinished)}${say(open)}${code}${say(close)}`;
}
const unfinished = ["未能完成", "Couldn't finish"] as const;
const open = ["（", " ("] as const;
const close = ["）", ")"] as const;

export class BusinessError extends Error {
  constructor(readonly cause: unknown) {
    super(errorText(cause));
  }
}

export async function call<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); }
  catch (error) { throw new BusinessError(error); }
}

export function ago(seconds: number) {
  const api = business();
  if (api) return api.I18n.format.ago(seconds);
  const elapsed = Math.max(0, Date.now() / 1000 - seconds);
  const minutes = Math.floor(elapsed / 60);
  const hours = Math.floor(elapsed / 3600);
  if (elapsed < 60) return say(["刚刚", "Just now"]);
  if (elapsed < 3600) return say([`${minutes}分钟前`, `${minutes} min ago`]);
  if (elapsed < 86400) return say([`${hours}小时前`, `${hours} h ago`]);
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}
export function size(bytes: number) {
  const api = business();
  if (api) return api.I18n.format.size(bytes);
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) { value /= 1000; unit++; }
  return `${unit >= 2 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}
