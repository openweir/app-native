import { signal } from "nsh";
import type * as Api from "../api/types";
import { mapPoint } from "../geo";
import { business, watched } from "../live";

/** Where the local IP is (D81): its address, city and network, and its coordinates. The business layer
 * looks it up when the app starts and when the network changes; until then, the sample's. */
export interface Place {
  ip: string;
  /** [Chinese, English]. */ city: readonly [string, string];
  /** [Chinese, English]. */ isp: readonly [string, string];
  longitude: number;
  latitude: number;
}

export const localPlace = signal<Place>({
  ip: "198.51.100.23", city: ["上海", "Shanghai"], isp: ["电信", "China Telecom"], longitude: 121.47, latitude: 31.23,
});

/** The business layer's lookup (D157): FreeIPAPI at launch and when the network changes. */
const looked = watched(api => api.Home.localPlace(), null as Api.LocalPlace | null);
/** Once the address is known, pair the Chinese display names with the provider names (D187). */
function fromBusiness(): Place | null {
  const found = looked();
  if (!found?.ip) return null;
  const city = found.city || found.region || "";
  const isp = found.isp || "";
  return { ip: found.ip, city: [found.cityZh ?? city, city], isp: [found.ispZh ?? isp, isp], longitude: found.longitude ?? Number.NaN, latitude: found.latitude ?? Number.NaN };
}

/** The local IP's place as far as it is known: on the business layer its lookup (null until that
 * succeeds, never the sample's, D149), otherwise the sample's. */
export const knownPlace = (): Place | null => business() ? fromBusiness() : localPlace();

const located = (place: Place | null) => !!place && Number.isFinite(place.longitude) && Number.isFinite(place.latitude);
/** The local IP's point as far as it is known: on the business layer none until its lookup has coordinates (the map
 * then centres on something real instead, geo.ts's mapFocus), otherwise the sample's. */
export const localPoint = (): { point: number[] } => {
  const place = knownPlace();
  return { point: located(place) ? mapPoint(place!.longitude, place!.latitude) : [] };
};
/** The local IP's point when its place is known, for the map's mark. */
export const knownPoint = () => located(knownPlace()) ? localPoint() : null;
