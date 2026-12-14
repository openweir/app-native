// The links that open the app (D75), as the business layer reads them (profiles::links): a subscription
// to import (install-config, under the app's scheme and the ones Clash apps use), a provider to sign in
// to, and the tunnel's switch. Anything else is not a link of the app's.

export const schemes = ["openweir", "clash", "mihomo", "clashmeta"];

export type Link =
  | { kind: "install"; url: string; name: string }
  | { kind: "provider"; url: string }
  | { kind: "connect" } | { kind: "disconnect" } | { kind: "toggle" };

export function readLink(text: string): Link | null {
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^?#/]*)\/?(\?[^#]*)?/i.exec(text.trim());
  if (!match) return null;
  const scheme = match[1].toLowerCase();
  const action = match[2].toLowerCase();
  if (!schemes.includes(scheme)) return null;
  const query = new Map<string, string>();
  for (const pair of (match[3] ?? "").slice(1).split("&")) {
    const [key, value = ""] = pair.split("=");
    if (!key || query.has(key)) continue;
    try { query.set(key, decodeURIComponent(value.replace(/\+/g, " "))); } catch { return null; }
  }
  const url = query.get("url") ?? "";
  if (action === "install-config") return /^https?:\/\//i.test(url) ? { kind: "install", url, name: (query.get("name") ?? "").trim() } : null;
  if (scheme !== "openweir") return null;
  if (action === "provider") return /^https:\/\/[^/?#]+\/?$/i.test(url) ? { kind: "provider", url } : null;
  if (action === "connect" || action === "disconnect" || action === "toggle") return { kind: action };
  return null;
}
