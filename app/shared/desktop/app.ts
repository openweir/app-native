import { batch, host, signal } from "nsh";
import { os } from "../../ui/Desktop";
import { createSettings } from "../state/settings";
import { createHome, type HomeState } from "../state";
import { desktopSettings } from "./settings/live";

// The desktop app's state (D120): the home, one settings state for the settings pages, and a stack of
// pages for each sidebar entry, so 设置 › DNS stays open while the user looks at 首页 and comes back.

/** A page in a sidebar entry's stack: its id, and what it shows (a subscription's id, a rule's index). */
export interface Route { id: string; arg?: string }

export function createNav(root = "root") {
  const stack = signal<Route[]>([{ id: root }]);
  return {
    stack: () => stack(),
    top: () => stack()[stack().length - 1],
    depth: () => stack().length,
    push: (id: string, arg?: string) => stack.update(list => [...list, { id, arg }]),
    pop: () => stack.update(list => list.length > 1 ? list.slice(0, -1) : list),
    /** Back to the page at `depth` (1 is the entry's root). */
    popTo: (depth: number) => stack.update(list => list.slice(0, Math.max(1, depth))),
    reset: () => stack.set([{ id: root }]),
  };
}
export type Nav = ReturnType<typeof createNav>;

/** The sidebar's entries, as indexes of zh.tabs (D23: 账号 is part of 订阅; 设置 is pinned at the bottom). */
export const entries = [0, 1, 2, 4, 5] as const;
export type Entry = typeof entries[number];

/** What a link, a file opened with the app or the home's first-use card asks a page to do once it shows:
 * 订阅 imports a link (`url` may be empty: an empty form), signs in to a provider (`url` empty: the
 * directory) or imports a configuration file at `path`; 设置 restores the backup file at `path`. */
export type Pending =
  | { kind: "import"; url: string; name: string }
  | { kind: "provider"; url: string }
  | { kind: "file"; path: string }
  | { kind: "restore"; path: string };

export function createDesktop(home: HomeState = createHome()) {
  const settings = createSettings(os, "ready", desktopSettings);
  const navs: Record<number, Nav> = { 0: createNav(), 1: createNav(), 2: createNav(), 4: createNav(), 5: createNav() };
  /** Opens a sidebar entry, and a page in it when given (its stack starts again from the root). */
  function go(entry: Entry, route?: string, arg?: string) {
    batch(() => {
      home.tab.set(entry);
      if (route) {
        navs[entry].reset();
        navs[entry].push(route, arg);
      }
    });
  }
  /** A request from elsewhere (a link, the tray) that a page acts on once it shows: import this link. */
  const pending = signal<Pending | null>(null);
  // What stands between a press of 快速连接 and the tunnel (D122): the system's permission the first time
  // (macOS's network extension, Windows' service through UAC, GNOME's polkit prompt), and the network.
  // The host reports both; a review run starts with them through the launch parameters.
  const needsAuthorization = signal(host.params.authorize === true);
  const authorizing = signal(false);
  const offline = signal(host.params.offline === true);
  return {
    home, settings, navs, go, pending, needsAuthorization, authorizing, offline,
    nav: () => navs[home.tab()] ?? navs[0],
    /** Back one page in the entry shown (Windows' title-bar back, ⌘[). */
    back: () => (navs[home.tab()] ?? navs[0]).pop(),
    canGoBack: () => (navs[home.tab()] ?? navs[0]).depth() > 1,
  };
}
export type DesktopApp = ReturnType<typeof createDesktop>;
