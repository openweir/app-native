import { host, mount } from "nsh";
import { createAccounts } from "../../shared/state/account";
import { createSubscriptions } from "../../shared/state/subscriptions";
import { Subscriptions } from "../../shared/pages/Subscriptions";

mount(() => <Subscriptions platform="windows" deepLink={typeof host.params.link === "string" ? host.params.link : undefined}
  store={createSubscriptions(host.params.empty ? [] : undefined)} accounts={createAccounts(host.params.empty ? [] : undefined)} />);
