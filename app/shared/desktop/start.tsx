import { host } from "nsh";
import type { JSX } from "nsh/types";
import type * as Api from "../api/types";
import { businessHome } from "../home/business";
import { mountOnBusinessLayer } from "../launch";
import { openDesktopBusinessLayer } from "./business";

businessHome();

let opener: () => Promise<Api.OpenWeir> = openDesktopBusinessLayer;
export function useOpener(open: () => Promise<Api.OpenWeir>) { opener = open; }

export function startDesktop(App: () => JSX.Element) {
  mountOnBusinessLayer(App, host.params.business === false ? undefined : () => opener());
}
