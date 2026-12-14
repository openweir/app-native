import { mount, signal, View } from "nsh";
import type { JSX } from "nsh/types";
import type { OpenWeir } from "./api/types";
import { useBusinessLayer } from "./live";
import { samples } from "./samples";

/** Mounts a phone app (D140). With `open`, the stores first get the business layer it opens, and the
 * page is drawn once they hold the user's own data (a host's launch cover stays until then). Without
 * it, when it fails (a host built without the module, headless tests), or with the sample data on,
 * the stores keep their fixtures. */
export function mountOnBusinessLayer(App: () => JSX.Element, open?: () => Promise<OpenWeir>) {
  const ready = signal(samples || !open);
  if (!ready()) open!().then(useBusinessLayer)
    .catch(error => console.warn(`business layer unavailable: ${String(error)}`))
    .finally(() => ready.set(true));
  mount(() => <If when={ready()} else={<View class="flex-1 bg-background" />}><App /></If>);
}
