import { readFile } from "fs/promises";
import { batch, Clipboard, signal } from "nsh";
import type { MenuItem } from "nsh/desktop";
import { os } from "../../../ui/Desktop";
import { confirmAction, createFeedback } from "../../../ui/Feedback";
import type { AccountData, Entitlement } from "../../fixtures/account";
import type { Source } from "../../fixtures/subscriptions";
import { idOf, isUsed, profiles, updateEverything, useProfile } from "../../home/profiles";
import { accountStore } from "../../state/account";
import { GLOBAL } from "../../state/overrides";
import { profileView, subscriptionStore } from "../../state/subscriptions";
import { business } from "../../live";
import { accountStrings } from "../../strings/account";
import { bilingual, language } from "../../strings/feedback";
import { subscriptionStrings } from "../../strings/subscriptions";
import type { DesktopApp } from "../app";
import { s } from "./strings";


const words = bilingual(subscriptionStrings);
const w = bilingual(accountStrings);

export const nodeSeparator = "\u001f";
export const nodeRoute = (key: string, name: string) => `${key}${nodeSeparator}${name}`;
export const sourceName = (row: Source) => row.name || words.names[row.nameKey ?? 0];
export const planName = (plan: Entitlement) => plan.localName ?? plan.name ?? w.names[plan.id] ?? w.names[0];
export function planKey(account: AccountData, plan: Entitlement) {
  if (!business()) return `provider:${account.provider.name}:${plan.id}`;
  const row = profileView().rows.find(item => item.providerId === account.providerId && item.remoteId === plan.id);
  return `provider:${row?.id ?? `${account.providerId}:${plan.id}`}`;
}
export const sourceOrigin = (row: Source) => row.url ? row.url.split("/")[2] : row.filename ?? (row.id === "manual" ? s.manual : s.pasted);

export type EditTarget = { kind: "source"; id: string } | { kind: "plan"; host: string; id: number };

export function createSubscriptionsUi(app: DesktopApp) {
  const nav = app.navs[4];
  const store = subscriptionStore;
  const feedback = createFeedback();
  const addPrefill = signal<{ url: string; name: string }>({ url: "", name: "" });
  const nodesDialog = signal(false);
  const editDialog = signal<EditTarget | null>(null);
  const overrideDialog = signal<{ scope: string; name: string } | null>(null);
  const fileDialog = signal<{ path: string; text: string; name: string; nodes: number } | null>(null);
  const opened = signal<string[]>([]);
  const refreshing = signal<string[]>([]);

  async function openLink(prefill?: { url: string; name: string }) {
    let url = prefill?.url ?? "";
    if (!prefill && os !== "macos") {
      const text = (await Clipboard.readText().catch(() => "")).trim();
      if (/^https?:\/\/\S+$/i.test(text)) url = text;
    }
    addPrefill.set({ url, name: prefill?.name ?? "" });
    if (nav.top().id === "add") return;
    if (nav.depth() > 1) nav.popTo(1);
    nav.push("add");
  }
  async function importFile() {
    try {
      const row = await store.importFile(words.formats);
      if (!row) return false;
      feedback.show({ message: s.saved });
      if (nav.top().id === "add") nav.pop();
      return true;
    } catch { feedback.show({ message: s.unsupported, error: true }); return false; }
  }
  async function openFile(path: string) {
    const name = path.split(/[\\/]/).pop() ?? path;
    let text = "";
    try { text = await readFile(path, "utf8"); } catch { feedback.show({ message: s.unreadable(name), error: true }); return; }
    const nodes = store.inspectNodes(text).length || (/^\s*proxies:|"outbounds"\s*:/m.test(text) ? 18 : 0);
    fileDialog.set({ path, text, name, nodes });
  }
  async function importFileAt(request: { text: string; name: string }, name: string) {
    await store.importFileText(request.name, request.text, name);
    return true;
  }
  async function copy(url: string) {
    try { await store.copy(url); feedback.show({ message: s.copied }); }
    catch { feedback.show({ message: s.clipboard, error: true }); }
  }
  async function refresh(host: string) {
    if (refreshing().includes(host)) return;
    refreshing.update(list => [...list, host]);
    try { await accountStore.refresh(host); } finally { refreshing.update(list => list.filter(item => item !== host)); }
  }
  async function updateAll() {
    const links = store.listSubscriptions().filter(row => row.kind === "link" && row.state !== "updating").length;
    const total = accountStore.listAccounts().length + links;
    if (!total) return;
    await updateEverything(refresh);
    const failed = store.listSubscriptions().filter(row => row.kind === "link" && (row.state === "warning" || row.state === "broken")).length;
    feedback.show(failed ? { message: s.partial(total - failed, failed), error: true } : { message: s.updated });
  }
  async function remove(row: Source) {
    const yes = await confirmAction(language(), s.deleteTitle(sourceName(row)), s.deleteBody(row.nodes), s.deleteAction, true);
    if (!yes) return;
    batch(() => {
      if (nav.stack().some(route => route.arg === row.id || route.arg?.startsWith(`source:${row.id}#`))) nav.popTo(1);
      store.remove(row.id);
    });
  }
  async function signOut(account: AccountData) {
    const yes = await confirmAction(language(), w.confirm(account.provider.name), w.remove(account.email, account.subscriptions.length), s.signOutAction, true);
    if (!yes) return;
    batch(() => {
      nav.popTo(1);
      accountStore.signOut(account.provider.host);
    });
  }
  const test = (key: string) => void subscriptionStore.test(idOf(key));
  const toggle = (key: string) => opened.update(list => list.includes(key) ? list.filter(item => item !== key) : [...list, key]);

  function sourceMenu(row: Source, page = false): (MenuItem | false)[] {
    const link = row.kind === "link";
    return [
      { label: words.test, onSelect: () => test(`source:${row.id}`) },
      link && { label: s.update, shortcut: "mod+r", disabled: row.state === "updating", onSelect: () => void store.update(row) },
      !page && { label: s.details, onSelect: () => nav.push("source", row.id) },
      !!row.url && { label: s.copy, onSelect: () => void copy(row.url!) },
      { type: "separator" },
      row.id !== "manual" && { label: words.editInfoMenu, onSelect: () => editDialog.set({ kind: "source", id: row.id }) },
      { label: s.override, onSelect: () => overrideDialog.set({ scope: row.id, name: sourceName(row) }) },
      row.kind !== "text" && { label: s.rules, onSelect: () => app.go(1) },
      { label: s.pool, checked: row.inPool !== false, onSelect: () => store.configure(row.id, { inPool: row.inPool === false }) },
      { type: "separator" },
      { label: s.remove, destructive: true, onSelect: () => void remove(row) },
    ];
  }
  function planMenu(account: AccountData, plan: Entitlement, page = false): (MenuItem | false)[] {
    const host = account.provider.host;
    return [
      { label: words.test, onSelect: () => test(planKey(account, plan)) },
      { label: s.update, shortcut: "mod+r", disabled: !!plan.updating, onSelect: () => void accountStore.updatePlan(host, plan.id) },
      !page && { label: s.details, onSelect: () => nav.push("source", planKey(account, plan)) },
      !!plan.url && { label: s.copy, onSelect: () => void copy(plan.url!) },
      { type: "separator" },
      { label: words.editInfoMenu, onSelect: () => editDialog.set({ kind: "plan", host, id: plan.id }) },
      { label: s.override, onSelect: () => overrideDialog.set({ scope: planKey(account, plan), name: planName(plan) }) },
      { label: s.rules, onSelect: () => app.go(1) },
    ];
  }
  function accountMenu(account: AccountData): (MenuItem | false)[] {
    return [
      { label: s.details, onSelect: () => nav.push("provider", account.provider.host) },
      { label: w.refresh, disabled: refreshing().includes(account.provider.host), onSelect: () => void refresh(account.provider.host) },
      { label: `${w.profile}…`, onSelect: () => void openProfile(account) },
      { type: "separator" },
      { label: s.signOut, destructive: true, onSelect: () => void signOut(account) },
    ];
  }
  async function openProfile(account: AccountData) {
    try { await accountStore.openProvider(account.provider, "profile"); }
    catch { feedback.show({ message: w.openFailed, error: true }); }
  }
  function usePlan(account: AccountData, plan: Entitlement) {
    accountStore.choose(account.provider.host, plan.id);
    useProfile(planKey(account, plan));
  }
  const canUse = (key: string) => profiles().some(item => item.key === key);

  return {
    app, nav, feedback, addPrefill, nodesDialog, editDialog, overrideDialog, fileDialog, openFile, importFileAt, opened, refreshing,
    openLink, importFile, copy, refresh, updateAll, remove, signOut, toggle, sourceMenu, planMenu, accountMenu, openProfile, usePlan, canUse,
    isUsed, use: (key: string) => useProfile(key), openGlobal: () => overrideDialog.set({ scope: GLOBAL, name: "" }),
    newNode: (protocol: string) => nav.push("node", `new:${protocol}`),
  };
}
export type SubscriptionsUi = ReturnType<typeof createSubscriptionsUi>;
