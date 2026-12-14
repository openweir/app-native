/** A place on the map from its longitude and latitude (degrees): the land data's Mercator, fitted to the
 * exits' points (3.398 units a degree; y from the Mercator latitude, 194.7 units a radian), within 0.2
 * units of each (D81). Depends on nothing, so strings and data can use it. */
export function mapPoint(longitude: number, latitude: number): [number, number] {
  const mercator = (degrees: number) => Math.log(Math.tan(Math.PI / 4 + degrees * Math.PI / 360));
  return [252.2 + (longitude - 114.17) * 3.398, 388.8 - (mercator(latitude) - mercator(22.32)) * 194.7];
}
