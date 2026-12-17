import { computed, signal } from "nsh";
import type * as Api from "../api/types";
import { mapPoint } from "../geo";
import { business, watched } from "../live";
import { shown } from "../strings/feedback";

export interface Place {
  ip: string;
  city: readonly [string, string];
  longitude: number;
  latitude: number;
}

export interface ExitPlace {
  country: string;
  city?: string;
  latitude?: number;
  longitude?: number;
}

export const localPlace = signal<Place>({
  ip: "198.51.100.23", city: ["上海", "Shanghai"], longitude: 121.47, latitude: 31.23,
});

const regions = computed(() => { shown(); return business()?.Home.regions() ?? []; });
const looked = watched(api => api.Home.localPlace(), null as Api.LocalPlace | null);
function fromBusiness(): Place | null {
  const found = looked();
  if (!found?.ip) return null;
  const region = regions().find(item => item.code === found.countryCode);
  const name = found.city || region?.name || "";
  const city = found.longitude != null && found.latitude != null;
  return {
    ip: found.ip, city: [name, name],
    longitude: (city ? found.longitude : region?.lon) ?? Number.NaN,
    latitude: (city ? found.latitude : region?.lat) ?? Number.NaN,
  };
}

export const knownPlace = (): Place | null => business() ? fromBusiness() : localPlace();

const located = (place: Place | null) => !!place && Number.isFinite(place.longitude) && Number.isFinite(place.latitude);
export const localPoint = (): { point: number[] } => {
  const place = knownPlace();
  return { point: located(place) ? mapPoint(place!.longitude, place!.latitude) : [] };
};
export const knownPoint = () => located(knownPlace()) ? localPoint() : null;

const exits = watched(api => api.Home.exitPlaces(), [] as Api.NodeExit[]);
/** Where a node's traffic leaves, once learned: the map puts it at the city, else at its region. */
export const exitPlace = (name: string): ExitPlace | null => {
  const exit = exits().find(item => item.name === name);
  if (!exit) return null;
  return {
    country: exit.country,
    ...(exit.city ? { city: exit.city } : {}),
    ...(exit.latitude != null && exit.longitude != null ? { latitude: exit.latitude, longitude: exit.longitude } : {}),
  };
};
