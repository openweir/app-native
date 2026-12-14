import { effect, host, platform, signal, untracked } from "nsh";
import type * as Api from "../api/types";
import { business, preferences } from "../live";

// 分应用代理 (D103, Android): which apps the tunnel carries. Android's VpnService takes either the apps
// it carries (addAllowedApplication) or the ones it leaves out (addDisallowedApplication) when the
// tunnel is set up, so a change applies on the next connection. The host lists the installed apps
// and applies the choice (`per-app`); previews without a host use samples.

/** Every app; only the chosen ones; every app but the chosen ones. */
export type PerAppMode = "all" | "only" | "except";

export interface InstalledApp {
  /** Its package name. */ id: string;
  name: string;
  /** A system app (hidden unless asked for). */ system?: boolean;
}

const samples: InstalledApp[] = [
  { id: "com.android.chrome", name: "Chrome" },
  { id: "com.google.android.youtube", name: "YouTube" },
  { id: "org.telegram.messenger", name: "Telegram" },
  { id: "com.google.android.apps.maps", name: "Google Maps" },
  { id: "com.tencent.mm", name: "WeChat" },
  { id: "com.eg.android.AlipayGphone", name: "Alipay" },
  { id: "com.netease.cloudmusic", name: "NetEase Cloud Music" },
  { id: "com.android.camera", name: "Camera", system: true },
  { id: "com.android.settings", name: "Settings", system: true },
];

const toMode = { off: "all", include: "only", exclude: "except" } as const satisfies Record<Api.PerAppMode, PerAppMode>;
const fromMode = { all: "off", only: "include", except: "exclude" } as const satisfies Record<PerAppMode, Api.PerAppMode>;

export function createPerApp() {
  // On the business layer the choice is one of its settings (D151), kept across launches: shown here
  // at once, saved there, and read back whenever its settings change. Without it, kept for this run.
  const mode = signal<PerAppMode>("all");
  const picked = signal<string[]>([]);
  effect(() => {
    const stored = business() ? preferences() : null;
    if (stored) untracked(() => { mode.set(toMode[stored.perAppMode]); picked.set(stored.perAppPackages); });
  });
  const save = (patch: Api.SettingsPatch) => {
    void business()?.Settings.update(patch).catch(error => console.error(`per-app: ${String(error)}`));
  };
  const system = signal(false);
  const apps = signal<InstalledApp[]>(host.available() ? [] : samples);
  let needsLoad = platform.os === "android" && host.available();
  // Only Android's host is granted `per-app` (iOS has no per-app VPN for apps outside MDM).
  const post = (nextMode: PerAppMode, apps: string[]) => {
    if (platform.os === "android" && host.available()) host.post("per-app", { mode: nextMode, apps });
  };
  return {
    mode: () => mode(),
    picked: () => picked(),
    /** System apps are listed too. */ system: () => system(),
    /** The installed apps, by name, system apps only when asked for. */
    apps() {
      if (needsLoad) {
        needsLoad = false;
        host.call<InstalledApp[]>("installed-apps").then(list => apps.set(list)).catch(() => { needsLoad = true; });
      }
      return apps().filter(app => system() || !app.system).sort((a, b) => a.name.localeCompare(b.name));
    },
    setMode(next: PerAppMode) { mode.set(next); save({ perAppMode: fromMode[next] }); post(next, picked()); },
    toggle(id: string) {
      const list = picked().includes(id) ? picked().filter(item => item !== id) : [...picked(), id];
      picked.set(list);
      save({ perAppPackages: list });
      post(mode(), list);
    },
    showSystem: (on: boolean) => system.set(on),
    /** Back to every app (还原所有设置). */
    reset() { mode.set("all"); picked.set([]); system.set(false); save({ perAppMode: "off", perAppPackages: [] }); post("all", []); },
  };
}

export const perAppStore = createPerApp();
