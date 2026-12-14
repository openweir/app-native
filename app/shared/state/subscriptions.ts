import { regions, type Node } from "../fixtures/home";
import { protocolOf, visibleFields, type Values } from "../protocols";
import type * as Api from "../api/types";
import { samples } from "../samples";
import { Clipboard, computed, effect, Picker, signal } from "nsh";
import { mkdir, unlink, writeFile } from "fs/promises";
import process from "process";
import { sources, type Source } from "../fixtures/subscriptions";
import { business, call, watched } from "../live";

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

const GB = 1024 ** 3;
const gigabytes = (value: number) => Number((value / GB).toFixed(1));
const day = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);
/** Statuses that mean the subscription can't be used as it is. */
const broken = new Set(["no_nodes", "unusable", "expired", "traffic_used_up", "disabled", "provider_link_unavailable"]);

/** An imported subscription as the business layer lists it (no link: it keeps that to itself). */
export function sourceOf(row: Api.ProfileRow, updating: boolean): Source {
  const usage = row.usage ?? undefined;
  return {
    id: row.id, name: row.name, kind: row.kind === "manual" ? "text" : row.kind === "link" ? "link" : "file", filename: row.kind === "file" ? row.name : undefined,
    nodes: row.proxyCount ?? 0, traffic: usage, active: row.active, autoUpdate: row.autoUpdate, inPool: row.inPool,
    usage: usage && (usage.upload || usage.download || usage.total)
      ? `${gigabytes(usage.upload + usage.download)} / ${usage.total ? `${gigabytes(usage.total)} GB` : "∞"}` : undefined,
    expires: usage?.expire ? day(usage.expire) : undefined,
    updated: 0, updatedAt: row.updatedAt, hours: row.hours,
    state: updating ? "updating" : broken.has(row.status) ? "broken" : row.updateFailed || row.status === "update_failed" ? "warning" : "ready",
  };
}

/** The business layer's profile list (D144), watched once for every store that reads it. */
export const profileView = watched(api => api.Profiles.view(), { rows: [], active: null } satisfies Api.ProfilesView);

interface ManualSettings { name: string; protocol: string; server: string; port: string; values: Values }
function documentOf(settings: ManualSettings) {
  const protocol = protocolOf(settings.protocol);
  const proxy: Record<string, unknown> = { name: settings.name.trim(), type: settings.protocol };
  if (protocol.address !== false) { proxy.server = settings.server.trim(); proxy.port = Number(settings.port); }
  for (const field of visibleFields(protocol, settings.values)) {
    const value = settings.values[field.key];
    if (field.local || value === undefined || value === "") continue;
    const path = field.key.split(".");
    const key = path.pop()!;
    let target = proxy;
    for (const part of path) target = (target[part] ??= {}) as Record<string, unknown>;
    target[key] = field.kind === "number" ? Number(value) : field.kind === "list" ? String(value).split(",").map(item => item.trim()).filter(Boolean) : value;
  }
  return JSON.stringify(proxy);
}

export function createSubscriptions(initial = samples ? sources : []) {
  const sampleRows = signal(initial);
  // On the business layer: its imported subscriptions (a provider's are the account's), each
  // marked as updating while its update runs.
  const updating = signal<string[]>([]);
  const liveRows = computed(() => profileView().rows.filter(row => row.kind !== "provider").map(row => sourceOf(row, updating().includes(row.id))));
  const rows = Object.assign(() => business() ? liveRows() : sampleRows(), { update: sampleRows.update });
  let next = 0;
  const wait = () => new Promise<void>(resolve => setTimeout(resolve, 450));
  function add(data: Omit<Source, "id" | "updated" | "state">) {
    const row: Source = { ...data, id: `external-${++next}`, updated: -1, state: "ready" };
    rows.update(items => [...items, row]);
    return row;
  }
  // Nodes added by hand (D53): one local subscription holds them, its count following them.
  const manualNodes = signal<Node[]>([]);
  let revision = 0;
  effect(() => {
    const api = business();
    if (!api) return;
    const ticket = ++revision;
    if (!profileView().rows.some(row => row.kind === "manual")) { manualNodes.set([]); return; }
    void api.Profiles.manualNodes().then(text => {
      if (ticket !== revision) return;
      const items = JSON.parse(text) as { name: string; protocol: string; code: string }[];
      manualNodes.set(items.map(({ name, protocol, code }) => ({ name, protocol, latency: null,
        region: regions.find(region => region.code === code) ?? { name: code, code, index: -1, point: [], landIndex: null } })));
    }).catch(reason => console.error(String(reason)));
  });
  function addManualNode(node: Node, name: string, settings?: ManualSettings) {
    const api = business();
    if (api) {
      if (!settings) throw new Error("Manual node settings are required");
      return call(() => api.Profiles.addManualNode(documentOf(settings)));
    }
    manualNodes.update(list => [...list, node]);
    if (rows().some(item => item.id === "manual")) patch("manual", { nodes: manualNodes().length, updated: -1 });
    else rows.update(items => [...items, { id: "manual", name, kind: "text", nodes: 1, updated: -1, state: "ready" } as Source]);
  }
  function patch(id: string, changes: Partial<Source>) {
    rows.update(items => items.map(item => item.id === id ? { ...item, ...changes } : item));
  }
  function previewLink(url: string) {
    if (business()) return null;
    if (!/^https:\/\/sub\.example\.com\/s\/(7f3a|qr)$/.test(url)) return null;
    return { nodes: 24, remaining: 161.8, expires: "2026-12-31", nameKey: 0 };
  }
  async function importFromLink(url: string, name: string, autoUpdate = true, inPool = true, hours = 24) {
    validate(url);
    const api = business();
    if (api) return call(() => api.Profiles.importUrl(url, name || null, autoUpdate, hours, inPool));
    await wait();
    if (/\/(403|2b81d0)/.test(url)) throw new Error("forbidden");
    const preview = previewLink(url);
    return add({ kind: "link", url, autoUpdate, inPool, name: name || (preview ? "" : url.split("/")[2]), nameKey: preview?.nameKey, nodes: 24, usage: "38.2 / 200 GB", expires: "2026-12-31" });
  }
  async function importText(text: string, name: string) {
    const nodes = inspectNodes(text).length;
    if (!nodes) throw new Error("unsupported");
    const api = business();
    if (api) return call(() => api.Profiles.importLinks(text, name));
    await wait();
    return add({ kind: "text", name, nodes });
  }
  async function importFile(label: string) {
    const [picked] = await Picker.pickFiles({ filters: [{ name: label, extensions: ["yaml", "yml", "json", "txt"] }], maxSize: 4194304 });
    if (!picked) return;
    if (!picked.file || !/\.(ya?ml|json|txt)$/i.test(picked.name)) throw new Error("unsupported");
    const api = business();
    if (api) return importThroughFile(api, picked.name, new Uint8Array(await picked.file.arrayBuffer()));
    return importFileText(picked.name, await picked.file.text());
  }
  /** The business layer reads a file from a path: the bytes go to the app's temporary folder first. */
  async function importThroughFile(api: NonNullable<ReturnType<typeof business>>, filename: string, bytes: Uint8Array) {
    if (!process.dataDir) throw new Error("storage_failed");
    const folder = `${process.dataDir}/tmp/import`;
    const path = `${folder}/${filename.replace(/[\\/]/g, "_")}`;
    await mkdir(folder, { recursive: true });
    try {
      await writeFile(path, bytes);
      return await call(() => api.Profiles.importFile(path));
    }
    finally { await unlink(path).catch(() => undefined); }
  }
  /** Imports a configuration file's text (a file the desktop app was opened with, read by its caller). */
  async function importFileText(filename: string, text: string, name?: string) {
    const api = business();
    if (api) return importThroughFile(api, filename, new TextEncoder().encode(text));
    const count = inspectNodes(text).length || (/^\s*proxies:|"outbounds"\s*:/m.test(text) ? 18 : 0);
    if (!count) throw new Error("unsupported");
    return add({ kind: "file", filename, name: name?.trim() || filename, nodes: count });
  }
  function edit(id: string, name: string, url?: string) {
    if (!name) throw new Error("required");
    if (url !== undefined) validate(url);
    const api = business();
    if (api) return call(() => api.Profiles.edit(id, { name, url: url ?? null }));
    patch(id, url === undefined ? { name } : { name, url });
  }
  async function update(row: Source) {
    const api = business();
    if (api) {
      if (row.kind !== "link" || updating().includes(row.id)) return;
      updating.update(list => [...list, row.id]);
      // A failed update shows on the row (the business layer marks it); the reason goes to the log.
      try { await api.Profiles.update(row.id); }
      catch (error) { console.error(`update ${row.id}: ${String(error)}`); }
      finally { updating.update(list => list.filter(item => item !== row.id)); }
      return;
    }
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
  return { listSubscriptions: () => rows(), manualNodes: () => manualNodes(), addManualNode, importFromLink, importFile, importFileText, importText, edit, update, copy,
    editManualNode(name: string, settings: ManualSettings) {
      const api = business();
      if (api) return call(() => api.Profiles.editManualNode(name, documentOf(settings)));
      manualNodes.update(list => list.map(node => node.name === name ? { ...node, name: settings.name, protocol: settings.protocol } : node));
    },
    removeManualNode(name: string) {
      const api = business();
      if (api) return call(() => api.Profiles.removeManualNode(name));
      manualNodes.update(list => list.filter(node => node.name !== name));
      if (manualNodes().length) patch("manual", { nodes: manualNodes().length });
      else rows.update(items => items.filter(item => item.id !== "manual"));
    },
    load: wait, inspectNodes, previewLink,
    configure: (id: string, changes: Pick<Source, "autoUpdate" | "inPool">) => {
      const api = business();
      if (api) return void call(async () => {
        const row = rows().find(item => item.id === id);
        if (changes.inPool != null && row?.inPool !== changes.inPool) await api.Profiles.setInPool(id, changes.inPool);
        if (changes.autoUpdate != null && row?.autoUpdate !== changes.autoUpdate) await api.Profiles.setAutoUpdate(id, changes.autoUpdate);
      }).catch(error => console.error(String(error)));
      patch(id, changes);
    },
    remove: (id: string) => {
      const api = business();
      if (api) return call(() => api.Profiles.remove(id));
      rows.update(items => items.filter(item => item.id !== id));
    },
    paste: () => Clipboard.readText(), scan: (nodes: boolean) => nodes ? "vless://sample@hk.example:443#HK" : "https://sub.example.com/s/qr" };
}

export const subscriptionStore = createSubscriptions();
