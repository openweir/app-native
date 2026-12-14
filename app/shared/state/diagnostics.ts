import { signal } from "nsh";
import { business } from "../live";
import { samples } from "../samples";

// 诊断 (D69): what the app can tell about itself, and the memory guard. The system ends a VPN
// extension that outgrows its memory limit; with the guard on (the default) the extension answers the
// system's memory pressure: at a warning it closes idle connections, at a critical level every
// connection, and empties the DNS cache, so it stays under the limit. The host and the kernel do it;
// until they report, the figures here are the development sample.

export type LogLevel = "debug" | "info" | "warning" | "error";

export interface Reclaim {
  /** When, as the row says it. */ at: string;
  level: "warning" | "critical";
  /** Connections it closed. */ closed: number;
  /** Memory it gave back, in MB. */ freed: number;
}

export function createDiagnostics() {
  const guard = signal(true);
  const level = signal<LogLevel>("info");
  // The extension's memory, in MB: now, its peak since it started, and the system's limit. The host
  // doesn't report it yet: only the samples have figures (none is shown otherwise).
  const memory = signal<{ used: number; peak: number; limit: number } | null>(samples ? { used: 18.4, peak: 31.2, limit: 50 } : null);
  const last = signal<Reclaim | null>(samples ? { at: "12:03", level: "warning", closed: 23, freed: 9.6 } : null);
  return {
    guard: () => guard(),
    setGuard: (on: boolean) => guard.set(on),
    level: () => level(),
    setLevel: (value: LogLevel) => {
      level.set(value);
      // The business layer collects from this level up.
      void business()?.Activity.setLogLevel(value).catch(error => console.error(String(error)));
    },
    /** The guard on, the log at info (还原所有设置). */
    reset: () => { guard.set(true); level.set("info"); },
    memory: () => memory(),
    last: () => last(),
  };
}

export const diagnosticsStore = createDiagnostics();
