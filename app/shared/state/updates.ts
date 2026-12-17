import { signal } from "nsh";
import type * as Api from "../api/types";
import { business, codeOf, preferences } from "../live";

export interface UpdateSchedule {
  auto: boolean;
  every: number;
}

export interface UpdateSettings {
  subscriptions: UpdateSchedule;
  rules: UpdateSchedule;
  wifiOnly: boolean;
}

export const subscriptionIntervals = [3, 6, 12, 24, 168];
export const ruleIntervals = [24, 72, 168, 720];

const defaults: UpdateSettings = { subscriptions: { auto: false, every: 6 }, rules: { auto: true, every: 24 }, wifiOnly: false };
const copy = () => JSON.parse(JSON.stringify(defaults)) as UpdateSettings;

const savedOf = (view: Api.SettingsView | null): UpdateSchedule => view
  ? { auto: view.subscriptionAutoUpdate, every: view.subscriptionUpdateHours }
  : defaults.subscriptions;

export function createUpdates() {
  const value = signal<UpdateSettings>(copy());
  const pending = signal<Partial<UpdateSchedule>>({});
  const sent = new Map<keyof UpdateSchedule, number>();
  let sequence = 0;
  function setSubscriptions(patch: Partial<UpdateSchedule>) {
    const api = business();
    if (!api) {
      value.update(item => ({ ...item, subscriptions: { ...item.subscriptions, ...patch } }));
      return;
    }
    pending.update(item => ({ ...item, ...patch }));
    const keys = Object.keys(patch) as (keyof UpdateSchedule)[];
    const at = ++sequence;
    for (const key of keys) sent.set(key, at);
    void api.Settings.update({ subscriptionAutoUpdate: patch.auto, subscriptionUpdateHours: patch.every })
      .catch(error => console.error(`subscription updates: ${codeOf(error)}`)).finally(() => {
        const settled = keys.filter(key => sent.get(key) === at);
        pending.update(item => Object.fromEntries(Object.entries(item).filter(([key]) => !settled.includes(key as keyof UpdateSchedule))));
      });
  }
  const subscriptions = (): UpdateSchedule => business() ? { ...savedOf(preferences()), ...pending() } : value().subscriptions;
  return {
    value: (): UpdateSettings => ({ ...value(), subscriptions: subscriptions() }),
    reset: () => {
      value.set(copy());
      if (business()) setSubscriptions({ ...defaults.subscriptions });
    },
    setSubscriptions,
    setRules: (patch: Partial<UpdateSchedule>) => value.update(item => ({ ...item, rules: { ...item.rules, ...patch } })),
    setWifiOnly: (on: boolean) => value.update(item => ({ ...item, wifiOnly: on })),
  };
}

export const updateStore = createUpdates();
