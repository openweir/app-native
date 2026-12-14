import { signal } from "nsh";
import { mapPoint } from "../geo";
import { business } from "../live";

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

/** The local IP's place as far as it is known: the business layer doesn't report it to the app yet
 * (D149), so there it is unknown rather than the sample's. */
export const knownPlace = (): Place | null => business() ? null : localPlace();

/** Its point on the map, computed from its coordinates: where the map rests while nothing is connected. */
export const localPoint = () => ({ point: mapPoint(localPlace().longitude, localPlace().latitude) });
/** The local IP's point when its place is known, for the map's mark. */
export const knownPoint = () => knownPlace() ? localPoint() : null;
