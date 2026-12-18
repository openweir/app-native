import { AnimatedValue, effect, LayoutAnimation, platform, reduceMotion, untracked } from "nsh";
import { Haptics } from "nsh/mobile";

const touch = platform.os === "ios" || platform.os === "android";

export const feel = {
  select: () => { if (touch) Haptics.selection(); },
  tap: (style: "light" | "medium" | "heavy" | "soft" | "rigid" = "light") => { if (touch) Haptics.impact(style); },
  done: (kind: "success" | "warning" | "error" = "success") => { if (touch) Haptics.notification(kind); },
};

/** iOS's springs (SwiftUI's presets) as springs of mass 1: stiffness (2π / response)², damping 4π · ratio / response. */
const spring = (response: number, ratio: number) => ({ stiffness: (2 * Math.PI / response) ** 2, damping: 4 * Math.PI * ratio / response });
export const springs = {
  /** `.smooth`: a list opening, a chevron turning, the map coming home. */
  smooth: spring(0.5, 1),
  /** `.snappy`: a toast arriving. */
  snappy: spring(0.5, 0.85),
  /** A row settling where the finger that let it go sends it. */
  release: spring(0.35, 1),
};

/** Springs `value` to `to`, from the finger's `velocity`; at once when the user asks for less motion. */
export function glide(value: AnimatedValue, to: number, kind: keyof typeof springs = "smooth", velocity = 0): Promise<{ finished: boolean }> {
  if (reduceMotion()) { value.set(to); return Promise.resolve({ finished: true }); }
  return value.spring(to, { ...springs[kind], velocity });
}

/** How a list opens and closes in place, as an iOS list: rows that move or resize spring there without overshooting, rows that come or go fade. */
const unfolding = {
  duration: 350,
  create: { type: "easeInEaseOut", property: "opacity", duration: 250 },
  update: { type: "spring", ...springs.smooth },
  delete: { type: "easeInEaseOut", property: "opacity", duration: 200 },
} as const;

const popping = { duration: 350, create: { type: "spring", property: "scaleXY", ...springs.snappy },
  delete: { type: "easeInEaseOut", property: "opacity", duration: 200 } } as const;
/** How a toast comes and goes: it springs up from a little smaller, and fades away. */
export function pop() { if (!reduceMotion()) LayoutAnimation.configureNext(popping); }

export function unfold() {
  if (!reduceMotion()) LayoutAnimation.configureNext(unfolding);
}

/** An opacity that fades in again whenever `key()` changes: text changed in place cross-fades, as on iOS. */
export function refreshed(key: () => unknown): AnimatedValue {
  const opacity = new AnimatedValue(1);
  let last = untracked(key);
  effect(() => {
    const now = key();
    if (now === last) return;
    last = now;
    opacity.set(0);
    void opacity.timing(1, { duration: 200 });
  });
  return opacity;
}
