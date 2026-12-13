import { locale } from "nsh";

export type Language = "zh" | "en" | "system";
export function translate(language: Language, pair: readonly [string, string]) {
  return pair[language === "en" || (language === "system" && !locale().startsWith("zh")) ? 1 : 0];
}

export const common = {
  cancel: ["取消", "Cancel"], done: ["完成", "Done"], undo: ["撤销", "Undo"], retry: ["重试", "Retry"],
  loading: ["正在加载…", "Loading…"], working: ["正在处理…", "Working…"], failed: ["操作失败，请重试", "Operation failed. Try again."],
  dismiss: ["关闭提示", "Dismiss"], clear: ["清空", "Clear"], export: ["导出…", "Export…"],
  exported: ["已导出示例文件", "Sample file exported"],
} as const;
