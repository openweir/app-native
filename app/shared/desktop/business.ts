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
  setTrayAvailable(available: boolean): void;
}

/** The kernel's routing (D163): its rules, and the rule a destination meets. */
export interface RoutingModule {
  rules(): Promise<{ kind: string; payload: string; target: string }[]>;
  test(host: string, port: number, network: string): Promise<{ matched: boolean; index: number; kind: string; payload: string; target: string; chain: string[]; resolvedIp: string }>;
}

/** A mesh network of the running configuration (D164). */
export interface MeshNetwork {
  name: string; id: string; kind: string; state: "starting" | "needsLogin" | "waiting" | "online" | "failed";
  loginUrl: string; addresses: string[]; peerCount: number; nodeId: string; networkName: string; error: string;
}
export interface NetworksModule {
  status(): Promise<MeshNetwork[]>;
  login(name: string): Promise<string>;
}

/** The business layer as the stores take it, with the desktop part. */
export type DesktopBusiness = Api.OpenWeir & { Desktop: DesktopModule; Routing: RoutingModule; Networks: NetworksModule };

/** Opens the business layer: rejects where the module can't open (a headless test has no data
 * directory; a host without the module). The app then keeps its sample-free fixtures. */
export async function openDesktopBusinessLayer(): Promise<DesktopBusiness> {
  const native = await import("openweir");
  await native.Desktop.open([...localeSettings().languages]);
  return { ...await openBusinessLayer(), Desktop: native.Desktop, Routing: native.Routing, Networks: native.Networks } as DesktopBusiness;
}
