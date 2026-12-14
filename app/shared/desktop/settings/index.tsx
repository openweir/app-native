import { batch, computed, effect, host, untracked, View } from "nsh";
import { Button, Empty, Label, Notice, Page, Switcher } from "../../../ui/Desktop";
import { Spinner } from "../../../ui/DesktopItems";
import { common, say } from "../../strings/feedback";
import type { DesktopApp } from "../app";
import { AboutPage, LicencesPage, NotesPage } from "./about";
import { Advanced, RestoreDialog, startRestore } from "./advanced";
import { Connection } from "./connection";
import { DiagnosticsPage, ResetPage, UpdatesPage } from "./data";
import { General } from "./general";
import { DnsPage, FrontProxyPage, LatencyPage, TcpPage, UdpPage } from "./network";
import { routes, sectionOf, type SettingsRoute } from "./shared";
import { t } from "./strings";

// 设置 (D23: an entry of the main window's sidebar; the boards' separate macOS Settings window keeps its
// 通用 / 连接 / 高级 structure and look inside the page). The root page switches among the three; the
// phone's protocol and network pages (D64, D68, D71, D73, D74) and 关于 (D72, D75) push onto the entry's
// stack, each with crumbs back.

/** The root: the switcher (macOS's toolbar tabs, Windows' SelectorBar, GNOME's view switcher) and its section. */
function SettingsRoot(props: { app: DesktopApp }) {
  const s = props.app.settings;
  const section = sectionOf(props.app);
  return <Page title={t.title} id="settings-page"
    switcher={<Switcher label={t.sections} value={section()} onChange={section.set} options={[
      { value: "general", label: t.general, icon: "gear" },
      { value: "connection", label: t.connection, icon: "globe" },
      { value: "advanced", label: t.advanced, icon: "layers" },
    ]} />}>
    <If when={s.phase() === "ready"} else={
      <If when={s.phase() === "error"} else={<View class="flex-row items-center justify-center gap-2 py-16"><Spinner label={say(common.loading)} /><Label tone="muted">{say(common.loading)}</Label></View>}>
        <Empty id="settings-error" icon="alert" title={t.errorTitle} body={t.errorBody}>
          <Button variant="primary" label={say(common.retry)} onPress={() => void s.load()} />
        </Empty>
      </If>
    }>
      <If when={section() === "general"}><General app={props.app} /></If>
      <If when={section() === "connection"}><Connection app={props.app} /></If>
      <If when={section() === "advanced"}><Advanced app={props.app} /></If>
    </If>
  </Page>;
}

const launched = new WeakSet<DesktopApp>();

/** The desktop's 设置 entry: the page on top of its stack, the one notice, and the restore dialog. */
export function SettingsTab(props: { app: DesktopApp }) {
  const app = props.app;
  const nav = app.navs[5];
  // A review or test run opens a backup as the file manager does, with the launch parameter `restore` (its
  // path): the shell sets `app.pending` for a real one, which no test can send (nsh/test has no openFiles).
  if (typeof host.params.restore === "string" && !launched.has(app)) {
    launched.add(app);
    app.pending.set({ kind: "restore", path: host.params.restore });
  }
  const page = computed<SettingsRoute | "root">(() => {
    const id = nav.top().id;
    return (routes as readonly string[]).includes(id) ? id as SettingsRoute : "root";
  });
  // A backup the user opened with the app (the file manager, D121): the restore-from-file flow for it, on 高级.
  effect(() => {
    const request = app.pending();
    if (request?.kind !== "restore") return;
    untracked(() => {
      batch(() => {
        app.pending.set(null);
        sectionOf(app).set("advanced");
        nav.popTo(1);
      });
      void startRestore(app, "file", request.path);
    });
  });
  return <View class="flex-1 min-w-0">
    <If when={page() === "root"}><SettingsRoot app={app} /></If>
    <If when={page() === "about"}><AboutPage app={app} /></If>
    <If when={page() === "notes"}><NotesPage app={app} /></If>
    <If when={page() === "licences"}><LicencesPage app={app} /></If>
    <If when={page() === "latency"}><LatencyPage app={app} /></If>
    <If when={page() === "dns"}><DnsPage app={app} /></If>
    <If when={page() === "tcp"}><TcpPage app={app} /></If>
    <If when={page() === "udp"}><UdpPage app={app} /></If>
    <If when={page() === "front"}><FrontProxyPage app={app} /></If>
    <If when={page() === "updates"}><UpdatesPage app={app} /></If>
    <If when={page() === "diagnostics"}><DiagnosticsPage app={app} /></If>
    <If when={page() === "reset"}><ResetPage app={app} /></If>
    <RestoreDialog app={app} />
    <Notice state={app.settings.feedback} undo={say(common.undo)} dismiss={say(common.dismiss)} />
  </View>;
}
