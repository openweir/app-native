const DEGREE = 3.398;
const mercator = (latitude: number) => Math.log(Math.tan(Math.PI / 4 + latitude * Math.PI / 360)) * 180 / Math.PI;

export const WORLD = 360 * DEGREE;

export function mapPoint(longitude: number, latitude: number): [number, number] {
  const east = longitude < -17 ? longitude + 360 : longitude;
  return [252.2 + (east - 114.17) * DEGREE, 388.8 - (mercator(latitude) - mercator(22.32)) * DEGREE];
}

export const wrap = (offset: number, size = WORLD) => offset - Math.round(offset / size) * size;
export const nearest = (point: readonly number[], center: readonly number[]): number[] => [center[0] + wrap(point[0] - center[0]), point[1]];

export const placed = (point: readonly number[]): boolean => point.length >= 2 && Number.isFinite(point[0]) && Number.isFinite(point[1]);

export const landMiddle: readonly number[] = [418.7, 314.1];

export interface MapRest {
  exits?: readonly (readonly number[])[];
  last?: readonly number[] | null;
  regions?: readonly (readonly number[])[];
}

export function standing(carrying: boolean, exit: readonly number[], local: readonly number[], exits: readonly (readonly number[])[] = []): readonly number[] | null {
  if (carrying) {
    if (placed(exit)) return exit;
    const other = exits.find(placed);
    if (other) return other;
  }
  return placed(local) ? local : null;
}

export function mapFocus(carrying: boolean, exit: readonly number[], local: readonly number[], rest: MapRest = {}): readonly number[] {
  return standing(carrying, exit, local, rest.exits) ?? (rest.last && placed(rest.last) ? rest.last : null)
    ?? (rest.regions ?? []).find(placed) ?? landMiddle;
}

export interface Box { left: number; top: number; right: number; bottom: number }
export interface Dot { x: number; y: number; radius: number }
export interface Tag { dot: number; width: number; height: number }

const sides = [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]] as const;

function beside(dot: Dot, tag: Tag, side: readonly [number, number], gap: number): Box {
  const corner = side[0] !== 0 && side[1] !== 0 ? gap * 0.75 : gap;
  const left = side[0] > 0 ? dot.x + corner : side[0] < 0 ? dot.x - corner - tag.width : dot.x - tag.width / 2;
  const top = side[1] > 0 ? dot.y + corner : side[1] < 0 ? dot.y - corner - tag.height : dot.y - tag.height / 2;
  return { left, top, right: left + tag.width, bottom: top + tag.height };
}

const covers = (box: Box, dot: Dot) => {
  const dx = Math.max(box.left - dot.x, 0, dot.x - box.right);
  const dy = Math.max(box.top - dot.y, 0, dot.y - box.bottom);
  return dx * dx + dy * dy < dot.radius * dot.radius;
};
const meets = (a: Box, b: Box, spacing: number) =>
  a.left < b.right + spacing && b.left < a.right + spacing && a.top < b.bottom + spacing && b.top < a.bottom + spacing;
const inside = (box: Box, room: Box) => box.left >= room.left && box.right <= room.right && box.top >= room.top && box.bottom <= room.bottom;

export function placeTags(tags: readonly Tag[], dots: readonly Dot[], room: Box, gap = 11, spacing = 2): (Box | null)[] {
  const taken: Box[] = [];
  return tags.map(tag => {
    const own = dots[tag.dot];
    if (!own) return null;
    for (const side of sides) {
      const box = beside(own, tag, side, gap);
      if (!inside(box, room) || taken.some(other => meets(box, other, spacing))
        || dots.some((dot, index) => index !== tag.dot && covers(box, dot))) continue;
      taken.push(box);
      return box;
    }
    return null;
  });
}

export interface Fit { center: readonly number[]; scale: number }
export interface FitOptions { zoom: number; floor: number; pad: { x: number; y: number }; wrap?: number }

export function gathered(points: readonly (readonly number[])[], wrap: number): number[][] {
  const xs = points.map(point => ((point[0] % wrap) + wrap) % wrap);
  const sorted = [...xs].sort((a, b) => a - b);
  let gap = sorted[0] + wrap - sorted[sorted.length - 1], start = sorted[0];
  for (let index = 1; index < sorted.length; index++) {
    if (sorted[index] - sorted[index - 1] > gap) { gap = sorted[index] - sorted[index - 1]; start = sorted[index]; }
  }
  const spots = points.map((point, index) => [xs[index] < start ? xs[index] + wrap : xs[index], point[1]]);
  const shift = points.length ? points[0][0] - spots[0][0] : 0;
  return spots.map(spot => [spot[0] + shift, spot[1]]);
}

const spanOf = (points: readonly (readonly number[])[]): Box => ({
  left: Math.min(...points.map(point => point[0])), right: Math.max(...points.map(point => point[0])),
  top: Math.min(...points.map(point => point[1])), bottom: Math.max(...points.map(point => point[1])),
});

export function fitExits(points: readonly (readonly number[])[], size: { width: number; height: number }, options: FitOptions): Fit {
  const spots = options.wrap ? gathered(points, options.wrap) : points.map(point => [...point]);
  if (!spots.length) return { center: [], scale: 1 };
  const room = { width: size.width - 2 * options.pad.x, height: size.height - 2 * options.pad.y };
  const ratio = (free: number, span: number) => span > 0 ? free / (span * options.zoom) : Infinity;
  const scaleOf = (box: Box) => Math.min(1, ratio(room.width, box.right - box.left), ratio(room.height, box.bottom - box.top));
  let chosen: readonly (readonly number[])[] = spots;
  if (!(scaleOf(spanOf(spots)) >= options.floor)) {
    const first = spots[0];
    const across = room.width / (options.zoom * options.floor), down = room.height / (options.zoom * options.floor);
    chosen = [first];
    for (const left of spots) for (const top of spots) {
      const within = (point: readonly number[]) => point[0] >= left[0] && point[0] <= left[0] + across && point[1] >= top[1] && point[1] <= top[1] + down;
      if (!within(first)) continue;
      const inside = spots.filter(within);
      if (inside.length > chosen.length) chosen = inside;
    }
  }
  const box = spanOf(chosen);
  return { center: [(box.left + box.right) / 2, (box.top + box.bottom) / 2], scale: Math.max(options.floor, Math.min(1, scaleOf(box))) };
}
