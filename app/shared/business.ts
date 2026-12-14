import type { OpenWeir } from "./api/types";

/** `base` with `extra`'s members added: the native module's own members stay bound to it. */
function extend<Base extends object, Extra extends object>(base: Base, extra: Extra): Base & Extra {
  return new Proxy(base, {
    get(target, key) {
      if (key in extra) return (extra as Record<PropertyKey, unknown>)[key];
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as Base & Extra;
}

/** The business layer as the shared stores take it (api/types.ts): the `openweir` module, with its
 * sign-in flow under Accounts, its formats under I18n and its routing part. Rejects where the module
 * isn't linked (headless tests, a host built without it). Only the entries whose host links it import this. */
export async function openBusinessLayer(): Promise<OpenWeir> {
  const native = await import("openweir");
  return {
    Tunnel: native.Tunnel, App: native.App, Profiles: native.Profiles, Plans: native.Plans, Routing: native.Routing, Settings: native.Settings, Networks: native.Networks,
    Home: extend(native.Home, { localPlace: () => native.Place.local() }),
    Activity: native.Activity, Backup: native.Backup, About: native.About,
    Accounts: extend(native.Accounts, { SignInFlow: native.SignInFlow }),
    I18n: extend(native.I18n, { format: native.Format }),
  };
}
