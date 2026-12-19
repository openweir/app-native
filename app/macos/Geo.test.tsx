import { expect, test } from "nsh/test";
import { fitExits, gathered, landMiddle, mapFocus, mapPoint, nearest, placed, placeTags, standing, WORLD, wrap } from "../shared/geo";
import { regions } from "../shared/fixtures/home";
import { land } from "../shared/fixtures/land";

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

const pinned: Record<string, [number, number, number, number]> = {
  HK: [114.17, 22.32, 252.2, 388.8],
  JP: [139.69, 35.69, 338.9, 336.7],
  SG: [103.82, 1.35, 217, 462.1],
  TW: [121.56, 25.03, 277.3, 378.7],
  US: [-118.24, 34.05, 685.8, 343.5],
  GB: [-0.13, 51.51, -136.2, 261.8],
  DE: [8.68, 50.11, -106.3, 269.3],
  FR: [2.35, 48.86, -127.8, 275.8],
  RU: [37.62, 55.76, -7.9, 237.4],
  CN: [116.4, 39.9, 259.8, 318.5],
  IN: [72.88, 19.08, 111.9, 400.6],
  AU: [151.21, -33.87, 378.1, 589.1],
  BR: [-46.63, -23.55, 929.1, 549],
  AR: [-58.38, -34.6, 889.2, 592.1],
  ZA: [28.05, -26.2, -40.4, 558.9],
  MX: [-99.13, 19.43, 750.7, 399.3],
  CA: [-79.38, 43.65, 817.8, 301.5],
  IS: [-21.85, 64.15, 1013.3, 180.1],
  SN: [-17.43, 14.67, 1028.3, 416.2],
};
const tenth = (point: readonly number[]) => point.map(value => Math.round(value * 10) / 10);
const rings = land.flatMap(path => path.split("M").filter(Boolean)
  .map(ring => ring.replace("Z", "").split("L").map(pair => pair.split(",").map(Number))));
const onLand = ([x, y]: readonly number[]) => [-WORLD, 0, WORLD].some(dx => rings.some(ring => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j];
    if (ay > y !== by > y && x - dx < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}));

test("geo: each region's place is pinned on the map, on the land the map draws for it", () => {
  for (const [code, [longitude, latitude, x, y]] of Object.entries(pinned)) {
    const point = mapPoint(longitude, latitude);
    expect([code, ...tenth(point)]).toEqual([code, x, y]);
    expect([code, onLand(point)]).toEqual([code, true]);
  }
  for (const region of regions) {
    const [, , x, y] = pinned[region.code];
    expect(Math.abs(region.point[0] - x) + Math.abs(region.point[1] - y)).toBeLessThan(0.3);
  }
});

test("geo: the map wraps every 360°, so places either side of the seam are neighbours and exits across it are framed the short way", () => {
  expect(Math.round(WORLD * 100) / 100).toBe(1223.28);
  expect(Math.round(wrap(mapPoint(-16, 14)[0] - mapPoint(-18, 14)[0]) * 1000) / 1000).toBe(6.796);
  const angeles = mapPoint(-118.24, 34.05), london = mapPoint(-0.13, 51.51);
  expect(tenth(nearest(london, angeles))).toEqual([1087.1, 261.8]);
  const fit = fitExits([angeles, london], { width: 1200, height: 800 }, { zoom: 1.4, floor: 0.5, pad: { x: 64, y: 36 }, wrap: WORLD });
  expect(Math.round(fit.center[0])).toBe(886);
  expect(gathered([[10, 5], [950, 5]], 960)).toEqual([[10, 5], [-10, 5]]);
});
