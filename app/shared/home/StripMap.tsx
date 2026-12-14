import { placed } from "../geo";
import { type AnimatedNode, type AnimatedValue, Canvas, Path2D, token } from "nsh";
import type { Region } from "../fixtures/home";
import { land } from "../fixtures/land";
import { zh } from "../zh";

// The phone home's map, edge to edge behind everything (the boards' strip, extended so the top
// of the screen is map under a status tint rather than a flat block of colour). The node in use's
// region sits at `focus`, the middle of the map the status and the card leave visible (D81); the
// rest of the world follows at the boards' scale.
export const strip = { height: 360, zoom: 2.65, right: 53.8, y: 58.5 };

// The world repeats in every direction: 960 units is one turn of the globe in the land data, and
// 740 its height with a gap, so a drag never reaches an edge.
const world = { width: 960, height: 740 };
export const tile = { width: world.width * strip.zoom, height: world.height * strip.zoom };

/** The same picture with the offset folded into the central tile. */
export function wrap(offset: number, size: number) {
  return offset - Math.round(offset / size) * size;
}

/** Where on screen a region's exit is drawn, with `anchor`'s at `focus`. */
export function project(region: { point: number[] }, anchor: { point: number[] }, focus: { x: number; y: number }) {
  return {
    x: focus.x + (region.point[0] - anchor.point[0]) * strip.zoom,
    y: focus.y + (region.point[1] - anchor.point[1]) * strip.zoom,
  };
}

const shapes = land.map(data => new Path2D(data));

export function StripMap(props: {
  /** The exits there are, drawn as dots (a region with no place on the map is left out). */ regions: Region[];
  /** Where the anchor's exit is drawn: the middle of the visible map. */ focus: { x: number; y: number };
  /** What sits at `focus`: the node's region while connected, the local IP's place otherwise (D81). */
  anchor: { point: number[] }; lit: Region[]; tone: string;
  /** The local IP's place, marked while nothing is connected. */ here?: { point: number[] } | null;
  pan: { x: AnimatedValue; y: AnimatedValue }; onPanStart: () => void; onPanEnd: () => void;
  /** Two fingers zoom the map (D37): `pinch` follows them natively (from 1 in each pinch), `scale` is
   * what is drawn (the zoom kept between pinches times the pinch), about the middle of the view. */
  pinch: AnimatedValue; scale: AnimatedNode; onPinchStart: () => void; onPinchEnd: () => void;
}) {
  return <Canvas class="absolute inset-0" accessibilityLabel={zh.map}
    pan={props.pan} onPanStart={props.onPanStart} onPanEnd={props.onPanEnd}
    pinch={{ scale: props.pinch }} onPinchStart={props.onPinchStart} onPinchEnd={props.onPinchEnd}
    draw={(context, size) => {
      const zoom = strip.zoom;
      const anchor = props.anchor;
      const lit = props.lit;
      // A length that keeps its size on screen while the map zooms (dots, rings, borders).
      const fixed = (length: number) => props.scale.mul(0).add(length / zoom).div(props.scale);
      context.save();
      context.translate(props.pan.x, props.pan.y);
      // A pinch zooms around the node's exit, which stays where it is.
      context.translate(props.focus.x, props.focus.y);
      context.scale(props.scale, props.scale);
      context.translate(-props.focus.x, -props.focus.y);
      context.translate(props.focus.x - anchor.point[0] * zoom, props.focus.y - anchor.point[1] * zoom);
      context.scale(zoom, zoom);
      function drawWorld() {
        // Land is one colour: the exits are the dots and their halos, as small places (Hong Kong,
        // Singapore) have no outline of their own to fill at this scale.
        const base = token("land");
        context.strokeStyle = token("boundary");
        context.lineWidth = fixed(0.8);
        context.lineJoin = "round";
        for (let index = 0; index < shapes.length; index++) {
          context.fillStyle = base;
          context.fill(shapes[index]);
          context.stroke(shapes[index]);
        }
        function dot(region: Region, radius: number, fill: string, stroke?: string, width = 1) {
          context.beginPath();
          context.arc(region.point[0], region.point[1], fixed(radius), 0, Math.PI * 2);
          context.fillStyle = fill;
          context.fill();
          if (stroke) {
            context.strokeStyle = stroke;
            context.lineWidth = fixed(width);
            context.stroke();
          }
        }
        for (const region of props.regions) {
          if (lit.includes(region) || !placed(region.point)) continue;
          dot(region, 4, token("node-dot"), token("node-ring"));
        }
        // Not connected: where the traffic leaves from now, the local IP's place.
        if (props.here) {
          dot(props.here as Region, 12, props.tone + "33");
          dot(props.here as Region, 5, props.tone, token("exit-ring"), 2);
        }
        for (const region of lit) {
          if (!placed(region.point)) continue;
          dot(region, 14, props.tone + "2E");
          dot(region, 5.5, props.tone, token("exit-ring"), 2);
        }
      }
      for (const dy of [-world.height, 0, world.height]) {
        for (const dx of [-world.width, 0, world.width]) {
          context.save();
          context.translate(dx, dy);
          drawWorld();
          context.restore();
        }
      }
      context.restore();
    }} />;
}
