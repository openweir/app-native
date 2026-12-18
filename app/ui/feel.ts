import { LayoutAnimation, platform, reduceMotion } from "nsh";
import { Haptics } from "nsh/mobile";

const touch = platform.os === "ios" || platform.os === "android";

export const feel = {
  select: () => { if (touch) Haptics.selection(); },
  tap: (style: "light" | "medium" | "heavy" | "soft" | "rigid" = "light") => { if (touch) Haptics.impact(style); },
  done: (kind: "success" | "warning" | "error" = "success") => { if (touch) Haptics.notification(kind); },
};

/** How a list opens and closes in place: rows that move or resize spring there, rows that come or go fade. */
const unfolding = {
  duration: 280,
  create: { type: "easeInEaseOut", property: "opacity", duration: 200 },
  update: { type: "spring", springDamping: 0.9 },
  delete: { type: "easeInEaseOut", property: "opacity", duration: 140 },
} as const;

/** Animates the layout the next update makes as a list unfolding or folding; still with reduced motion. */
const popping = { duration: 260, create: { type: "spring", springDamping: 0.78, property: "scaleXY" },
  delete: { type: "easeInEaseOut", property: "opacity", duration: 180 } } as const;
/** How a toast comes and goes: it springs up from a little smaller, and fades away. */
export function pop() { if (!reduceMotion()) LayoutAnimation.configureNext(popping); }

export function unfold() {
  if (!reduceMotion()) LayoutAnimation.configureNext(unfolding);
}
