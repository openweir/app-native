import { AnimatedValue, Canvas, cleanup, Path2D, reduceMotion, token } from "nsh";
import type { Skin } from "../ui/skin";
import { nodes, regions, type Region } from "./fixtures/home";
import { land } from "./fixtures/land";
import { localPlace, localPoint } from "./state/place";
import type { HomeState } from "./state";
import { zh } from "./zh";

// The desktop home's map (D81, D122): connected, the exit in use sits in the middle of the map between
// the status and the card, every exit Smart mode routes through lit and named (D20); not connected, the
// local IP's place is the middle, marked with a dot. It can be dragged; it slides back 5 s after.
export function ExitMap(props: { home: HomeState; skin: Skin; tone: string; waiting?: boolean;
  /** How far the window's sidebar and title bar and the node panel reach over the map from its leading edge and top (D170). */
  inset?: number; top?: number }) {
  const skin = props.skin;
  const shapes = land.map(data => new Path2D(data));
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
  const carrying = () => (home.phase() === "on" || home.phase() === "connecting") && !home.bypass() && !props.waiting;
  const lit = (): Region[] => !carrying() || home.phase() !== "on" ? [] : home.mode() === "smart" ? home.exits() : [home.node().region];
  const label = () => {
    if (!carrying()) return `${zh.map}，${localPlace().city[0]}`;
    return lit().map(region => zh.mapRegion(region.name, nodes.filter(server => server.region === region).length)).join("；") || zh.map;
  };
  return <Canvas class="absolute inset-0 bg-sea" accessibilityLabel={label()}
    pan={{ x: horizontal, y: vertical }} onPanStart={() => clearTimeout(timer)} onPanEnd={recenter}
    draw={(context, size) => {
      const zoom = skin.mapZoom * 1.4;
      const exits = lit();
      const focus = carrying() ? home.node().region.point : localPoint().point;
      // The middle of what the status above and the card below leave of the map.
      const inset = props.inset ?? 0;
      const centerX = inset + (size.width - inset) / 2;
      const top = props.top ?? 0;
      const centerY = top + Math.max(140, (120 + (size.height - top - 190)) / 2);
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
      for (const region of regions) {
        if (exits.includes(region)) {
          dot(region.point, 14, props.tone + "30");
          dot(region.point, 6.5, token("primary-foreground"));
          dot(region.point, 4.5, props.tone);
        } else dot(region.point, 3.5, token("node-dot"));
      }
      if (!carrying()) {
        dot(focus, 12, token("primary") + "30");
        dot(focus, 6, token("primary-foreground"));
        dot(focus, 4, token("primary"));
      }
      context.restore();
      // Each lit exit named beside its dot: the region and its node count; one near the right edge on its left.
      context.font = `600 ${skin.header ? 13 : 12}px system-ui`;
      for (const region of exits) {
        const x = centerX + (region.point[0] - focus[0]) * zoom;
        const y = centerY + (region.point[1] - focus[1]) * zoom;
        // An exit used as a region reads with its node count; one used through a fixed node names that node (D40).
        const viaRegion = home.mode() === "global" ? home.chosenRegion() === region.index : [0, 1, 2, 3].some(group => home.chosenRegion(group) === region.index);
        const fixed = (home.mode() === "smart" ? home.groupNodes() : [home.node()]).find(server => server.region === region);
        const text = viaRegion || !fixed ? `${region.name} · ${zh.count(nodes.filter(server => server.region === region).length)}` : fixed.name;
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
