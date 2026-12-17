import { locale, signal } from "nsh";
import { setLocale } from "nsh/i18n";
import { localize } from "./locales";

/** The app's languages: Chinese and English are written in the code, the others translate the English. */
export const languages = [
  { id: "zh-CN", name: "简体中文" },
  { id: "zh-TW", name: "繁體中文" },
  { id: "en-US", name: "English" },
  { id: "ja-JP", name: "日本語" },
  { id: "ko-KR", name: "한국어" },
  { id: "de-DE", name: "Deutsch" },
  { id: "fr-FR", name: "Français" },
  { id: "es-ES", name: "Español" },
  { id: "it-IT", name: "Italiano" },
  { id: "pt-BR", name: "Português (Brasil)" },
] as const;
export type Lang = (typeof languages)[number]["id"];
export type Language = Lang | "system";

/** The app's language for a BCP 47 tag: Traditional Chinese for zh-Hant and its places, else by language, else English. */
export function langOf(tag: string): Lang {
  const parts = tag.toLowerCase().replace(/_/g, "-").split("-");
  if (parts[0] === "zh") return parts.some(part => ["hant", "tw", "hk", "mo"].includes(part)) ? "zh-TW" : "zh-CN";
  return languages.find(language => language.id.startsWith(`${parts[0]}-`))?.id ?? "en-US";
}

function pick(lang: Lang, pair: readonly [string, string]) {
  return lang === "zh-CN" ? pair[0] : lang === "en-US" ? pair[1] : localize(lang, pair[1]);
}

export function translate(language: Language, pair: readonly [string, string]) {
  return pick(language === "system" ? shown() : language, pair);
}

export const language = signal<Language>("system");

export function chooseLanguage(value: Language) {
  language.set(value);
  setLocale(value === "system" ? null : value);
}

export const shown = (): Lang => langOf(locale());

export function say(pair: readonly [string, string]) {
  return pick(shown(), pair);
}

/** A YYYY-MM-DD date as the shown language writes a month and day. */
export function monthDay(date: string) {
  return new Intl.DateTimeFormat(locale(), { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date.slice(0, 10)}T00:00:00Z`));
}

export function spoken(...parts: string[]) {
  return parts.join(say(["，", ", "]));
}

/** Text in the shown language from a table written in Chinese and English: the other languages
 * translate what the English table gives, its functions' results included. */
export function bilingual<T extends object>(tables: { zh: T; en: T }): T {
  const table = () => {
    const lang = shown();
    return lang === "zh-CN" ? tables.zh : lang === "en-US" ? tables.en : null;
  };
  const translated = (value: unknown): unknown => {
    const lang = shown();
    if (typeof value === "string") return localize(lang, value);
    if (typeof value === "function") return (...args: unknown[]) => translated((value as (...args: unknown[]) => unknown)(...args));
    if (Array.isArray(value)) return value.map(translated);
    if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype)
      return new Proxy(value, { get: (target, key) => translated(Reflect.get(target, key)) });
    return value;
  };
  return new Proxy(tables.zh, {
    get: (_, key) => {
      const own = table();
      return own ? Reflect.get(own, key) : translated(Reflect.get(tables.en, key));
    },
    has: (_, key) => Reflect.has(table() ?? tables.en, key),
    ownKeys: () => Reflect.ownKeys(table() ?? tables.en),
    getOwnPropertyDescriptor: (_, key) => Reflect.getOwnPropertyDescriptor(table() ?? tables.en, key),
  });
}

export const common = {
  cancel: ["取消", "Cancel"], done: ["完成", "Done"], undo: ["撤销", "Undo"], retry: ["重试", "Retry"],
  loading: ["正在加载…", "Loading…"], working: ["正在处理…", "Working…"], failed: ["操作失败，请重试", "Operation failed. Try again."],
  dismiss: ["关闭提示", "Dismiss"], clear: ["清空", "Clear"], export: ["导出…", "Export…"],
  exported: ["已导出", "Exported"],
  unsupported: ["此平台不支持", "Not supported on this platform"],
  on: ["开", "On"], off: ["关", "Off"], duplicateNode: ["已有同名节点", "A node with this name already exists"],
} as const;
