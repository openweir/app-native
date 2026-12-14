/** A place on the map from its longitude and latitude (degrees): the land data's Mercator, fitted to the
 * exits' points (3.398 units a degree; y from the Mercator latitude, 194.7 units a radian), within 0.2
 * units of each (D81). The land runs east from East Africa (about 22°E) across the Pacific to the
 * Americas (about 55°W, 305°E), so a place west of the Atlantic's middle (17°W) is counted east, past
 * 180° (Los Angeles at 242°E, where the samples' 洛杉矶 is): counted west it fell left of the land, and the
 * map's repeat every 960 units drew it over the western Pacific. Depends on nothing, so strings and data can use it. */
export function mapPoint(longitude: number, latitude: number): [number, number] {
  const mercator = (degrees: number) => Math.log(Math.tan(Math.PI / 4 + degrees * Math.PI / 360));
  const east = longitude < -17 ? longitude + 360 : longitude;
  return [252.2 + (east - 114.17) * 3.398, 388.8 - (mercator(latitude) - mercator(22.32)) * 194.7];
}

/** Whether a map point can be drawn: two finite coordinates. A region the business layer can't place
 * (an unknown code) and the stand-in node used before a group resolves have none; drawing them would
 * hand NaN to the platform's graphics. */
export const placed = (point: readonly number[]): boolean => point.length >= 2 && Number.isFinite(point[0]) && Number.isFinite(point[1]);

/** The middle of the land data (the North Pacific between the coasts): where a map rests when nothing it could centre
 * on has a place. A view, not a place: nothing is marked there. */
export const landMiddle: readonly number[] = [418.7, 314.1];

/** What else a map may centre on, in order, when neither the exit in use nor the local IP's place has a place. */
export interface MapRest {
  /** The other exits carrying traffic (smart mode's groups). */ exits?: readonly (readonly number[])[];
  /** Where this map last stood on something real (`standing`), so it stays put rather than jump. */ last?: readonly number[] | null;
  /** The subscription's regions, the first placed one a view of where its exits are. */ regions?: readonly (readonly number[])[];
}

/** What a map can stand on (D81): the exit in use while it carries traffic, or another exit carrying it, else the local
 * IP's place; null while none of them has a place. A map remembers this as where it last stood. */
export function standing(carrying: boolean, exit: readonly number[], local: readonly number[], exits: readonly (readonly number[])[] = []): readonly number[] | null {
  if (carrying) {
    if (placed(exit)) return exit;
    const other = exits.find(placed);
    if (other) return other;
  }
  return placed(local) ? local : null;
}

/** Where a map centres: what it can stand on; else where it last stood; else the subscription's first placed region;
 * else the land's middle. Only placed points count, and the business layer's local place is empty until its lookup
 * succeeds, so a map never centres on a sample place there, nor on NaN. */
export function mapFocus(carrying: boolean, exit: readonly number[], local: readonly number[], rest: MapRest = {}): readonly number[] {
  return standing(carrying, exit, local, rest.exits) ?? (rest.last && placed(rest.last) ? rest.last : null)
    ?? (rest.regions ?? []).find(placed) ?? landMiddle;
}
