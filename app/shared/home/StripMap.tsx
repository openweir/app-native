import { type AnimatedNode, type AnimatedValue, Canvas, Path2D, token } from "nsh";
import { regions, type Region } from "../fixtures/home";
import { land } from "../fixtures/land";
import { zh } from "../zh";

// The phone home's map, edge to edge behind everything (the boards' strip, extended so the top
// of the screen is map under a status tint rather than a flat block of colour). The anchor
// region's exit sits 53.8 pt from the right edge and 58.5 pt below `origin`, where the boards'
// strip begins; the rest of the world follows at the boards' scale.
export const strip = { height: 360, zoom: 2.65, right: 53.8, y: 58.5 };

// The world repeats in every direction: 960 units is one turn of the globe in the land data, and
// 740 its height with a gap, so a drag never reaches an edge.
const world = { width: 960, height: 740 };
export const tile = { width: world.width * strip.zoom, height: world.height * strip.zoom };

/** The same picture with the offset folded into the central tile. */
export function wrap(offset: number, size: number) {
  return offset - Math.round(offset / size) * size;
}

export function project(region: Region, anchor: Region, width: number) {
  return {
    x: width - strip.right + (region.point[0] - anchor.point[0]) * strip.zoom,
    y: strip.y + (region.point[1] - anchor.point[1]) * strip.zoom,
  };
}

const shapes = land.map(data => new Path2D(data));

export function StripMap(props: {
  origin: number; anchor: Region; lit: Region[]; tone: string;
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
      context.translate(size.width / 2, size.height / 2);
      context.scale(props.scale, props.scale);
      context.translate(-size.width / 2, -size.height / 2);
      context.translate(size.width - strip.right - anchor.point[0] * zoom, props.origin + strip.y - anchor.point[1] * zoom);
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
        for (const region of regions) {
          if (lit.includes(region)) continue;
          dot(region, 4, token("node-dot"), token("node-ring"));
        }
        for (const region of lit) {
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
