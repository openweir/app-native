import { readFile } from "fs/promises";
import { batch, Clipboard, signal } from "nsh";
import type { MenuItem } from "nsh/desktop";
import { os } from "../../../ui/Desktop";
import { confirmAction, createFeedback } from "../../../ui/Feedback";
import type { AccountData, Entitlement } from "../../fixtures/account";
import type { Source } from "../../fixtures/subscriptions";
import { isUsed, profiles, useProfile } from "../../home/profiles";
import { accountStore } from "../../state/account";
import { GLOBAL } from "../../state/overrides";
import { subscriptionStore } from "../../state/subscriptions";
import { accountStrings } from "../../strings/account";
import { bilingual, language } from "../../strings/feedback";
import { subscriptionStrings } from "../../strings/subscriptions";
import type { DesktopApp } from "../app";
import { intervalOf } from "./nodes";
import { s } from "./strings";

// The 订阅 entry's shared state and commands (D23): which dialog is open and with what, which items are opened
// onto their nodes, the one notice, and what each menu item does — so the list, a subscription's page and
// the provider page offer the same commands from the same place.

const words = bilingual(subscriptionStrings);
const w = bilingual(accountStrings);

export const sourceName = (row: Source) => row.name || words.names[row.nameKey ?? 0];
export const planName = (plan: Entitlement) => plan.localName ?? plan.name ?? w.names[plan.id] ?? w.names[0];
export const planKey = (account: AccountData, plan: Entitlement) => `provider:${account.provider.name}:${plan.id}`;
/** Where an imported subscription comes from: its host, or its file. */
export const sourceOrigin = (row: Source) => row.url ? row.url.split("/")[2] : row.filename ?? (row.id === "manual" ? s.manual : s.pasted);

/** What the 编辑信息 dialog edits: an imported subscription (name and link) or a provider's plan (its name here). */
export type EditTarget = { kind: "source"; id: string } | { kind: "plan"; host: string; id: number };

export function createSubscriptionsUi(app: DesktopApp) {
  const nav = app.navs[4];
  const store = subscriptionStore;
  const feedback = createFeedback();
  const linkDialog = signal<{ url: string; name: string } | null>(null);
  const nodesDialog = signal(false);
  const editDialog = signal<EditTarget | null>(null);
  const overrideDialog = signal<{ scope: string; name: string } | null>(null);
  /** A configuration file the app was opened with: where it is, its text, its name and how many nodes it holds. */
  const fileDialog = signal<{ path: string; text: string; name: string; nodes: number } | null>(null);
  /** The items opened onto their nodes, by key (kept while the user visits other pages). */
  const opened = signal<string[]>([]);
  /** 全部更新: how many of the updates have finished, of how many. */
  const updating = signal<{ done: number; total: number } | null>(null);
  /** The provider accounts being refreshed, by host. */
  const refreshing = signal<string[]>([]);

  /** 从链接导入, filled in with `prefill`; on Windows and GNOME a link on the clipboard fills it (their boards). */
  async function openLink(prefill?: { url: string; name: string }) {
    if (prefill) { linkDialog.set(prefill); return; }
    let url = "";
    if (os !== "macos") {
      const text = (await Clipboard.readText().catch(() => "")).trim();
      if (/^https?:\/\/\S+$/i.test(text)) url = text;
    }
    linkDialog.set({ url, name: "" });
  }
  async function importFile() {
    try {
      const row = await store.importFile(words.formats);
      if (row) feedback.show({ message: s.saved });
    } catch { feedback.show({ message: s.unsupported, error: true }); }
  }
  /** A file opened with the app (nsh.json fileTypes): read here (state/ stays free of fs), checked, then shown to import. */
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
  /** 全部更新: every provider account and every link subscription, together. */
  async function updateAll() {
    if (updating()) return;
    const jobs = [
      ...accountStore.listAccounts().map(account => () => refresh(account.provider.host)),
      ...store.listSubscriptions().filter(row => row.kind === "link" && row.state !== "updating").map(row => () => store.update(row)),
    ];
    if (!jobs.length) return;
    updating.set({ done: 0, total: jobs.length });
    await Promise.all(jobs.map(job => job().finally(() => updating.update(state => state && { ...state, done: state.done + 1 }))));
    updating.set(null);
    const failed = store.listSubscriptions().filter(row => row.kind === "link" && (row.state === "warning" || row.state === "broken")).length;
    feedback.show(failed ? { message: s.partial(jobs.length - failed, failed), error: true } : { message: s.updated });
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
  const toggle = (key: string) => opened.update(list => list.includes(key) ? list.filter(item => item !== key) : [...list, key]);

  /** An imported subscription's commands: its ⋯ button, a right click and its page offer the same. */
  function sourceMenu(row: Source, page = false): (MenuItem | false)[] {
    const link = row.kind === "link";
    return [
      !page && { label: s.details, onSelect: () => nav.push("source", row.id) },
      !page && { type: "separator" },
      { label: s.edit, onSelect: () => editDialog.set({ kind: "source", id: row.id }) },
      { label: s.update, disabled: !link || row.state === "updating", onSelect: () => void store.update(row) },
      link && { label: s.auto(s.intervals[intervalOf(row.id)]), checked: row.autoUpdate !== false,
        onSelect: () => store.configure(row.id, { autoUpdate: row.autoUpdate === false, inPool: row.inPool }) },
      !!row.url && { label: s.copy, onSelect: () => void copy(row.url!) },
      { type: "separator" },
      { label: s.override, onSelect: () => overrideDialog.set({ scope: row.id, name: sourceName(row) }) },
      // Pasted nodes bring no rules of their own (D43).
      { label: s.rules, disabled: row.kind === "text", onSelect: () => app.go(1) },
      { label: s.pool, checked: row.inPool !== false, onSelect: () => store.configure(row.id, { autoUpdate: row.autoUpdate, inPool: row.inPool === false }) },
      { type: "separator" },
      { label: s.remove, onSelect: () => void remove(row) },
    ];
  }
  /** A provider's plan's commands: what applies to a plan the provider keeps (no delete: signing out removes them). */
  function planMenu(account: AccountData, plan: Entitlement, page = false): (MenuItem | false)[] {
    const host = account.provider.host;
    return [
      !page && { label: s.details, onSelect: () => nav.push("provider", host) },
      !page && { type: "separator" },
      { label: s.edit, onSelect: () => editDialog.set({ kind: "plan", host, id: plan.id }) },
      { label: s.update, disabled: !!plan.updating, onSelect: () => void accountStore.updateSource(host, plan.id) },
      !!plan.url && { label: s.copy, onSelect: () => void copy(plan.url!) },
      { type: "separator" },
      { label: s.override, onSelect: () => overrideDialog.set({ scope: planKey(account, plan), name: planName(plan) }) },
      { label: s.rules, onSelect: () => app.go(1) },
    ];
  }
  /** A provider account's commands. */
  function accountMenu(account: AccountData): (MenuItem | false)[] {
    return [
      { label: s.details, onSelect: () => nav.push("provider", account.provider.host) },
      { label: w.refresh, disabled: refreshing().includes(account.provider.host), onSelect: () => void refresh(account.provider.host) },
      { label: `${w.profile}…`, onSelect: () => void openProfile(account) },
      { type: "separator" },
      { label: s.signOut, onSelect: () => void signOut(account) },
    ];
  }
  async function openProfile(account: AccountData) {
    try { await accountStore.openProvider(account.provider, "profile"); }
    catch { feedback.show({ message: w.openFailed, error: true }); }
  }
  /** Uses a plan (D47): in place of the one in use, or while combining beside them; the account remembers it. */
  function usePlan(account: AccountData, plan: Entitlement) {
    accountStore.choose(account.provider.host, plan.id);
    useProfile(planKey(account, plan));
  }
  const canUse = (key: string) => profiles().some(item => item.key === key);

  return {
    app, nav, feedback, linkDialog, nodesDialog, editDialog, overrideDialog, fileDialog, openFile, importFileAt, opened, updating, refreshing,
    openLink, importFile, copy, refresh, updateAll, remove, signOut, toggle, sourceMenu, planMenu, accountMenu, openProfile, usePlan, canUse,
    isUsed, use: (key: string) => useProfile(key), openGlobal: () => overrideDialog.set({ scope: GLOBAL, name: "" }),
    newNode: (protocol: string) => nav.push("node", `new:${protocol}`),
  };
}
export type SubscriptionsUi = ReturnType<typeof createSubscriptionsUi>;
