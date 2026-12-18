import { AnimatedValue, Canvas, cleanup, computed, effect, Path2D, reduceMotion, signal, token, type AnimatedNode } from "nsh";
import { glide } from "../ui/feel";
import type { Skin } from "../ui/skin";
import type { Region } from "./fixtures/home";
import { fitExits, mapFocus, placed, placeTags, standing, type Box, type Dot, type Fit } from "./geo";
import { land } from "./fixtures/land";
import { nodeLabel } from "./home/label";
import { knownPlace, localPoint } from "./state/place";
import type { HomeState } from "./state";
import { say, spoken } from "./strings/feedback";
import { zh } from "./zh";

export interface MapRoom { left: number; top: number; right: number; bottom: number }

let parsedLand: Path2D[] | undefined;
const landShapes = () => parsedLand ??= land.map(data => new Path2D(data));

export const latencyTone = (value: number | null) => value === null || value > 300 ? "destructive" : value >= 100 ? "warning" : "success";
export const latencyText = (value: number | null | undefined) => value === undefined ? "" : value === null ? zh.timeout : `${value} ms`;

/** An exit's label: the region when it was chosen as a region, else the node in use there; and that node's latency. */
export function exitTag(home: HomeState, region: Region): { name: string; latency: number | null | undefined } {
  const viaRegion = home.isLive() ? home.regionsChosen().includes(region)
    : home.mode() === "global" ? home.chosenRegion() === region.index : [0, 1, 2, 3].some(group => home.chosenRegion(group) === region.index);
  const used = (home.mode() === "smart" ? home.groupNodes() : [home.node()]).find(server => server.region === region);
  return { name: viaRegion || !used ? region.name : nodeLabel(used.name), latency: used?.latency };
}

/** The current node's exit first, then the other exits. */
export const currentFirst = (exits: readonly Region[], current: Region) =>
  [...exits.filter(region => region === current), ...exits.filter(region => region !== current)];

/** How far a pinch may scale the map while the fingers are down; it springs back to the resting zoom when they lift. */
const PINCH_MIN = 0.6, PINCH_MAX = 4;
/** How far a pinch zooms: as far as the fingers go between the limits, and past them a quarter as far, as iOS Maps resists. */
export const PINCH = { inputRange: [PINCH_MIN / 4, PINCH_MIN, PINCH_MAX, PINCH_MAX * 4], outputRange: [PINCH_MIN * 0.85, PINCH_MIN, PINCH_MAX, PINCH_MAX * 1.75] };
/** The zoom a pinch shows at `factor`. */
export function pinchScale(factor: number) {
  const [a, b, c, d] = PINCH.inputRange, [p, q, r, t] = PINCH.outputRange;
  const at = Math.min(d, Math.max(a, factor));
  return at < b ? p + (at - a) * (q - p) / (b - a) : at > c ? r + (at - c) * (t - r) / (d - c) : at;
}
/** Where a released pinch rests: within the limits. */
export const pinchRest = (factor: number) => Math.min(PINCH_MAX, Math.max(PINCH_MIN, factor));
/** How long the map waits, untouched, before it goes back to framing the exits. */
export const IDLE_MS = 3000;
export const FIT_FLOOR = 0.5;
export const FRAMING_MS = 600;
export const sameFit = (a: Fit, b: Fit) => a.scale === b.scale && a.center[0] === b.center[0] && a.center[1] === b.center[1];

const FADE = 12;
const NAME_MAX = 150;

export function ExitMap(props: { home: HomeState; skin: Skin; tone: string; waiting?: boolean;
  inset?: number; top?: number;
  trailing?: number;
  room?: MapRoom | null }) {
  const skin = props.skin;
  const shapes = landShapes();
  const zoom = skin.mapZoom * 1.4;
  const horizontal = new AnimatedValue(0);
  const vertical = new AnimatedValue(0);
  const pinch = new AnimatedValue(1);
  const fit = new AnimatedValue(1);
  const focusX = new AnimatedValue(0);
  const focusY = new AnimatedValue(0);
  const shift = signal<readonly [number, number]>([0, 0]);
  const canvas = signal({ width: 0, height: 0 });
  let timer: ReturnType<typeof setTimeout>;
  cleanup(() => clearTimeout(timer));
  function recenter() {
    clearTimeout(timer);
    void Promise.all([horizontal.getValue(), vertical.getValue()]).then(([x, y]) => shift.set([x, y]));
    timer = setTimeout(() => {
      shift.set([0, 0]);
      void glide(horizontal, 0);
      void glide(vertical, 0);
      void glide(pinch, 1);
    }, IDLE_MS);
  }
  async function springBack() {
    const factor = await pinch.getValue();
    const kept = pinchRest(factor);
    if (kept !== factor) void glide(pinch, kept);
    recenter();
  }
  const home = props.home;
  let rested: readonly number[] | null = null;
  const carrying = () => (home.phase() === "on" || home.phase() === "connecting") && !home.bypass() && !props.waiting;
  const lit = (): Region[] => {
    if (!carrying() || home.phase() !== "on") return [];
    return currentFirst(home.mode() === "smart" ? home.exits() : [home.node().region], home.node().region).filter(region => placed(region.point));
  };
  const label = () => {
    if (!carrying()) { const place = knownPlace(); return place?.city[0] ? spoken(zh.map, say(place.city)) : zh.map; }
    return lit().map(region => {
      const tag = exitTag(home, region);
      return zh.mapRegion(tag.name, latencyText(tag.latency));
    }).join("；") || zh.map;
  };
  const room = () => props.room && props.room.right > props.room.left && props.room.bottom > props.room.top ? props.room : null;
  const free = (): Box => room() ?? { left: props.inset ?? 0, top: props.top ?? 0, right: canvas().width - (props.trailing ?? 0), bottom: canvas().height };
  const middle = () => {
    const known = room(), inset = props.inset ?? 0, top = props.top ?? 0, size = canvas();
    return known ? { x: (known.left + known.right) / 2, y: (known.top + known.bottom) / 2 }
      : { x: inset + (size.width - inset - (props.trailing ?? 0)) / 2, y: top + Math.max(140, (120 + (size.height - top - 190)) / 2) };
  };
  const view = computed<Fit>(() => {
    const exits = lit();
    const points = exits.map(region => region.point), local = localPoint().point;
    const focus = mapFocus(carrying(), home.node().region.point, local, { exits: points, last: rested, regions: home.regions().map(region => region.point) });
    rested = standing(carrying(), home.node().region.point, local, points) ?? rested;
    if (exits.length < 2) return { center: focus, scale: 1 };
    const area = free();
    const size = room() ? { width: area.right - area.left, height: area.bottom - area.top }
      : { width: area.right - area.left, height: canvas().height - (props.top ?? 0) - 190 };
    return fitExits(points, size, { zoom, floor: FIT_FLOOR, pad: { x: 64, y: 36 } });
  }, { equals: sameFit });
  let framed = false;
  effect(() => {
    const target = view();
    const animate = framed && !reduceMotion();
    framed = true;
    const moves: [AnimatedValue, number][] = [[focusX, target.center[0]], [focusY, target.center[1]], [fit, target.scale]];
    for (const [value, to] of moves) {
      if (animate) void value.timing(to, { duration: FRAMING_MS });
      else value.set(to);
    }
  });
  return <Canvas testID="exit-map" class="absolute inset-0 bg-sea" accessibilityLabel={label()}
    onLayout={({ bounds }) => canvas.set({ width: bounds.size.width, height: bounds.size.height })}
    pan={{ x: horizontal, y: vertical }} onPanStart={() => clearTimeout(timer)} onPanEnd={recenter}
    pinch={{ scale: pinch }} onPinchStart={() => clearTimeout(timer)} onPinchEnd={() => void springBack()}
    draw={(context, size) => {
      const exits = lit();
      const target = view();
      const centre = middle();
      const area = free();
      const scale = fit.mul(pinch.interpolate(PINCH)).mul(zoom);
      const fixed = (length: number) => scale.mul(0).add(length).div(scale);
      const drawn = [...exits, ...home.regions().filter(region => !exits.includes(region) && placed(region.point))];
      context.save();
      context.translate(horizontal, vertical);
      context.translate(centre.x, centre.y);
      context.scale(scale, scale);
      context.translate(focusX.mul(-1), focusY.mul(-1));
      const base = token("land");
      context.strokeStyle = token("boundary");
      context.lineWidth = fixed(0.8);
      for (let index = 0; index < shapes.length; index++) {
        context.fillStyle = base;
        context.fill(shapes[index]);
        context.stroke(shapes[index]);
      }
      function dot(point: readonly number[], radius: number, color: string) {
        context.beginPath();
        context.arc(point[0], point[1], fixed(radius), 0, Math.PI * 2);
        context.fillStyle = color;
        context.fill();
      }
      for (const region of drawn.slice(exits.length)) dot(region.point, 3.5, token("node-dot"));
      for (const region of exits) {
        dot(region.point, 14, props.tone + "30");
        dot(region.point, 6.5, token("primary-foreground"));
        dot(region.point, 4.5, props.tone);
      }
      const here = localPoint().point;
      if (!carrying() && placed(here)) {
        dot(here, 12, token("primary") + "30");
        dot(here, 6, token("primary-foreground"));
        dot(here, 4, token("primary"));
      }
      context.restore();
      const [shiftX, shiftY] = shift();
      const resting = zoom * target.scale;
      const dots: Dot[] = drawn.map((region, index) => ({
        x: centre.x + (region.point[0] - target.center[0]) * resting + shiftX,
        y: centre.y + (region.point[1] - target.center[1]) * resting + shiftY,
        radius: index < exits.length ? 7 : 4,
      }));
      const fontSize = skin.header ? 12 : 11, height = skin.header ? 22 : 20, pad = 7;
      const strong = `600 ${fontSize}px system-ui`, plain = `500 ${fontSize}px system-ui`;
      context.fontVariantNumeric = "tabular-nums";
      context.textBaseline = "middle";
      const tags = exits.map(region => {
        const tag = exitTag(home, region);
        context.font = strong;
        let name = tag.name;
        while (name.length > 1 && context.measureText(name).width > NAME_MAX) name = name.slice(0, -2) + "…";
        const nameWidth = context.measureText(name).width;
        const delay = latencyText(tag.latency);
        context.font = plain;
        const dotWidth = delay ? context.measureText(" · ").width : 0;
        const delayWidth = delay ? context.measureText(delay).width : 0;
        return { name, nameWidth, delay, dotWidth, latency: tag.latency ?? null, width: pad * 2 + nameWidth + dotWidth + delayWidth };
      });
      const boxes = placeTags(tags.map((tag, index) => ({ dot: index, width: tag.width, height })), dots, area);
      const fade = (at: AnimatedNode, low: number, high: number) =>
        at.interpolate({ inputRange: [low - FADE, low, high, high + FADE], outputRange: [0, 1, 1, 0] });
      boxes.forEach((box, index) => {
        if (!box) return;
        const tag = tags[index], point = exits[index].point;
        const atX = focusX.mul(-1).add(point[0]).mul(scale).add(centre.x).add(horizontal);
        const atY = focusY.mul(-1).add(point[1]).mul(scale).add(centre.y).add(vertical);
        const left = box.left - dots[index].x, top = box.top - dots[index].y, middle = top + height / 2;
        context.save();
        context.translate(atX, atY);
        context.globalAlpha = fade(atX, area.left - left, area.right - left - tag.width).mul(fade(atY, area.top - top, area.bottom - top - height));
        context.fillStyle = token("card").slice(0, 7) + "E6";
        context.beginPath();
        context.roundRect(left, top, tag.width, height, height / 2);
        context.fill();
        context.font = strong;
        context.fillStyle = token("foreground");
        context.fillText(tag.name, left + pad, middle);
        if (tag.delay) {
          context.font = plain;
          context.fillStyle = token("muted-foreground");
          context.fillText(" · ", left + pad + tag.nameWidth, middle);
          context.fillStyle = token(latencyTone(tag.latency));
          context.fillText(tag.delay, left + pad + tag.nameWidth + tag.dotWidth, middle);
        }
        context.restore();
      });
      const glow = context.createLinearGradient(0, 0, 0, skin.band);
      glow.addColorStop(0, props.tone + (skin.band === 300 ? "47" : "42"));
      glow.addColorStop(1, props.tone + "00");
      context.fillStyle = glow;
      context.fillRect(0, 0, size.width, skin.band);
    }} />;
}
