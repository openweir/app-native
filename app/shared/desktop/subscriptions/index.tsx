import { effect, keymap, signal, untracked, View } from "nsh";
import { Notice, os, type Crumb } from "../../../ui/Desktop";
import { accountStore } from "../../state/account";
import { subscriptionStore } from "../../state/subscriptions";
import { accountStrings } from "../../strings/account";
import { bilingual, common, say } from "../../strings/feedback";
import type { DesktopApp, Route } from "../app";
import { createSubscriptionsUi, sourceName } from "./controller";
import { Dialogs } from "./Dialogs";
import { SubscriptionList } from "./List";
import { NodeForm, resolveNode } from "./NodeForm";
import { nodeTitle } from "./nodes";
import { ProviderPage } from "./Provider";
import { SignInPage } from "./SignIn";
import { SourcePage } from "./Source";
import { s } from "./strings";

// The desktop's 订阅 entry (D23): the provider accounts and the imported subscriptions in one list, and the
// pages pushed from it onto the entry's stack — a provider, signing in, a subscription, a node's form —
// with the dialogs and the notice they share. Links from elsewhere (a URL scheme, the home's first-use card,
// a file opened with the app) arrive as `app.pending` and are handled here once the entry shows.
//
// Motion: dialogs fade in and out (FormDialog's `fade`); a row's chevron turns a quarter as its nodes open
// (150 ms, none with reduced motion) and the nodes appear in place; hover and press washes on rows and
// buttons (150 ms colour); the update spinner turns while a subscription updates (still with reduced motion);
// the notice appears at the bottom and leaves after 2 s. Pages swap in place, as the shell's other entries do.

const w = bilingual(accountStrings);
/** Subscriptions load once per run (the business layer reads them from disk): the first visit waits for it. */
let loaded = false;

export function SubscriptionsTab(props: { app: DesktopApp }) {
  const ui = createSubscriptionsUi(props.app);
  const nav = ui.nav;
  const loading = signal(!loaded);
  if (!loaded) void subscriptionStore.load().then(() => { loaded = true; loading.set(false); });

  // Links from elsewhere: a subscription to import (filled in, or empty from the first-use card), a provider to
  // sign in to (its address, or the directory), a configuration file opened with the app.
  effect(() => {
    const request = props.app.pending();
    if (!request || (request.kind !== "import" && request.kind !== "provider" && request.kind !== "file")) return;
    untracked(() => {
      props.app.pending.set(null);
      if (request.kind === "import") void ui.openLink(request.url ? { url: request.url, name: request.name } : undefined);
      else if (request.kind === "provider") { nav.reset(); nav.push("signin", request.url || undefined); }
      else void ui.openFile(request.path);
    });
  });

  // The add menu's shortcuts, while 订阅 shows (macOS's from its board; Windows and GNOME use Ctrl+L as GNOME's does).
  const keys = os === "macos" ? { link: "mod+n", file: "mod+o", text: "mod+shift+v" } : { link: "ctrl+l", file: "ctrl+o", text: "ctrl+shift+v" };
  keymap.bind(keys.link, () => void ui.openLink(), { when: "notEditing" });
  keymap.bind(keys.file, () => void ui.importFile(), { when: "notEditing" });
  keymap.bind(keys.text, () => ui.nodesDialog.set(true), { when: "notEditing" });

  /** What a page in the stack is called, for the crumbs of the pages above it. */
  function label(route: Route) {
    if (route.id === "root") return s.title;
    if (route.id === "source") { const row = subscriptionStore.listSubscriptions().find(item => item.id === route.arg); return row ? sourceName(row) : s.details; }
    if (route.id === "provider") return accountStore.listAccounts().find(item => item.provider.host === route.arg)?.provider.name ?? s.providers;
    if (route.id === "node") { const node = resolveNode(route.arg ?? "").node; return node ? nodeTitle(node) : s.node; }
    return w.login;
  }
  const crumbs = (): Crumb[] => nav.stack().slice(0, -1).map((route, index) => ({ label: label(route), onPress: () => nav.popTo(index + 1) }));

  return <View class="flex-1 min-w-0">
    <Each of={[nav.top()]} key={route => `${route.id}\u0000${route.arg ?? ""}`}>{route => {
      const page = untracked(route);
      if (page.id === "provider") return <ProviderPage ui={ui} host={page.arg ?? ""} />;
      if (page.id === "signin") return <SignInPage ui={ui} address={page.arg} />;
      if (page.id === "source") return <SourcePage ui={ui} id={page.arg ?? ""} />;
      if (page.id === "node") return <NodeForm ui={ui} arg={page.arg ?? ""} parents={crumbs()} />;
      return <SubscriptionList ui={ui} loading={loading()} />;
    }}</Each>
    <Dialogs ui={ui} />
    <Notice state={ui.feedback} undo={say(common.undo)} dismiss={say(common.dismiss)} />
  </View>;
}
