import { Clipboard, openUrl } from "nsh";
import { business, errorText } from "../../live";
import { networkStore, type Network } from "../../state/networks";
import { t } from "./strings";
import type { DesktopBusiness } from "../business";

// 规则 on the business layer: the networks' actions, which ask the kernel. The plans, a subscription's
// too (D189), are read in state/plans.ts, and the tester tries the plan's own rules (match.ts).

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
