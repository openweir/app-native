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

/** Where a map centres: on the exit in use while it carries traffic and has a place, else on the local IP's place. */
export const mapFocus = (carrying: boolean, exit: readonly number[], local: readonly number[]) => carrying && placed(exit) ? exit : local;
