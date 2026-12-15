import type { Usage } from "../api/types";
import { unlimited, usageOf } from "../traffic";
import { effect, signal } from "nsh";
import { cities, nodes, regions, type Node } from "../fixtures/home";
import { accountStore } from "../state/account";
import { planStore, SUBSCRIPTION } from "../state/plans";
import { profileView, subscriptionStore } from "../state/subscriptions";
import { business, call } from "../live";
import { businessHome } from "./business";
import { shown } from "../strings/feedback";
import { accountStrings } from "../strings/account";
import { subscriptionStrings } from "../strings/subscriptions";
import { zh } from "../zh";

/** The subscriptions the home can route through: each provider account's current plan, then the
 * imported ones that work, in the app's language. Read it in a binding: it follows sign-ins,
 * imports and the language. Empty until the user signs in or imports one. */
/** A subscription the home can route through. */
export interface Profile {
  key: string; rules: boolean; title: string; detail: string;
  /** Its traffic and end, for the card's line. */ traffic?: Usage;
  /** A provider's plan: its provider (name, host), usage, expiry and node count. */ provider?: string; host?: string; usage?: string; expires?: string; nodes?: number;
}


/** Business profiles in library order, joined to accounts by stable identity. */
function liveProfiles(): Profile[] {
  const words = subscriptionStrings[shown()];
  const accounts = accountStore.listAccounts();
  return profileView().rows.map(row => {
    const nodes = row.proxyCount ?? 0;
    if (row.kind !== "provider") return { key: `source:${row.id}`, rules: row.hasRules !== false, traffic: row.usage ?? undefined, title: row.name, detail: words.nodes(nodes), nodes };
    const account = accounts.find(item => item.providerId === row.providerId);
    const usage = row.usage ?? undefined;
    return { key: `provider:${row.id}`, rules: row.hasRules !== false, host: account?.provider.host, provider: account?.provider.name, traffic: usage, nodes,
      usage: usage ? `${(usage.upload + usage.download) / 1024 ** 3 | 0} / ${usage.total ? `${usage.total / 1024 ** 3 | 0} GB` : unlimited}` : undefined,
      expires: usage?.expire ? new Date(usage.expire * 1000).toISOString().slice(0, 10) : undefined,
      title: row.name, detail: [account?.provider.name, zh.count(nodes)].filter(Boolean).join(" · ") };
  });
}
const idOf = (key: string) => key.slice(key.indexOf(":") + 1);

export function profiles(): Profile[] {
  if (business()) return liveProfiles();
  const words = subscriptionStrings[shown()];
  const plans = accountStrings[shown()].names;
  return [
    // Every plan of an account that can carry traffic (D45), not only its current one.
    ...accountStore.listAccounts().flatMap(account => account.subscriptions
      .filter(plan => plan.status !== "expired" && plan.status !== "disabled" && plan.nodes > 0)
      .map(plan => ({ key: `provider:${account.provider.name}:${plan.id}`, rules: true, host: account.provider.host, provider: account.provider.name,
        usage: plan.total ? `${plan.used} / ${plan.total} GB` : `${plan.used} GB / ${unlimited}`,
        traffic: usageOf(plan.upload ?? 0, plan.used - (plan.upload ?? 0), plan.total, plan.expires), expires: plan.expires as string | undefined, nodes: plan.nodes,
        title: plan.localName ?? plan.name ?? plans[plan.id] ?? plans[0], detail: `${account.provider.name} · ${zh.count(plan.nodes)}` }))),
    // A provider's plan and an imported configuration bring their own rules; pasted nodes don't.
    ...subscriptionStore.listSubscriptions().filter(source => source.state !== "broken").map(source => ({
      key: `source:${source.id}`, rules: source.kind !== "text", traffic: source.traffic,
      title: source.name || words.names[source.nameKey ?? 0], detail: words.nodes(source.nodes), nodes: source.nodes,
    })),
  ];
}

/** Whether there is a subscription to connect with. */
export const hasProfile = () => profiles().length > 0;

/** Which of them the home routes through: chosen in the 订阅 list (D42, D47). */
export const profile = signal(0);
const singleProfile = () => profiles()[Math.min(profile(), profiles().length - 1)];

/** Several subscriptions at once (D61): switched on in the 订阅 list, their nodes listed together. */
export const combine = signal(false);
const combined = signal<string[]>([]);
let poolLoaded = false;
effect(() => {
  if (poolLoaded || !business() || !profileView().rows.length || !planStore.loaded()) return;
  poolLoaded = true;
  const pool = profileView().rows.filter(row => row.inPool).map(row => row.id);
  if (planStore.current() !== "subscription" && pool.length > 1) {
    combined.set(profiles().filter(item => pool.includes(idOf(item.key))).map(item => item.key));
    combine.set(true);
  }
});
/** The subscriptions in use, in the list's order: the chosen one, or while combining, each one switched on. */
export function usedProfiles(): Profile[] {
  if (business()) {
    if (combine() && planStore.current() !== "subscription") {
      const pool = profileView().rows.filter(row => row.inPool).map(row => row.id);
      return profiles().filter(item => pool.includes(idOf(item.key)));
    }
    const active = profileView().active;
    const found = profiles().find(item => idOf(item.key) === active);
    return found ? [found] : profiles().slice(0, 1);
  }
  const single = singleProfile();
  if (!combine()) return single ? [single] : [];
  const used = profiles().filter(item => combined().includes(item.key));
  return used.length ? used : single ? [single] : [];
}
/** The subscription in use, or the first of those in use: whose own rules the 规则 tab's 来自订阅 plan
 * is. Which plan routes is the 规则 tab's choice, not a subscription's. */
export const chosenProfile = () => usedProfiles()[0] ?? singleProfile();
export const isUsed = (key: string) => usedProfiles().some(item => item.key === key);
/** Uses a subscription: in place of the one in use, or while combining, beside them; a second tap
 * then stops it, but one always stays on. */
export function useProfile(key: string) {
  const index = profiles().findIndex(item => item.key === key);
  if (index < 0) return;
  const api = business();
  if (api && !combine()) {
    activationError.set("");
    if (!profiles()[index].rules) return planStore.use("default", [idOf(key)]);
    return void call(() => api.Profiles.activate(idOf(key))).catch(error => activationError.set(String((error as Error).message)));
  }
  if (!combine()) { profile.set(index); return; }
  if (api) {
    activationError.set("");
    if (isUsed(key) && usedProfiles().length === 1) return;
    return void call(() => api.Profiles.setEnabled(idOf(key), !isUsed(key))).then(() => planStore.refresh())
      .catch(error => activationError.set(String(error.message)));
  }
  combined.update(list => list.includes(key) ? (list.length > 1 ? list.filter(item => item !== key) : list) : [...list, key]);
}
/** Turns combining on (starting from the subscription in use) or off (keeping the first in use). */
/** Why the business layer refused the subscription chosen last (cleared by the next choice). */
export const activationError = signal("");
export function setCombine(on: boolean) {
  const first = chosenProfile();
  if (on) combined.set(usedProfiles().map(item => item.key));
  else {
    const index = first ? profiles().findIndex(item => item.key === first.key) : -1;
    if (index >= 0) profile.set(index);
  }
  combine.set(on);
  if (!on && business() && first) planStore.use(planStore.current(), [idOf(first.key)]);
  // A pool is routed by one plan (D173): a subscription's own rules can't route several, so combining
  // starts from 默认 when they were in use; until then a tap would pool a subscription the list leaves out.
  if (on && business() && planStore.current() === SUBSCRIPTION) planStore.use("default", usedProfiles().map(item => idOf(item.key)));
}

// 分流规则 is remembered per subscription (D43): the plan store follows the one chosen here.
planStore.follow(() => chosenProfile(), () => usedProfiles().map(item => idOf(item.key)));

/** A subscription's nodes (D44). A provider's plan has the sample nodes; an imported one, until the
 * business layer reads its nodes, as many made-up ones as it says it holds (at most 40). */
const made = new Map<string, Node[]>();
export function nodesOf(key: string, count: number): Node[] {
  // The business layer lists nodes only for the profile the kernel runs, while it runs.
  if (business() && key !== "source:manual") return isUsed(key) ? businessHome().nodes() : [];
  if (key.startsWith("provider:")) return nodes;
  if (key === "source:manual") return subscriptionStore.manualNodes();
  const cached = made.get(`${key}:${count}`);
  if (cached) return cached;
  const list = makeNodes(key, count);
  made.set(`${key}:${count}`, list);
  return list;
}
function makeNodes(key: string, count: number): Node[] {
  const kinds = ["Hysteria2", "Trojan", "VLESS Reality", "Shadowsocks"];
  const seen = [0, 0, 0, 0, 0];
  const seed = [...key].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  return Array.from({ length: Math.min(count, 40) }, (_, index) => {
    const region = regions[(index + seed) % regions.length];
    seen[region.index] += 1;
    const latency = region.index === 3 && index % 3 === 0 ? null : [32, 48, 96, 70, 186][region.index] + (index * 7) % 30;
    return { region, name: `${cities[region.index]} ${String(seen[region.index]).padStart(2, "0")}`, protocol: kinds[(index + seed) % kinds.length], latency };
  });
}
