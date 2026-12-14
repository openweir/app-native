import { expect, test } from "nsh/test";
import { mapFocus, mapPoint, placed } from "../shared/geo";

// The maps draw only points they can place: a region the business layer can't place, and the stand-in node used
// while connecting before a group resolves, have none, and drawing them handed NaN to CoreGraphics.
test("geo: a point without a place isn't drawn, and the map centres on the local place instead", () => {
  const exit = mapPoint(139.69, 35.69);
  const local = mapPoint(121.47, 31.23);
  expect(placed(exit)).toBe(true);
  for (const point of [[], [Number.NaN, 1], [1, Number.POSITIVE_INFINITY], mapPoint(Number.NaN, Number.NaN)]) expect(placed(point)).toBe(false);
  expect(mapFocus(true, exit, local)).toEqual(exit);
  expect(mapFocus(true, [], local)).toEqual(local);
  expect(mapFocus(false, exit, local)).toEqual(local);
});
