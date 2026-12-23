import { signal } from "nsh";
import type * as Api from "../api/types";
import { business, codeOf, preferences } from "../live";

export type LatencyMethod = Api.DelayTest;

export interface LatencySettings {
  method: LatencyMethod;
  interval: number;
  timeout: number;
  tolerance: number;
  url: string;
}

export const latencyDefaults: LatencySettings = { method: "connect", interval: 600, timeout: 3, tolerance: 50, url: "http://www.gstatic.com/generate_204" };
export const latencyLimits = { interval: [60, 86400], timeout: [1, 30], tolerance: [0, 5000] } as const;
export const validTestUrl = (text: string) => /^https?:\/\/[^\s/?#]+\S*$/i.test(text.trim());

const savedOf = (view: Api.SettingsView | null): LatencySettings => view
  ? { method: view.delayTest, interval: Math.max(latencyLimits.interval[0], view.urlTestInterval), timeout: view.urlTestTimeout, tolerance: view.urlTestTolerance, url: view.urlTestUrl }
  : latencyDefaults;

export function createLatency() {
  const pending = signal<Partial<LatencySettings>>({});
  const sent = new Map<keyof LatencySettings, number>();
  let sequence = 0;
  function set(patch: Partial<LatencySettings>) {
    pending.update(item => ({ ...item, ...patch }));
    const api = business();
    if (!api) return;
    const keys = Object.keys(patch) as (keyof LatencySettings)[];
    const at = ++sequence;
    for (const key of keys) sent.set(key, at);
    void api.Settings.update({
      delayTest: patch.method, urlTestInterval: patch.interval, urlTestTimeout: patch.timeout, urlTestTolerance: patch.tolerance, urlTestUrl: patch.url,
    }).catch(error => console.error(`latency settings: ${codeOf(error)}`)).finally(() => {
      const settled = keys.filter(key => sent.get(key) === at);
      pending.update(item => Object.fromEntries(Object.entries(item).filter(([key]) => !settled.includes(key as keyof LatencySettings))));
    });
  }
  return {
    value: (): LatencySettings => ({ ...savedOf(preferences()), ...pending() }),
    set,
    reset: () => set({ ...latencyDefaults }),
  };
}

export const latencyStore = createLatency();
