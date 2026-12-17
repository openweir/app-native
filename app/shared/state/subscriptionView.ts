import type { Node } from "../fixtures/home";
import type { Entitlement } from "../fixtures/account";
import type { Source } from "../fixtures/subscriptions";
import { nodesOf, updateQueue, type Profile } from "../home/profiles";
import { ago } from "../live";
import { accountStore } from "./account";
import { subscriptionStore } from "./subscriptions";
import { accountStrings } from "../strings/account";
import { bilingual } from "../strings/feedback";
import { phoneSubscriptionStrings, subscriptionStrings } from "../strings/subscriptions";

const words = bilingual(subscriptionStrings);
const t = bilingual(phoneSubscriptionStrings);
const w = bilingual(accountStrings);

export const sourceTitle = (row: Source) => row.name || words.names[row.nameKey ?? 0];
export const planTitle = (plan: Entitlement) => plan.localName ?? plan.name ?? w.names[plan.id] ?? w.names[0];
export const shortDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.slice(5) : date;
export const gb = (value: number) => String(Number(value.toFixed(1)));
export const sourceHost = (row: Source) => row.url ? row.url.split("/")[2] : row.filename ?? "";

export function planLine(plan: Entitlement): { text: string; warn: boolean } {
  if (plan.updating) return { text: words.updatingRow, warn: false };
  if (plan.updateFailed) return { text: words.failed, warn: true };
  const usage = plan.total ? `${gb(plan.used)} / ${gb(plan.total)} GB` : "";
  if (plan.status === "high") return { text: [usage, words.almostFull].filter(Boolean).join(" · "), warn: true };
  if (plan.status === "expiring") return { text: [usage, w.expiring].filter(Boolean).join(" · "), warn: true };
  return { text: [usage, words.expiresOn(shortDate(plan.expires))].filter(Boolean).join(" · "), warn: false };
}

export function sourceLine(row: Source, key = `source:${row.id}`): { text: string; warn: boolean } {
  if (row.state === "updating" || updateQueue.running(key)) return { text: words.updatingRow, warn: false };
  if (updateQueue.waiting(key)) return { text: words.waiting, warn: false };
  const pool = row.inPool === false ? words.outside : "";
  if (row.kind === "file") return { text: [words.localFile, updateQueue.progress() ? words.noUpdate : pool].filter(Boolean).join(" · "), warn: false };
  if (row.state === "warning") return { text: words.failed, warn: true };
  if (row.state === "broken") return { text: words.expiredLink, warn: true };
  const usage = row.usage ? row.usage.replace(/\s*\/\s*∞$/, "") : "";
  return { text: [usage, row.expires ? words.expiresOn(shortDate(row.expires)) : "", usage ? "" : sourceHost(row), pool].filter(Boolean).join(" · "), warn: false };
}

export function regionSummary(list: Node[], count: number) {
  const tally = new Map<string, number>();
  for (const node of list) tally.set(node.region.name, (tally.get(node.region.name) ?? 0) + 1);
  const ranked = [...tally].sort((a, b) => b[1] - a[1]);
  const named = ranked.slice(0, ranked.length > 4 ? 3 : 4).map(([name, n]) => `${name} ${n}`);
  const rest = ranked.slice(named.length).reduce((sum, [, n]) => sum + n, 0);
  return words.summary(count, [...named, ...(rest ? [`${words.other} ${rest}`] : [])].join(words.listJoin));
}

export interface Detail {
  title: string; key: string; nodes: number; list: Node[];
  used?: number; total?: number; usage?: string; expires?: string;
  source: string; sourcePress?: () => void; url?: string;
  updated: string; updating: boolean; failed: boolean; broken: boolean; update?: () => void;
  pool?: boolean; setPool?: (on: boolean) => void; scope: string; edit?: () => void; remove?: boolean; dropped?: number;
}

export function sourceDetail(row: Source): Detail {
  const key = `source:${row.id}`;
  const [used, total] = (row.usage ?? "").split("/").map(part => parseFloat(part));
  return {
    title: sourceTitle(row), key, nodes: row.nodes, list: nodesOf(key, row.nodes),
    used: Number.isFinite(used) ? used : undefined, total: Number.isFinite(total) && total > 0 ? total : undefined, usage: row.usage, expires: row.expires,
    source: row.kind === "file" ? words.localFile : sourceHost(row), url: row.url,
    updated: row.state === "updating" ? words.updatingRow : row.updatedAt ? ago(row.updatedAt) : row.updated < 0 ? t.whenNow : t.when[row.updated] ?? "",
    updating: row.state === "updating", failed: row.state === "warning", broken: row.state === "broken",
    update: row.kind === "link" ? () => void subscriptionStore.update(row) : undefined,
    pool: row.inPool !== false, setPool: on => subscriptionStore.configure(row.id, { inPool: on }), scope: row.id, remove: true, dropped: row.droppedEdits,
  };
}

export function planDetail(item: Profile, open: (host: string) => void): Detail | null {
  const account = accountStore.listAccounts().find(entry => entry.provider.host === item.host);
  const plan = account?.subscriptions.find(sub => sub.id === item.plan);
  if (!account || !plan) return null;
  return {
    title: item.title, key: item.key, nodes: item.nodes ?? plan.nodes, list: nodesOf(item.key, item.nodes ?? plan.nodes),
    used: plan.total ? plan.used : undefined, total: plan.total || undefined, usage: plan.total ? `${gb(plan.used)} / ${gb(plan.total)} GB` : undefined, expires: plan.expires,
    source: `${account.provider.name} · ${account.email}`, sourcePress: () => open(account.provider.host), url: plan.url,
    updated: plan.updating ? words.updatingRow : plan.updatedAt ? ago(plan.updatedAt) : t.when[0],
    updating: !!plan.updating, failed: !!plan.updateFailed, broken: false,
    update: () => void accountStore.updatePlan(account.provider.host, plan.id), scope: item.key,
  };
}

