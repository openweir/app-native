import { expect, test } from "nsh/test";
import { fitExits, gathered, landMiddle, mapFocus, mapPoint, placed, placeTags, standing } from "../shared/geo";

test("geo: a point without a place isn't drawn, and the map centres on the local place instead", () => {
  const exit = mapPoint(139.69, 35.69);
  const local = mapPoint(121.47, 31.23);
  expect(placed(exit)).toBe(true);
  for (const point of [[], [Number.NaN, 1], [1, Number.POSITIVE_INFINITY], mapPoint(Number.NaN, Number.NaN)]) expect(placed(point)).toBe(false);
  expect(mapFocus(true, exit, local)).toEqual(exit);
  expect(mapFocus(true, [], local)).toEqual(local);
  expect(mapFocus(false, exit, local)).toEqual(local);
});

test("geo: a place west of the Atlantic sits on the Americas", () => {
  expect(mapPoint(-118.24, 34.05).map(Math.round)).toEqual([686, 343]);
  expect(mapPoint(-0.13, 51.5)[0]).toBeLessThan(0);
});

test("geo: with no local place the map centres on an exit, where it was, a region, or the land's middle", () => {
  const tokyo = mapPoint(139.69, 35.69);
  const hongKong = mapPoint(114.17, 22.32);
  expect(mapFocus(true, [], [], { exits: [[], tokyo] })).toEqual(tokyo);
  expect(mapFocus(true, [], [], { exits: [[]], last: hongKong, regions: [tokyo] })).toEqual(hongKong);
  expect(mapFocus(false, tokyo, [], { regions: [[], tokyo] })).toEqual(tokyo);
  expect(mapFocus(false, [], [], {})).toEqual(landMiddle);
  expect(standing(true, [], [], [[]])).toBe(null);
  expect(standing(false, tokyo, hongKong)).toEqual(hongKong);
});

test("geo: a label sits right of its dot, else on the nearest side that stays in the room and covers no other dot or label", () => {
  const room = { left: 0, top: 0, right: 400, bottom: 300 };
  const tag = (dot: number) => ({ dot, width: 60, height: 20 });
  const at = (x: number, y: number) => ({ x, y, radius: 7 });
  expect(placeTags([tag(0)], [at(100, 100)], room)).toEqual([{ left: 111, top: 90, right: 171, bottom: 110 }]);
  expect(placeTags([tag(0)], [at(380, 100)], room)[0]?.right).toBe(369);
  expect(placeTags([tag(0)], [at(100, 5)], room)[0]).toEqual({ left: 70, top: 16, right: 130, bottom: 36 });
  expect(placeTags([tag(0)], [at(100, 100), at(130, 100)], room)[0]?.right).toBe(89);
  const [first, second] = placeTags([tag(0), tag(1)], [at(100, 100), at(100, 115)], room);
  expect(first?.left).toBe(111);
  expect(second?.right).toBe(89);
  expect(placeTags([tag(0)], [at(25, 25)], { left: 0, top: 0, right: 50, bottom: 50 })).toEqual([null]);
});

test("geo: several exits are framed together, never closer than the default zoom nor further than the floor", () => {
  const size = { width: 400, height: 300 };
  const options = { zoom: 2, floor: 0.5, pad: { x: 10, y: 10 } };
  expect(fitExits([[100, 100]], size, options)).toEqual({ center: [100, 100], scale: 1 });
  expect(fitExits([[100, 100], [140, 120]], size, options)).toEqual({ center: [120, 110], scale: 1 });
  expect(fitExits([[0, 0], [200, 0]], size, options)).toEqual({ center: [100, 0], scale: 380 / 400 });
  expect(fitExits([[0, 0], [300, 0], [1000, 0]], size, options)).toEqual({ center: [150, 0], scale: 380 / 600 });
  expect(fitExits([[1000, 0], [0, 0], [300, 0]], size, options)).toEqual({ center: [1000, 0], scale: 1 });
});

test("geo: on a map that wraps, exits across the seam take the short way round", () => {
  expect(gathered([[950, 5], [10, 5]], 960)).toEqual([[950, 5], [970, 5]]);
  expect(gathered([[100, 0], [300, 0]], 960)).toEqual([[100, 0], [300, 0]]);
  expect(fitExits([[950, 0], [10, 0]], { width: 400, height: 300 }, { zoom: 2, floor: 0.5, pad: { x: 10, y: 10 }, wrap: 960 }).center).toEqual([960, 0]);
});
