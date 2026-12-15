import { locale, signal } from "nsh";
import { setLocale } from "nsh/i18n";

export type Language = "zh" | "en" | "system";
export function translate(language: Language, pair: readonly [string, string]) {
  return pair[language === "en" || (language === "system" && !locale().startsWith("zh")) ? 1 : 0];
}

/** The language the user chose in 设置 › 语言, for the whole app ("system" follows the device). */
export const language = signal<Language>("system");

/** Shows the app in `value`: NSH's locale follows (so do dates, numbers and system controls), and
 * so does every text read through `say` and `bilingual`. */
export function chooseLanguage(value: Language) {
  language.set(value);
  setLocale(value === "system" ? null : value === "zh" ? "zh-CN" : "en");
}

/** Which of the app's two languages it shows: Chinese when its locale is Chinese, English for
 * every other language (English is the fallback). Reactive: it follows `chooseLanguage` and the
 * device's language. */
export const shown = (): "zh" | "en" => locale().toLowerCase().startsWith("zh") ? "zh" : "en";

/** The text of a [Chinese, English] pair in the language the app shows. Read it in a binding (JSX,
 * a closure) so the view follows a change of language. */
export function say(pair: readonly [string, string]) {
  return pair[shown() === "zh" ? 0 : 1];
}

export function spoken(...parts: string[]) {
  return parts.join(say(["，", ", "]));
}

/** A table in both languages as one table in the language the app shows: `t.title` reads the
 * Chinese or the English entry each time, so a binding that reads it follows the language. */
export function bilingual<T extends object>(tables: { zh: T; en: T }): T {
  return new Proxy(tables.zh, {
    get: (_, key) => Reflect.get(tables[shown()], key),
    has: (_, key) => Reflect.has(tables[shown()], key),
    ownKeys: () => Reflect.ownKeys(tables[shown()]),
    getOwnPropertyDescriptor: (_, key) => Reflect.getOwnPropertyDescriptor(tables[shown()], key),
  });
}

export const common = {
  cancel: ["取消", "Cancel"], done: ["完成", "Done"], undo: ["撤销", "Undo"], retry: ["重试", "Retry"],
  loading: ["正在加载…", "Loading…"], working: ["正在处理…", "Working…"], failed: ["操作失败，请重试", "Operation failed. Try again."],
  dismiss: ["关闭提示", "Dismiss"], clear: ["清空", "Clear"], export: ["导出…", "Export…"],
  exported: ["已导出", "Exported"],
  /** What this platform's kernel can't run, shown greyed rather than hidden (D105). */
  unsupported: ["此平台不支持", "Not supported on this platform"],
} as const;
