import { cleanup, computed, effect, host, keymap, Notifications, setColorScheme, untracked, View } from "nsh";
import { Application, currentWindow, Menu, Tray, type MenuItem, type TrayOptions } from "nsh/desktop";
import { markPath } from "../../ui/Controls";
import { os, setSwitchWords } from "../../ui/Desktop";
import type { Skin } from "../../ui/skin";
import { Home } from "../Home";
import { listenForDesktopLaunches } from "../desktopLaunch";
import { readLink, tunnelStep } from "../links";
import { linkWords } from "../strings/links";
import { confirmAction } from "../../ui/Feedback";
import { business } from "../live";
import { chooseLanguage, language } from "../strings/feedback";
import { zh } from "../zh";
import { ActivityTab } from "./activity";
import { Gallery } from "./Gallery";
import { entries, type DesktopApp, type Entry } from "./app";
import type { DesktopBusiness } from "./business";
import { RulesTab } from "./rules";
import { SettingsTab } from "./settings";
import { shell } from "./strings";
import { desktopName } from "../../ui/look";
import { flyoutOpen, openTrayFlyout } from "./TrayFlyout";
import { nodeChoices, stackedRates, trayMenu } from "./trayMenu";
import { traySpeedDisplay } from "./traySpeedDisplay";
import { businessHome } from "../home/business";
import { SubscriptionsTab } from "./subscriptions";
import { nodeLabel } from "../home/label";
import { appUpdate } from "../state/appUpdate";
import { updateEvery } from "./settings/live";
import { UpdateDialog } from "./UpdateDialog";

export function Content(props: { app: DesktopApp; skin: Skin }) {
  const tab = () => props.app.home.tab();
  if (host.params.gallery) return <Gallery />;
  return <View class="flex-1 min-w-0" style={{ pointerEvents: "box-none" }}>
    <If when={tab() === 0}><Home home={props.app.home} skin={props.skin} app={props.app} /></If>
    <If when={tab() === 1}><RulesTab app={props.app} skin={props.skin} /></If>
    <If when={tab() === 2}><ActivityTab app={props.app} /></If>
    <If when={tab() === 4}><SubscriptionsTab app={props.app} /></If>
    <If when={tab() === 5}><SettingsTab app={props.app} /></If>
    <UpdateDialog />
  </View>;
}

function trayIcon(phase: string, waiting: boolean) {
  const ink = os === "macos" ? "black" : phase === "on" && !waiting ? "#365FF5" : "#8E8E93";
  const faint = phase !== "on" || waiting;
  const dot = waiting ? "#8E8E93" : phase === "failed" ? "#E7000B" : phase === "connecting" || phase === "disconnecting" ? "#00A6F4" : "";
  // The brand mark spans 15.56…84.44. Fit it in a 78-unit square and
  // keep the status dot inside the same bounds even on low-DPI displays.
  const badge = dot ? `<circle cx="78" cy="78" r="9" fill="${os === "macos" ? "black" : dot}"/>` : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="11 11 78 78"><path d="${markPath}" fill="${ink}" opacity="${faint && !dot ? 0.65 : 1}"/>${badge}</svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

export function useSystem(app: DesktopApp) {
  appUpdate.start(updateEvery);
  let pending: Promise<"quit" | "cancelled"> | undefined;
  const prepareQuit = () => pending ??= business()?.App.quit("user").catch(() => "quit" as const) ?? Promise.resolve("quit" as const);
  async function quit() {
    if (pending) return;
    if (await prepareQuit() === "quit") Application.quit();
    else {
      pending = undefined;
      Application.cancelQuitRequest();
    }
  }
  cleanup(Application.on("quitRequest", quit));
  Application.setQuitRequestOptions({ system: true });
  cleanup(() => Application.setQuitRequestOptions({ system: false }));
  cleanup(Application.on("quit", async () => { await prepareQuit(); }));
  const home = app.home;
  const window = currentWindow();
  const show = () => { window.show(); window.focus(); };
  const busy = () => home.phase() === "connecting" || home.phase() === "disconnecting";
  const toggleLabel = computed(() => home.phase() === "on" ? shell.disconnect : home.phase() === "connecting" ? shell.cancel : home.phase() === "failed" ? shell.retry : shell.connect);
  const detail = computed(() => home.mode() === "smart" ? shell.byRules : home.mode() === "direct" ? shell.direct : [home.node().region.name, nodeLabel(home.node().name)].filter(Boolean).join(" · "));
  const status = computed(() => home.phase() === "on" && home.mode() === "direct" ? zh.modes.direct : zh.title[home.phase()]);
  const ratesShown = computed(() => app.settings.prefs().tray && app.settings.prefs().trayRates);
  const modes = (): MenuItem[] => (Object.keys(zh.modes) as (keyof typeof zh.modes)[]).map(mode => ({
    label: zh.modes[mode], checked: home.mode() === mode, onSelect: () => home.mode.set(mode),
  }));
  const pages = (withShortcuts: boolean): MenuItem[] => entries.map((entry, index) => ({
    label: zh.tabs[entry], shortcut: withShortcuts ? `mod+${index + 1}` : undefined, checked: home.tab() === entry, onSelect: () => { app.home.tab.set(entry); show(); },
  }));

  if (os === "macos") effect(() => Menu.setApplicationMenu([
    { label: desktopName, submenu: [
      { label: shell.about, onSelect: () => { app.go(5, "about"); show(); } },
      ...appUpdate.supported() ? [{ label: shell.checkUpdates, onSelect: () => { show(); void appUpdate.check(); } }] : [],
      { type: "separator" },
      { label: shell.settings, shortcut: "mod+,", onSelect: () => { app.go(5); show(); } },
      { type: "separator" },
      { role: "hide" }, { role: "hideOthers" }, { role: "showAll" },
      { type: "separator" },
      { label: shell.quit, shortcut: "mod+q", onSelect: () => void quit() },
    ] },
    { label: shell.edit, submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    { label: shell.connection, submenu: [
      { label: toggleLabel(), shortcut: "mod+k", disabled: home.phase() === "disconnecting", onSelect: home.activate },
      { type: "separator" },
      ...modes(),
    ] },
    { label: shell.view, submenu: [...pages(true), { type: "separator" }, { label: shell.back, shortcut: "mod+[", disabled: !app.canGoBack(), onSelect: app.back }] },
    { label: shell.window, submenu: [{ role: "minimize" }, { role: "zoom" }, { type: "separator" }, { label: shell.showWindow, onSelect: show }, { role: "close" }] },
    { label: shell.help, submenu: [{ label: shell.releaseNotes, onSelect: () => { app.go(5, "notes"); show(); } }] },
  ]));
  if (os !== "macos") {
    const bindings: Record<string, () => void> = { "mod+k": () => { if (home.phase() !== "disconnecting") home.activate(); }, "mod+,": () => app.go(5), "alt+left": app.back };
    entries.forEach((entry, index) => { bindings[`mod+${index + 1}`] = () => app.home.tab.set(entry); });
    for (const [keystroke, handler] of Object.entries(bindings)) keymap.bind(keystroke, handler, { when: keystroke === "alt+left" ? "notEditing" : "always" });
  }

  setSwitchWords(() => shell.switchWords);
  const nodes = computed(() => nodeChoices(home, () => { app.go(0); show(); }));
  const desktop = () => (business() as DesktopBusiness | null)?.Desktop;
  const speed = () => home.traffic().bytesPerSecond;
  const tray = computed<TrayOptions | null>(() => {
    if (!app.settings.prefs().tray) return null;
    const visible = ratesShown() && home.phase() === "on";
    // AppKit updates the two lines independently of the menu. Keep a plain
    // title for hosts without the native formatter.
    const mac = os === "macos";
    const rates = !visible || mac && desktop()?.stackTrayRates ? untracked(speed) : speed();
    const display = traySpeedDisplay(os, rates, visible);
    const tooltip = shell.trayTitle(status(), home.phase() === "on" || home.phase() === "connecting" ? detail() : zh.unprotected);
    return {
      icon: display.icon ?? trayIcon(home.phase(), app.authorizing() || app.offline()),
      tooltip: tooltip + display.tooltipSuffix,
      title: mac && visible ? [{ text: stackedRates(rates).join(" ") }] : display.title,
      menu: trayMenu(os, home, {
        show, quit, toggle: toggleLabel(), modes: modes(), nodes: nodes(),
        test: name => void businessHome().testNames([name]),
        showRates: ratesShown(), toggleRates: () => app.settings.save({ trayRates: !ratesShown() }),
      }),
      onClick: mac ? undefined : os === "windows" ? ({ bounds }) => openTrayFlyout(app, bounds, show) : show,
    };
  });
  effect(() => Tray.set(tray()));
  if (os === "macos") effect(() => {
    const options = tray();
    if (options?.title && options.tooltip) desktop()?.stackTrayRates?.(options.tooltip, ...stackedRates(speed()));
  });
  cleanup(() => Tray.set(null));
  const pageOf = { 0: "home", 1: "home", 2: "activity", 4: "profiles", 5: "settings" } as const;
  effect(() => business()?.App.setPage(pageOf[home.tab() as Entry] ?? "home"));
  effect(() => desktop()?.setTrayAvailable(app.settings.prefs().tray));
  // The open menu still shows both rates when the icon shows only the mark.
  effect(() => desktop()?.setTrayRates(app.settings.prefs().tray || flyoutOpen()));

  const background = () => app.settings.prefs().background;
  effect(() => {
    Application.setQuitMode(background() ? "explicit" : "platform");
    window.set({ closeOnPress: !background() });
  });
  cleanup(window.on("closePress", () => { if (background()) window.hide(); }));

  effect(() => setColorScheme(app.settings.prefs().appearance));
  effect(() => chooseLanguage(app.settings.prefs().language));

  let last = untracked(home.phase);
  effect(() => {
    const now = home.phase();
    if (now === last) return;
    last = now;
    if (now !== "failed" || !app.settings.prefs().notifications || window.state()?.focused) return;
    void Notifications.requestPermission().then(permission => {
      if (permission !== "granted") return;
      void Notifications.show({ id: "connection", title: zh.title.failed, body: `${zh.unreachable(nodeLabel(home.node().name))} · ${zh.noReply}` });
    });
  });
  cleanup(Notifications.on("press", show));

  function follow(text: string) {
    const link = readLink(text);
    if (!link) return;
    if (link.kind === "install") { app.pending.set({ kind: "import", url: link.url, name: link.name }); app.go(4); show(); }
    else if (link.kind === "provider") { app.pending.set({ kind: "provider", url: link.url }); app.go(4); show(); }
    else {
      const on = () => home.phase() === "on" || home.phase() === "connecting";
      const step = tunnelStep(link.kind, on());
      if (step === "connect") home.activate();
      else if (step === "disconnect") {
        show();
        void confirmAction(language(), linkWords.stopTitle, linkWords.stopNote, linkWords.stop, false)
          .then(yes => { if (yes && on()) home.activate(); });
      }
    }
  }
  listenForDesktopLaunches(follow, paths => {
    const backup = paths.find(path => /\.owbak$/i.test(path));
    const configuration = paths.find(path => /\.ya?ml$/i.test(path));
    if (backup) { app.pending.set({ kind: "restore", path: backup }); app.go(5); }
    else if (configuration) { app.pending.set({ kind: "file", path: configuration }); app.go(4); }
  });
  return { show, busy };
}

export type { Entry };
