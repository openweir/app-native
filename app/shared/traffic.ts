// A subscription's traffic as people read it in the apps they know (D55, D56). Depends on nothing,
// so sample data can use it.
import type { Usage } from "./api/types";

/** What has no limit, traffic or time (D55), as the apps people know write it. */
export const unlimited = "∞";

const GB = 1024 ** 3;
/** Bytes as the line writes them: binary units, two decimals (10.60K, 107.91G). */
export function bytes(value: number) {
  const units = ["B", "K", "M", "G", "T", "P"];
  let index = 0;
  while (value >= 1024 && index < units.length - 1) { value /= 1024; index++; }
  return index === 0 ? `${Math.round(value)}B` : `${value.toFixed(2)}${units[index]}`;
}
export function day(seconds: number) {
  const date = new Date(seconds * 1000);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
/** A subscription's traffic on one line, as its subscription-userinfo gives it (D56):
 * ↑:41.18G,↓:107.91G,总量:200.00G,到期:2027-09-05 (Total, Expires in English), with ∞ for no total or no end. */
export function trafficLine(usage: Usage, words: { total: string; expire: string }) {
  return `↑:${bytes(usage.upload)},↓:${bytes(usage.download)},${words.total}:${usage.total ? bytes(usage.total) : unlimited},${words.expire}:${usage.expire ? day(usage.expire) : unlimited}`;
}
/** From GB and a date, as the sample plans and sources hold them. */
export function usageOf(upload: number, download: number, total: number, expires?: string): Usage {
  return { upload: upload * GB, download: download * GB, total: total * GB, expire: expires ? Date.parse(`${expires}T00:00:00`) / 1000 : 0 };
}

/** A file's one line (D63), as the traffic line is written: 更新:2026-11-26,大小:12.34K. */
export function fileLine(updated: number, size: number, words: { updated: string; size: string }) {
  return `${words.updated}:${day(updated)},${words.size}:${bytes(size)}`;
}
/** How many bytes a text takes in UTF-8. */
export function utf8Size(text: string) {
  let size = 0;
  for (const letter of text) {
    const code = letter.codePointAt(0)!;
    size += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return size;
}
