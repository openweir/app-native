import { samples } from "../samples";
import { computed, openUrl, signal } from "nsh";
import type * as Api from "../api/types";
import { entitlements, exampleAccount, providers, type AccountData, type Entitlement, type Provider } from "../fixtures/account";
import { business, call, watched } from "../live";
import { knowLogos, logoOf, logosForAccounts } from "./logos";
import { profileView } from "./subscriptions";

// On the business layer (D145) the accounts are its provider accounts, and signing in is its
// sign-in flow: probe the site, then a password or an emailed code, a second factor when asked,
// then commit (replacing an account already signed in to the same provider when it says so, once the
// page has asked, D178).

const GB = 1024 ** 3;
const gigabytes = (value: number) => Number((value / GB).toFixed(2));
const day = (seconds: number) => seconds ? new Date(seconds * 1000).toISOString().slice(0, 10) : "";
const hostOf = (origin: string) => origin.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
const statusOf: Record<Api.Condition, Entitlement["status"]> = {
  active: "valid", notStarted: "valid", expiring: "expiring", trafficLow: "high", expired: "expired", trafficUsedUp: "expired",
  disabled: "disabled", unusable: "disabled",
};

/** A provider on the business layer: its logo follows as the business layer resolves it. */
const providerOf = (name: string, host: string): Provider => ({ name, host, mode: "standard", get logo() { return logoOf(host); } });

/** A provider account as the pages show it. The business layer counts no devices (limit 0: not shown). */
function accountOf(row: Api.AccountRow, names: Map<number, string>, profiles: Api.ProfileRow[]): AccountData {
  const provider = providerOf(row.name, hostOf(row.origin));
  return {
    providerId: row.id, provider, email: row.account, current: row.active ?? null, online: 0, limit: 0, reauth: row.state === "signInRequired",
    subscriptions: row.subscriptions.map(sub => ({
      id: sub.id, name: sub.name, localName: names.get(sub.id),
      used: gigabytes(sub.usage.upload + sub.usage.download), upload: gigabytes(sub.usage.upload), total: gigabytes(sub.usage.total),
      expires: day(sub.usage.expire), reset: "",
      nodes: profiles.find(profile => profile.providerId === row.id && profile.remoteId === sub.id)?.proxyCount ?? 0,
      status: row.state === "signInRequired" ? "reauth" : statusOf[sub.condition],
    })),
  };
}

export function usable(item: Entitlement) {
  return item.status === "valid" || item.status === "high" || item.status === "expiring";
}

export function createAccounts(initial: AccountData[] = samples ? [exampleAccount] : [], failDirectory = false) {
  const sampleAccounts = signal(initial);
  const view = watched(api => api.Accounts.view(), { rows: [] } satisfies Api.AccountsView);
  // Names given here to a provider's plans (the business layer keeps the provider's).
  const localNames = signal(new Map<string, Map<number, string>>());
  const liveAccounts = computed(() => view().rows.map(row => accountOf(row, localNames().get(row.id) ?? new Map(), profileView().rows)));
  const accounts = Object.assign(() => business() ? liveAccounts() : sampleAccounts(), { update: sampleAccounts.update });
  // The accounts' providers show their logos from the public directory.
  logosForAccounts(() => view().rows.map(row => hostOf(row.origin)));
  const idOf = (host: string) => view().rows.find(row => hostOf(row.origin) === host)?.id ?? "";
  // The sign-in in progress: its flow and the site it probed.
  let flow: Api.SignInFlow | null = null;
  let probed = "";
  async function flowFor(host: string) {
    const api = business()!;
    if (!flow || probed !== host) {
      flow?.dispose();
      flow = new api.Accounts.SignInFlow();
      probed = "";
      await call(() => flow!.probe(`https://${host}`));
      probed = host;
    }
    return flow;
  }
  /** After a step: a second factor to ask for (null), or the account, committed. Signing in as someone
   * else than the account already signed in to this provider replaces it: a page that passes
   * `replace` asks first, and a no ends the flow with "replaceDeclined" (D178). */
  async function afterStep(step: Api.Step, replace?: (old: string) => Promise<boolean>) {
    if (step.kind === "twoFactor") return null;
    if (step.kind === "replace" && replace && !await replace(step.account ?? "")) {
      flow?.dispose();
      flow = null;
      probed = "";
      throw new Error("replaceDeclined");
    }
    const signed = await call(() => flow!.complete(step.kind === "replace"));
    flow?.dispose();
    flow = null;
    probed = "";
    return accountOf(signed.provider, new Map(), signed.profiles.rows);
  }
  const remainingAttempts = signal<number | null>(null);
  const wait = () => new Promise<void>(resolve => setTimeout(resolve, 400));
  let challenge: AccountData | undefined;
  let recipient = "";
  let expires = 0;

  async function listProviders() {
    const api = business();
    if (api) {
      const list = await call(() => api.Accounts.directory());
      knowLogos(list);
      return list.map(item => providerOf(item.name, hostOf(item.origin)));
    }
    await wait();
    if (failDirectory) {
      failDirectory = false;
      throw new Error("failed");
    }
    return providers;
  }

  async function verifyProvider(address: string) {
    const api = business();
    if (api) {
      const host = hostOf(address.trim());
      if (accounts().some(account => account.provider.host === host.toLowerCase())) throw new Error("added");
      flow?.dispose();
      flow = new api.Accounts.SignInFlow();
      const probe = await call(() => flow!.probe(address.trim().includes("://") ? address.trim() : `https://${host}`));
      probed = hostOf(probe.origin);
      return providerOf(probe.name, probed);
    }
    await wait();
    const host = address.trim().toLowerCase().replace(/^https:\/\//, "").replace(/\/$/, "");
    if (accounts().some(account => account.provider.host === host)) throw new Error("added");
    const provider = providers.find(item => item.host === host);
    if (!provider) throw new Error("invalid");
    return provider;
  }

  function checkEmail(email: string) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("badEmail");
  }

  async function sendCode(provider: Provider, email: string) {
    checkEmail(email);
    if (business()) {
      const current = await flowFor(provider.host);
      await call(() => current.sendEmailCode(email));
      return 60;
    }
    await wait();
    if (email === "fail@example.com") throw new Error("sendFailed");
    recipient = `${provider.host}:${email}`;
    expires = Date.now() + 600000;
    return 60;
  }

  function finish(account: AccountData) {
    const available = account.subscriptions.filter(usable);
    const result = { ...account, current: available.length === 1 ? available[0].id : null };
    accounts.update(items => [...items.filter(item => item.provider.host !== account.provider.host), result]);
    challenge = undefined;
    return result;
  }

  async function signIn(provider: Provider, email: string, method: "password" | "emailCode", secret: string, replace?: (old: string) => Promise<boolean>) {
    checkEmail(email);
    if (business()) {
      const current = await flowFor(provider.host);
      return afterStep(await call(() => method === "password" ? current.signInPassword(email, secret) : current.signInEmailCode(email, secret)), replace);
    }
    await wait();
    if (method === "password" && secret !== "example") {
      remainingAttempts.update(count => Math.max(0, (count ?? 5) - 1));
      throw new Error("badPassword");
    }
    if (method === "emailCode" && (recipient !== `${provider.host}:${email}` || Date.now() >= expires || secret.replace(/\s/g, "") !== "483920")) throw new Error("badCode");
    recipient = "";
    remainingAttempts.set(null);
    const count = provider.mode === "empty" ? 0 : provider.mode === "single" ? 1 : entitlements.length;
    const subscriptions = entitlements.slice(0, count).map(item => ({ ...item, url: item.url?.replace("cloud.example", provider.host) }));
    const account = { ...exampleAccount, provider, email, subscriptions };
    if (provider.mode !== "twoFactor") return finish(account);
    challenge = account;
    return null;
  }

  async function verifyFactor(value: string, recovery: boolean, replace?: (old: string) => Promise<boolean>) {
    if (business() && flow) {
      const account = await afterStep(await call(() => flow!.verifyTwoFactor(value)), replace);
      if (!account) throw new Error(recovery ? "badRecovery" : "badCode");
      return account;
    }
    await wait();
    if (!challenge || value !== (recovery ? "example-recovery" : "482913")) throw new Error(recovery ? "badRecovery" : "badCode");
    return finish(challenge);
  }

  function choose(host: string, id: number) {
    const api = business();
    if (api) return void call(() => api.Accounts.use(idOf(host), id)).catch(error => console.error(String(error)));
    accounts.update(items => items.map(item => item.provider.host === host && item.subscriptions.some(sub => sub.id === id && usable(sub))
      ? { ...item, current: id, subscriptions: item.subscriptions.map(sub => sub.id === id ? { ...sub, hidden: false } : sub) } : item));
  }

  function editSource(host: string, id: number, changes: Pick<Entitlement, "localName" | "hidden" | "updating">) {
    if (changes.localName === "") throw new Error("required");
    if (business()) {
      if (changes.localName === undefined) return;
      const account = idOf(host);
      localNames.update(all => new Map(all).set(account, new Map(all.get(account) ?? []).set(id, changes.localName!)));
      return;
    }
    accounts.update(items => items.map(item => item.provider.host !== host ? item : {
      ...item, current: changes.hidden && item.current === id ? null : item.current,
      subscriptions: item.subscriptions.map(sub => sub.id === id ? { ...sub, ...changes } : sub),
    }));
  }

  async function updateSource(host: string, id: number) {
    editSource(host, id, { updating: true });
    try { await refresh(host); }
    finally { editSource(host, id, { updating: false }); }
  }

  async function refresh(host: string) {
    const api = business();
    if (api) return call(() => api.Accounts.sync(idOf(host)));
    await wait();
    const account = accounts().find(item => item.provider.host === host);
    if (account && !account.subscriptions.length) finish({ ...account, subscriptions: [{ ...entitlements[0], url: `https://${host}/s/pro` }] });
  }

  async function openProvider(provider: Provider, section: "profile" | "passwordSettings" | "sessions" | "forgot") {
    const api = business();
    const id = idOf(provider.host);
    // The business layer knows the provider's own pages; the site itself for the rest.
    const url = api && id ? section === "sessions" ? api.Accounts.devicesUrl(id) : section === "passwordSettings" ? api.Accounts.securityUrl(id) : `https://${provider.host}`
      : api ? `https://${provider.host}` : `https://${provider.host}/${section}`;
    const result = await openUrl(url).catch(() => ({ opened: false }));
    if (!result.opened) throw new Error("openFailed");
  }

  function signOut(host: string) {
    const api = business();
    if (api) return void call(() => api.Accounts.signOut(idOf(host))).catch(error => console.error(String(error)));
    accounts.update(items => items.filter(account => account.provider.host !== host));
  }

  return { listAccounts: () => accounts(), listProviders, verifyProvider, sendCode, signIn, verifyFactor, choose, refresh, openProvider, signOut, editSource, updateSource,
    remainingAttempts, cancelChallenge: () => { challenge = undefined; recipient = ""; remainingAttempts.set(null); flow?.dispose(); flow = null; probed = ""; } };
}

export const accountStore = createAccounts();
