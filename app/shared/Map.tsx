import { AnimatedValue, Canvas, cleanup, Path2D, reduceMotion, token } from "nsh";
import type { Skin } from "../ui/skin";
import { regions } from "./fixtures/home";
import { land } from "./fixtures/land";
import type { HomeState } from "./state";
import { zh } from "./zh";

export function ExitMap(props: { home: HomeState; skin: Skin; tone: string }) {
  const skin = props.skin;
  const shapes = land.map(data => new Path2D(data));
  const horizontal = new AnimatedValue(0);
  const vertical = new AnimatedValue(0);
  let timer: ReturnType<typeof setTimeout>;
  cleanup(() => clearTimeout(timer));
  function recenter() {
    timer = setTimeout(() => {
      const duration = reduceMotion() ? 0 : 250;
      horizontal.timing(0, { duration });
      vertical.timing(0, { duration });
    }, 5000);
  }
  return <Canvas class="absolute inset-0 bg-sea" accessibilityLabel={zh.map}
    pan={{ x: horizontal, y: vertical }} onPanStart={() => clearTimeout(timer)} onPanEnd={recenter}
    draw={(context, size) => {
      const selected = props.home.node().region;
      const zoom = skin.mapZoom;
      const active = props.home.phase() === "on" && props.home.mode() !== "direct";
      const exitX = skin.mobile ? size.width * 0.84 : size.width / 2 - (skin.rail ? 30 : 0);
      const exitY = skin.mobile ? Math.min(218, size.height * 0.35) : size.height * (skin.rail ? 0.43 : 0.45);
      context.save();
      context.translate(horizontal, vertical);
      context.translate(exitX - selected.point[0] * zoom, exitY - selected.point[1] * zoom);
      context.scale(zoom, zoom);
      const base = token("land");
      const highlight = token("exit-land");
      context.strokeStyle = token("boundary");
      context.lineWidth = 0.8 / zoom;
      for (let index = 0; index < shapes.length; index++) {
        context.fillStyle = active && index === selected.landIndex ? highlight : base;
        context.fill(shapes[index]);
        context.stroke(shapes[index]);
      }
      for (const region of regions) {
        function dot(radius: number, color: string) {
          context.beginPath();
          context.arc(region.point[0], region.point[1], radius / zoom, 0, Math.PI * 2);
          context.fillStyle = color;
          context.fill();
        }
        if (active && selected === region) {
          if (region.landIndex === null) dot(10, highlight);
          dot(14, props.tone + "30");
          dot(6.5, token("primary-foreground"));
          dot(4.5, props.tone);
        } else dot(4, token("node-dot"));
      }
      context.restore();
      if (skin.mobile) {
        const sea = token("sea").slice(0, 7);
        const fade = context.createLinearGradient(0, exitY - 98, 0, exitY + 282);
        fade.addColorStop(0, sea);
        fade.addColorStop(0.14, sea + "00");
        fade.addColorStop(0.72, sea + "00");
        fade.addColorStop(1, sea);
        context.fillStyle = fade;
        context.fillRect(0, 0, size.width, size.height);
      }
      const glow = context.createLinearGradient(0, 0, 0, skin.band);
      glow.addColorStop(0, props.tone + (skin.band === 300 ? "47" : "42"));
      glow.addColorStop(1, props.tone + "00");
      context.fillStyle = glow;
      context.fillRect(0, 0, size.width, skin.band);
    }} />;
}
