import type { Usage } from "./api/types";

export const unlimited = "∞";

const GB = 1024 ** 3;
export function bytes(value: number) {
  const units = ["B", "K", "M", "G", "T", "P"];
  let index = 0;
  while (value >= 1024 && index < units.length - 1) { value /= 1024; index++; }
  return index === 0 ? `${Math.round(value)}B` : `${value.toFixed(2)}${units[index]}`;
}
/** A live rate as the tray, the VPN notification and the Dynamic Island show it: K or M only, 0K when idle, at most four digits. */
function rateParts(bytesPerSecond: number): [string, "K" | "M"] {
  let value = Math.max(0, bytesPerSecond) / 1024;
  let unit: "K" | "M" = "K";
  if (Math.round(value) >= 1000) { value /= 1024; unit = "M"; }
  const tenths = Math.round(value * 10);
  const number = tenths === 0 ? "0" : value < 10 ? (tenths === 100 ? "10" : `${Math.floor(tenths / 10)}.${tenths % 10}`) : `${Math.min(Math.round(value), 9999)}`;
  return [number, unit];
}
export const shortRate = (bytesPerSecond: number) => rateParts(bytesPerSecond).join("");
export const longRate = (bytesPerSecond: number) => { const [number, unit] = rateParts(bytesPerSecond); return `${number} ${unit}B/s`; };
export const idleRate = (bytesPerSecond: number) => rateParts(bytesPerSecond)[0] === "0";
export function day(seconds: number) {
  const date = new Date(seconds * 1000);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
export function trafficLine(usage: Usage, words: { total: string; expire: string }) {
  return `↑:${bytes(usage.upload)},↓:${bytes(usage.download)},${words.total}:${usage.total ? bytes(usage.total) : unlimited},${words.expire}:${usage.expire ? day(usage.expire) : unlimited}`;
}
export function usageOf(upload: number, download: number, total: number, expires?: string): Usage {
  return { upload: upload * GB, download: download * GB, total: total * GB, expire: expires ? Date.parse(`${expires}T00:00:00`) / 1000 : 0 };
}

export function fileLine(updated: number, size: number, words: { updated: string; size: string }) {
  return `${words.updated}:${day(updated)},${words.size}:${bytes(size)}`;
}
export function utf8Size(text: string) {
  let size = 0;
  for (const letter of text) {
    const code = letter.codePointAt(0)!;
    size += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return size;
}
