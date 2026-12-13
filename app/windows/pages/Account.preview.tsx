import { host, mount } from "nsh";
import { createAccounts } from "../../shared/state/account";
import { Account } from "../../shared/pages/Account";

mount(() => <Account platform="windows" store={createAccounts(host.params.empty ? [] : undefined, !!host.params.fail)} />);
