import { AnimatedValue, effect, LayoutAnimation, platform, reduceMotion, untracked } from "nsh";
import { Haptics } from "nsh/mobile";

const touch = platform.os === "ios" || platform.os === "android";

export const feel = {
  select: () => { if (touch) Haptics.selection(); },
  tap: (style: "light" | "medium" | "heavy" | "soft" | "rigid" = "light") => { if (touch) Haptics.impact(style); },
  done: (kind: "success" | "warning" | "error" = "success") => { if (touch) Haptics.notification(kind); },
};

const spring = (response: number, ratio: number) => ({ stiffness: (2 * Math.PI / response) ** 2, damping: 4 * Math.PI * ratio / response });
export const springs = {
  smooth: spring(0.5, 1),
  snappy: spring(0.5, 0.85),
  release: spring(0.35, 1),
};

export function glide(value: AnimatedValue, to: number, kind: keyof typeof springs = "smooth", velocity = 0): Promise<{ finished: boolean }> {
  if (reduceMotion()) { value.set(to); return Promise.resolve({ finished: true }); }
  return value.spring(to, { ...springs[kind], velocity });
}

const unfolding = {
  duration: 350,
  create: { type: "easeInEaseOut", property: "opacity", duration: 250 },
  update: { type: "spring", ...springs.smooth },
  delete: { type: "easeInEaseOut", property: "opacity", duration: 200 },
} as const;

const popping = { duration: 350, create: { type: "spring", property: "scaleXY", ...springs.snappy },
  delete: { type: "easeInEaseOut", property: "opacity", duration: 200 } } as const;
export function pop() { if (!reduceMotion()) LayoutAnimation.configureNext(popping); }

export function unfold() {
  if (!reduceMotion()) LayoutAnimation.configureNext(unfolding);
}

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
