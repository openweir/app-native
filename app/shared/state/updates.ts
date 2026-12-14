import { signal } from "nsh";

// 自动更新 (D71): subscriptions and rules update apart, each on its own interval. Subscriptions are the
// link subscriptions and the provider accounts; rules are the routing template, the rule sets and the
// GeoIP / GeoSite data. The business layer schedules them; until then they are kept here.

export interface UpdateSchedule {
  auto: boolean;
  /** Hours between updates. */ every: number;
}

export interface UpdateSettings {
  subscriptions: UpdateSchedule;
  rules: UpdateSchedule;
  /** Only on Wi-Fi, never over cellular. */ wifiOnly: boolean;
}

export const subscriptionIntervals = [3, 6, 12, 24, 168];
export const ruleIntervals = [24, 72, 168, 720];

const defaults: UpdateSettings = { subscriptions: { auto: true, every: 6 }, rules: { auto: true, every: 24 }, wifiOnly: false };

export function createUpdates() {
  const value = signal<UpdateSettings>(JSON.parse(JSON.stringify(defaults)) as UpdateSettings);
  return {
    value: () => value(),
    reset: () => value.set(JSON.parse(JSON.stringify(defaults)) as UpdateSettings),
    setSubscriptions: (patch: Partial<UpdateSchedule>) => value.update(item => ({ ...item, subscriptions: { ...item.subscriptions, ...patch } })),
    setRules: (patch: Partial<UpdateSchedule>) => value.update(item => ({ ...item, rules: { ...item.rules, ...patch } })),
    setWifiOnly: (on: boolean) => value.update(item => ({ ...item, wifiOnly: on })),
  };
}

export const updateStore = createUpdates();
