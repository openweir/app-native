import { samples } from "../samples";
import { openUrl, signal } from "nsh";
import { entitlements, exampleAccount, providers, type AccountData, type Entitlement, type Provider } from "../fixtures/account";

export function usable(item: Entitlement) {
  return item.status === "valid" || item.status === "high" || item.status === "expiring";
}

export function createAccounts(initial: AccountData[] = samples ? [exampleAccount] : [], failDirectory = false) {
  const accounts = signal(initial);
  const remainingAttempts = signal<number | null>(null);
  const wait = () => new Promise<void>(resolve => setTimeout(resolve, 400));
  let challenge: AccountData | undefined;
  let recipient = "";
  let expires = 0;

  async function listProviders() {
    await wait();
    if (failDirectory) {
      failDirectory = false;
      throw new Error("failed");
    }
    return providers;
  }

  async function verifyProvider(address: string) {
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

  async function signIn(provider: Provider, email: string, method: "password" | "emailCode", secret: string) {
    checkEmail(email);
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

  async function verifyFactor(value: string, recovery: boolean) {
    await wait();
    if (!challenge || value !== (recovery ? "example-recovery" : "482913")) throw new Error(recovery ? "badRecovery" : "badCode");
    return finish(challenge);
  }

  function choose(host: string, id: number) {
    accounts.update(items => items.map(item => item.provider.host === host && item.subscriptions.some(sub => sub.id === id && usable(sub))
      ? { ...item, current: id, subscriptions: item.subscriptions.map(sub => sub.id === id ? { ...sub, hidden: false } : sub) } : item));
  }

  function editSource(host: string, id: number, changes: Pick<Entitlement, "localName" | "hidden" | "updating">) {
    if (changes.localName === "") throw new Error("required");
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
    await wait();
    const account = accounts().find(item => item.provider.host === host);
    if (account && !account.subscriptions.length) finish({ ...account, subscriptions: [{ ...entitlements[0], url: `https://${host}/s/pro` }] });
  }

  async function openProvider(provider: Provider, section: "profile" | "passwordSettings" | "sessions" | "forgot") {
    const result = await openUrl(`https://${provider.host}/${section}`).catch(() => ({ opened: false }));
    if (!result.opened) throw new Error("openFailed");
  }

  function signOut(host: string) {
    accounts.update(items => items.filter(account => account.provider.host !== host));
  }

  return { listAccounts: () => accounts(), listProviders, verifyProvider, sendCode, signIn, verifyFactor, choose, refresh, openProvider, signOut, editSource, updateSource,
    remainingAttempts, cancelChallenge: () => { challenge = undefined; recipient = ""; remainingAttempts.set(null); } };
}

export const accountStore = createAccounts();
