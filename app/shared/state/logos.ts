import { effect, signal } from "nsh";
import type * as Api from "../api/types";
import { business, whenLive } from "../live";

// Accounts.logo returns validated data URLs on every platform (D181).

const hostOf = (origin: string) => origin.replace(/^https?:\/\//i, "").replace(/\/+$/, "").toLowerCase();

/** Each provider's logo as an image source, by host, once resolved. */
const sources = signal<Record<string, string>>({});
const asked = new Set<string>();

/** Learns the directory's providers' logos and resolves each once (a failed one is asked again next time). */
export function knowLogos(list: Api.ListedProvider[]) {
  const api = business();
  if (!api) return;
  for (const item of list) {
    const host = hostOf(item.origin);
    if (!item.logo || asked.has(host)) continue;
    asked.add(host);
    void api.Accounts.logo(item.logo)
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
