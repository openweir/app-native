import { localeSettings } from "nsh";
import type * as Api from "../api/types";
import { openBusinessLayer } from "../business";

// The desktops' business layer (D160): the `openweir` module the three apps link (nsh.json
// "dependencies"), opened here with the platform's service behind it — the development service in
// OPENWEIR_DEV_SOCKET, the Windows service's pipe, the Linux service's socket, the macOS system
// extension through its manager. The stores take it as the phones' do (`../business.ts`, D140, D153).

/** The desktop part of the module: opening it, and the tray the window can come back from. */
export interface DesktopModule extends Api.Desktop {
  open(uiLanguages: string[]): Promise<void>;
  /** The components' versions as the service reports them (never holds the window). */
  versions(): Promise<Api.Versions>;
  service(action: "status" | "enable" | "disable" | "restart" | "uninstall"): Promise<boolean>;
  clearReports(): Promise<void>;
  setTrayAvailable(available: boolean): void;
}

export type { RoutingModule, MeshNetwork, NetworksModule } from "../api/types";

/** The business layer as the stores take it, with the desktop part. */
export type DesktopBusiness = Api.OpenWeir & { Desktop: DesktopModule };

/** Opens the business layer: rejects where the module can't open (a headless test has no data
 * directory; a host without the module). The app then keeps its sample-free fixtures. */
export async function openDesktopBusinessLayer(): Promise<DesktopBusiness> {
  const native = await import("openweir");
  await native.Desktop.open([...localeSettings().languages]);
  return { ...await openBusinessLayer(), Desktop: native.Desktop } as DesktopBusiness;
}
