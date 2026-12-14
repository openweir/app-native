import { Clipboard, effect, openUrl, signal } from "nsh";
import { business, codeOf, errorText } from "../../live";
import { kernelRules, routing } from "../../state/kernelRules";
import { networkStore, type Network } from "../../state/networks";
import { t } from "./strings";
import type { DesktopBusiness } from "../business";
import type { Probe } from "./match";

// 规则 on the business layer (D163): the subscription's own rules are the running kernel's, as it
// reports them (read only, none while it is stopped), and the tester asks the kernel which rule of
// the configuration in use a destination meets, so the answer is the one traffic will get. The
// rules and groups are read in state/kernelRules.ts, which the phones' 规则 shares (D159).
export { kernelTests, liveGroups, liveRules, ruleKind } from "../../state/kernelRules";

/** The kernel's answer for a destination: the index of the rule it meets in `liveRules()` (null while
 * it is asked, or when it couldn't answer), and the way to its node. */
export function createKernelTest(probe: () => Probe | null) {
  const answer = signal<{ index: number; chain: string[] } | null>(null);
  let asked = 0;
  effect(() => {
    const value = probe();
    const api = routing();
    const ask = ++asked;
    answer.set(null);
    if (!value || !api) return;
    // A pause while typing: the kernel is asked for the last text only.
    const timer = setTimeout(() => {
      api.test(value.host, value.port ?? 0, "tcp")
        .then(found => { if (ask === asked) answer.set({ index: found.matched ? found.index : Math.max(0, kernelRules().length - 1), chain: found.chain }); })
        .catch(error => console.error(`rule test: ${codeOf(error)}`));
    }, 250);
    return () => clearTimeout(timer);
  });
  return answer;
}

// The kernel's mesh status is read into the networks store on every platform (state/networks.ts, D159).

/** What a network waiting for the user offers (D164): Tailscale signs in in the browser; ZeroTier's
 * admin approves this device by its node ID. Others wait on nothing the user can do here. */
export function networkAction(network: Network): "signIn" | "copyId" | null {
  if (network.status !== "waiting") return null;
  if (network.kind === "tailscale") return "signIn";
  return network.kind === "zerotier" && network.address ? "copyId" : null;
}

/** Takes a waiting network's action: Tailscale's sign-in page, as the kernel gives it (Networks.login),
 * in the browser (the samples play signing in); ZeroTier's node ID to the clipboard, for the admin.
 * Resolves with what the page says. */
export async function takeNetworkAction(network: Network): Promise<{ message: string; error?: boolean }> {
  if (networkAction(network) === "copyId") {
    const done = await Clipboard.writeText(network.address ?? "").catch(() => "failed");
    return done === "failed" ? { message: t.copyFailed, error: true } : { message: t.nodeIdCopied };
  }
  const api = (business() as Partial<DesktopBusiness> | null)?.Networks;
  if (!api) {
    networkStore.signIn(network.id);
    return { message: t.signInOpened };
  }
  try {
    const url = await api.login(network.name);
    const { opened } = await openUrl(url).catch(() => ({ opened: false }));
    return opened ? { message: t.signInOpened } : { message: t.signInBlocked, error: true };
  } catch (error) { return { message: errorText(error), error: true }; }
}
