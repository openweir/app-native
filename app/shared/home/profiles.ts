import { nodes } from "../fixtures/home";
import { accountStore } from "../state/account";
import { subscriptionStore } from "../state/subscriptions";
import { shown } from "../strings/feedback";
import { accountStrings } from "../strings/account";
import { subscriptionStrings } from "../strings/subscriptions";
import { zh } from "../zh";

/** The subscriptions the home can route through: each provider account's current plan, then the
 * imported ones that work, in the app's language. Read it in a binding: it follows sign-ins,
 * imports and the language. Empty until the user signs in or imports one. */
export function profiles() {
  const words = subscriptionStrings[shown()];
  const plans = accountStrings[shown()].names;
  return [
    ...accountStore.listAccounts().flatMap(account => {
      const plan = account.subscriptions.find(item => item.id === account.current);
      return plan ? [{ title: plan.localName ?? plan.name ?? plans[plan.id] ?? plans[0], detail: `${account.provider.name} · ${zh.count(nodes.length)}` }] : [];
    }),
    ...subscriptionStore.listSubscriptions().filter(source => source.state !== "broken").map(source => ({
      title: source.name || words.names[source.nameKey ?? 0], detail: words.nodes(source.nodes),
    })),
  ];
}

/** Whether there is a subscription to connect with. */
export const hasProfile = () => profiles().length > 0;
