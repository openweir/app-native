import { AnimatedValue, Canvas, cleanup, Path2D, reduceMotion, token } from "nsh";
import type { Skin } from "../ui/skin";
import type { Region } from "./fixtures/home";
import { mapFocus, placed, standing } from "./geo";
import { land } from "./fixtures/land";
import { knownPlace, localPoint } from "./state/place";
import type { HomeState } from "./state";
import { say, spoken } from "./strings/feedback";
import { zh } from "./zh";

// The desktop home's map (D81, D122): connected, the exit in use sits in the middle of the map between
// the status and the card, every exit Smart mode routes through lit and named (D20); not connected, the
// local IP's place is the middle, marked with a dot. It can be dragged; it slides back 5 s after. It draws
// the home's regions (the business layer's, or the samples') that have a place, and centres on the exit
// only when that has one: a region without a place would hand NaN to the platform's graphics.
/** What shows of the map between the window's sidebar and title bar, the node panel, the status and the card, in
 * the map's own points (it lies under the whole window): the exit centres in it (D81, D170). */
export interface MapRoom { left: number; top: number; right: number; bottom: number }

let parsedLand: Path2D[] | undefined;
const landShapes = () => parsedLand ??= land.map(data => new Path2D(data));

export function ExitMap(props: { home: HomeState; skin: Skin; tone: string; waiting?: boolean;
  /** How far the window's sidebar and title bar and the node panel reach over the map from its leading edge and top (D170). */
  inset?: number; top?: number;
  /** How far what floats over the map reaches from its trailing edge (a vertical system bar, D185). */ trailing?: number;
  /** What the home measured it leaves of the map; until it has, the middle is reckoned from `inset`, `top` and `trailing`. */ room?: MapRoom | null }) {
  const skin = props.skin;
  const shapes = landShapes();
  const horizontal = new AnimatedValue(0);
  const vertical = new AnimatedValue(0);
  let timer: ReturnType<typeof setTimeout>;
  cleanup(() => clearTimeout(timer));
  function recenter() {
    timer = setTimeout(() => {
      const duration = reduceMotion() ? 0 : 700;
      horizontal.timing(0, { duration });
      vertical.timing(0, { duration });
    }, 5000);
  }
  const home = props.home;
  /** Where the map last centred, for it to stay put while nothing it could centre on has a place. */
  let rested: readonly number[] | null = null;
  const carrying = () => (home.phase() === "on" || home.phase() === "connecting") && !home.bypass() && !props.waiting;
  const lit = (): Region[] => (!carrying() || home.phase() !== "on" ? [] : home.mode() === "smart" ? home.exits() : [home.node().region])
    .filter(region => placed(region.point));
  const count = (region: Region) => home.nodes().filter(server => server.region === region).length;
  const label = () => {
    if (!carrying()) { const place = knownPlace(); return place?.city[0] ? spoken(zh.map, say(place.city)) : zh.map; }
    return lit().map(region => zh.mapRegion(region.name, count(region))).join("；") || zh.map;
  };
  return <Canvas class="absolute inset-0 bg-sea" accessibilityLabel={label()}
    pan={{ x: horizontal, y: vertical }} onPanStart={() => clearTimeout(timer)} onPanEnd={recenter}
    draw={(context, size) => {
      const zoom = skin.mapZoom * 1.4;
      const exits = lit();
      // The exit in use, else another, the local IP's place or where the map was: never a sample place (geo.ts).
      const others = exits.map(region => region.point), local = localPoint().point;
      const focus = mapFocus(carrying(), home.node().region.point, local, { exits: others, last: rested, regions: home.regions().map(region => region.point) });
      rested = standing(carrying(), home.node().region.point, local, others) ?? rested;
      // The middle of what the panel beside, the status above and the card below leave of the map.
      const inset = props.inset ?? 0;
      const top = props.top ?? 0;
      const room = props.room && props.room.right > props.room.left && props.room.bottom > props.room.top ? props.room : null;
      const centerX = room ? (room.left + room.right) / 2 : inset + (size.width - inset - (props.trailing ?? 0)) / 2;
      const centerY = room ? (room.top + room.bottom) / 2 : top + Math.max(140, (120 + (size.height - top - 190)) / 2);
      context.save();
      context.translate(horizontal, vertical);
      context.save();
      context.translate(centerX - focus[0] * zoom, centerY - focus[1] * zoom);
      context.scale(zoom, zoom);
      const base = token("land");
      context.strokeStyle = token("boundary");
      context.lineWidth = 0.8 / zoom;
      // Land keeps one color: small places have no outline to fill, so exits are marked by their dots (D36).
      for (let index = 0; index < shapes.length; index++) {
        context.fillStyle = base;
        context.fill(shapes[index]);
        context.stroke(shapes[index]);
      }
      function dot(point: readonly number[], radius: number, color: string) {
        context.beginPath();
        context.arc(point[0], point[1], radius / zoom, 0, Math.PI * 2);
        context.fillStyle = color;
        context.fill();
      }
      for (const region of home.regions()) {
        if (!placed(region.point)) continue;
        if (exits.includes(region)) {
          dot(region.point, 14, props.tone + "30");
          dot(region.point, 6.5, token("primary-foreground"));
          dot(region.point, 4.5, props.tone);
        } else dot(region.point, 3.5, token("node-dot"));
      }
      // Not carrying traffic: the local IP's place is marked, once it is known (the centre may be somewhere else then).
      const here = localPoint().point;
      if (!carrying() && placed(here)) {
        dot(here, 12, token("primary") + "30");
        dot(here, 6, token("primary-foreground"));
        dot(here, 4, token("primary"));
      }
      context.restore();
      // Each lit exit named beside its dot: the region and its node count; one near the right edge on its left.
      context.font = `600 ${skin.header ? 13 : 12}px system-ui`;
      for (const region of exits) {
        const x = centerX + (region.point[0] - focus[0]) * zoom;
        const y = centerY + (region.point[1] - focus[1]) * zoom;
        // An exit used as a region reads with its node count; one used through a fixed node names that node (D40).
        const viaRegion = home.isLive() ? home.regionsChosen().includes(region)
          : home.mode() === "global" ? home.chosenRegion() === region.index : [0, 1, 2, 3].some(group => home.chosenRegion(group) === region.index);
        const fixed = (home.mode() === "smart" ? home.groupNodes() : [home.node()]).find(server => server.region === region);
        const text = viaRegion || !fixed ? `${region.name} · ${zh.count(count(region))}` : fixed.name;
        const width = context.measureText(text).width + 16;
        const left = x + width + 18 > size.width ? x - width - 14 : x + 14;
        context.fillStyle = token("card").slice(0, 7) + "E6";
        context.beginPath();
        context.roundRect(left, y - 12, width, 24, 12);
        context.fill();
        context.fillStyle = token("foreground");
        context.fillText(text, left + 8, y + 4.5);
      }
      context.restore();
      const glow = context.createLinearGradient(0, 0, 0, skin.band);
      glow.addColorStop(0, props.tone + (skin.band === 300 ? "47" : "42"));
      glow.addColorStop(1, props.tone + "00");
      context.fillStyle = glow;
      context.fillRect(0, 0, size.width, skin.band);
    }} />;
}
