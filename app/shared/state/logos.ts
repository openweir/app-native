import { effect, platform, signal } from "nsh";
import { readFile } from "fs/promises";
import type * as Api from "../api/types";
import { business, whenLive } from "../live";

// Providers' logos (D45, D59): the public directory names each provider's logo, and the business
// layer downloads, checks and caches it as a local file (PNG, WebP or SVG, `Accounts.logo`). The
// desktops' Image shows the file itself; the phones' Image takes no local file, so there it is read
// into a blob URL. A provider the directory doesn't list, or whose logo can't be had, keeps its
// initial.

const hostOf = (origin: string) => origin.replace(/^https?:\/\//i, "").replace(/\/+$/, "").toLowerCase();
const types: Record<string, string> = { png: "image/png", webp: "image/webp", svg: "image/svg+xml" };

/** Each provider's logo as an image source, by host, once resolved. */
const sources = signal<Record<string, string>>({});
const asked = new Set<string>();

/** An image source for a cached logo file: the file on a desktop, its bytes elsewhere. */
async function sourceOf(path: string): Promise<string | null> {
  if (platform.desktop) return path;
  try {
    const bytes = await readFile(path);
    const type = types[path.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
    return URL.createObjectURL(new Blob([bytes], { type }));
  } catch { return null; }
}

/** Learns the directory's providers' logos and resolves each once (a failed one is asked again next time). */
export function knowLogos(list: Api.ListedProvider[]) {
  const api = business();
  if (!api) return;
  for (const item of list) {
    const host = hostOf(item.origin);
    if (!item.logo || asked.has(host)) continue;
    asked.add(host);
    void api.Accounts.logo(item.logo)
      .then(path => path ? sourceOf(path) : null)
      .then(source => {
        if (source) sources.update(map => ({ ...map, [host]: source }));
        else asked.delete(host);
      }, () => { asked.delete(host); });
  }
}

/** A provider's logo as an image source, once resolved; undefined until then, or without one. */
export const logoOf = (host: string) => sources()[host.toLowerCase()];

let listed = false;
/** While there is an account, its providers' logos are read from the directory, once a run. Call it
 * where a store is made (module level or the store's own making), not in a page. */
export function logosForAccounts(hosts: () => string[]) {
  whenLive(api => effect(() => {
    if (listed || !hosts().length) return;
    listed = true;
    api.Accounts.directory().then(knowLogos, () => { listed = false; });
  }));
}
