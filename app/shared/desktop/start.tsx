import { host } from "nsh";
import type { JSX } from "nsh/types";
import type * as Api from "../api/types";
import { businessHome } from "../home/business";
import { mountOnBusinessLayer } from "../launch";
import { openDesktopBusinessLayer } from "./business";

// The home's business state is made here, at module level: made first inside a page or an effect,
// its computeds would be that owner's, and die with it (the phones make theirs with the home, at
// module level, too).
businessHome();

/** What opens the business layer: the `openweir` module, or (the live tests' entries, `Fixture.tsx`)
 * the fixture, set before the app's entry runs. */
let opener: () => Promise<Api.OpenWeir> = openDesktopBusinessLayer;
export function useOpener(open: () => Promise<Api.OpenWeir>) { opener = open; }

/** Mounts a desktop app on its business layer (D160), as the phones mount theirs (`../launch.tsx`): the
 * window draws a blank page until the stores hold the user's own data. With the sample data on, with
 * the launch parameter `business: false`, or where the layer can't open (a headless test has no data
 * directory), the app runs on its fixtures. */
export function startDesktop(App: () => JSX.Element) {
  mountOnBusinessLayer(App, host.params.business === false ? undefined : () => opener());
}
