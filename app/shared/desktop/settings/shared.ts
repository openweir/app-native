import { business } from "../../live";
import { liveKernel } from "./live";
import { signal, type Signal } from "nsh";
import { os, type Crumb } from "../../../ui/Desktop";
import type { IconName } from "../../../ui/icons";
import type { DesktopApp } from "../app";
import { t } from "./strings";

// What the 设置 pages share: the routes of the entry's page stack, the crumbs back, the switcher's section,
// and the small rules each look follows for icons and button sizes.

/** The pages 设置 pushes onto `app.navs[5]` (the shell opens `about` and `notes` from its menus). */
export const routes = ["about", "notes", "licences", "latency", "dns", "tcp", "udp", "front", "updates", "diagnostics", "reset"] as const;
export type SettingsRoute = typeof routes[number];

export type SettingsSection = "general" | "connection" | "advanced";
const sections = new WeakMap<DesktopApp, Signal<SettingsSection>>();
/** The switcher's section, kept with the app so it stays while a sub-page or another entry shows. */
export function sectionOf(app: DesktopApp) {
  let section = sections.get(app);
  if (!section) {
    section = signal<SettingsSection>("general");
    sections.set(app, section);
  }
  return section;
}

/** The crumbs back from a sub-page: 设置, then the pages between. Read in a binding, so labels follow the language. */
export function crumbs(app: DesktopApp, ...between: { label: string; depth: number }[]): Crumb[] {
  const nav = app.navs[5];
  return [{ label: t.title, onPress: () => nav.popTo(1) }, ...between.map(crumb => ({ label: crumb.label, onPress: () => nav.popTo(crumb.depth) }))];
}

/** The kernel's version: the business layer's (its service reports it, D162; "—" until it has), the
 * sample's otherwise. */
export const kernel = () => business() ? liveKernel() ?? "—" : "openweir-v1.0.1";

/** A row's icon where the look draws one: Fluent's SettingsCards always, libadwaita's rows where the board has them. */
export const card = (name: IconName) => os === "windows" ? name : undefined;
export const glyph = (name: IconName) => os === "macos" ? undefined : name;

/** The size of a button at a row's end: macOS's small bordered button, the standard one elsewhere. */
export const rowButton = os === "macos" ? "small" as const : "medium" as const;

/** The language confirmations speak (the app's, from 设置 › 语言). */
export const language = (app: DesktopApp) => app.settings.prefs().language;
