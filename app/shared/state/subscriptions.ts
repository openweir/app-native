import type { Node } from "../fixtures/home";
import { samples } from "../samples";
import { Clipboard, Picker, signal } from "nsh";
import { sources, type Source } from "../fixtures/subscriptions";

export function incomingLink(raw: string) {
  if (!/^(openweir:\/\/|clash:\/\/install-config\?)/i.test(raw)) return raw;
  const match = raw.match(/[?&]url=([^&#]+)/i);
  try { return decodeURIComponent(match?.[1] ?? ""); } catch { return ""; }
}

export function inspectNodes(text: string) {
  const lines = text.trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!lines.every(line => /^(vless|vmess|ss|ssr|trojan|hysteria2|hy2|tuic):\/\/\S+$/i.test(line))) return [];
  return lines.map(line => {
    const protocol = line.split(":")[0].toUpperCase();
    const fragment = line.split("#")[1];
    try { return fragment ? `${decodeURIComponent(fragment)} · ${protocol}` : protocol; }
    catch { return protocol; }
  });
}

function validate(url: string) {
  if (!/^https?:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*(?::\d+)?(?:[/?#][^\s]*)?$/i.test(url)) throw new Error("invalid");
}

export function createSubscriptions(initial = samples ? sources : []) {
  const rows = signal(initial);
  let next = 0;
  const wait = () => new Promise<void>(resolve => setTimeout(resolve, 450));
  function add(data: Omit<Source, "id" | "updated" | "state">) {
    const row: Source = { ...data, id: `external-${++next}`, updated: -1, state: "ready" };
    rows.update(items => [...items, row]);
    return row;
  }
  // Nodes added by hand (D53): one local subscription holds them, its count following them.
  const manualNodes = signal<Node[]>([]);
  function addManualNode(node: Node, name: string) {
    manualNodes.update(list => [...list, node]);
    if (rows().some(item => item.id === "manual")) patch("manual", { nodes: manualNodes().length, updated: -1 });
    else rows.update(items => [...items, { id: "manual", name, kind: "text", nodes: 1, updated: -1, state: "ready" } as Source]);
  }
  function patch(id: string, changes: Partial<Source>) {
    rows.update(items => items.map(item => item.id === id ? { ...item, ...changes } : item));
  }
  function previewLink(url: string) {
    if (!/^https:\/\/sub\.example\.com\/s\/(7f3a|qr)$/.test(url)) return null;
    return { nodes: 24, remaining: 161.8, expires: "2026-12-31", nameKey: 0 };
  }
  async function importFromLink(url: string, name: string, autoUpdate = true, inPool = true) {
    validate(url);
    await wait();
    if (/\/(403|2b81d0)/.test(url)) throw new Error("forbidden");
    const preview = previewLink(url);
    return add({ kind: "link", url, autoUpdate, inPool, name: name || (preview ? "" : url.split("/")[2]), nameKey: preview?.nameKey, nodes: 24, usage: "38.2 / 200 GB", expires: "2026-12-31" });
  }
  async function importText(text: string, name: string) {
    const nodes = inspectNodes(text).length;
    if (!nodes) throw new Error("unsupported");
    await wait();
    return add({ kind: "text", name, nodes });
  }
  async function importFile(label: string) {
    const [picked] = await Picker.pickFiles({ filters: [{ name: label, extensions: ["yaml", "yml", "json", "txt"] }], maxSize: 4194304 });
    if (!picked) return;
    if (!picked.file || !/\.(ya?ml|json|txt)$/i.test(picked.name)) throw new Error("unsupported");
    const text = await picked.file.text();
    const count = inspectNodes(text).length || (/^\s*proxies:|"outbounds"\s*:/m.test(text) ? 18 : 0);
    if (!count) throw new Error("unsupported");
    return add({ kind: "file", filename: picked.name, name: picked.name, nodes: count });
  }
  function edit(id: string, name: string, url?: string) {
    if (!name) throw new Error("required");
    if (url !== undefined) validate(url);
    patch(id, url === undefined ? { name } : { name, url });
  }
  async function update(row: Source) {
    if (!row.url || row.state === "updating") return;
    patch(row.id, { state: "updating" });
    await wait();
    if (/\/(403|404)/.test(row.url)) patch(row.id, { state: "broken" });
    else if (row.url.includes("/503")) patch(row.id, { state: "warning" });
    else patch(row.id, { state: "ready", updated: -1 });
  }
  async function copy(url: string) {
    if (await Clipboard.writeText(url) === "failed") throw new Error("clipboard");
  }
  return { listSubscriptions: () => rows(), manualNodes: () => manualNodes(), addManualNode, importFromLink, importFile, importText, edit, update, copy,
    load: wait, inspectNodes, previewLink,
    configure: (id: string, changes: Pick<Source, "autoUpdate" | "inPool">) => patch(id, changes),
    remove: (id: string) => rows.update(items => items.filter(item => item.id !== id)),
    paste: () => Clipboard.readText(), scan: (nodes: boolean) => nodes ? "vless://sample@hk.example:443#HK" : "https://sub.example.com/s/qr" };
}

export const subscriptionStore = createSubscriptions();
