import { platform, reservedRegions, safeArea, windowSize } from "nsh";

// Where content goes across a window (D185), for the phone kit and the homes that draw their own map: inside the
// safe area, each side its own (a vertical system bar sits on one side only, a notch on one side of a phone turned),
// on one side of a fold, and within the reading width.

/** The widest a page's rows run (D62): the reading column of a tablet, and of a phone turned or unfolded. */
export const readableWidth = 720;
/** The part of `start`–`end` (window points, across) that content keeps to where the display folds across it (an
 * iPhone Duo half open, D185): the larger side of the fold, so nothing that matters sits on it. A fold along the
 * width (the device turned) leaves it whole: content scrolls across that. */
export function besideFolds(start: number, end: number) {
  for (const region of reservedRegions()) {
    const { origin, size } = region.bounds;
    if (region.kind !== "division" || size.width >= size.height) continue;
    const from = origin.x, to = origin.x + size.width;
    if (to <= start || from >= end) continue;
    if (from - start >= end - to) end = from; else start = to;
  }
  return { start, end };
}
/** iPhone Duo's rail (D182): as wide as the vertical tab list; it sits in the system's vertical bar, centred across it. */
export const railWidth = 68;

/** iOS's vertical bar (iPhone Duo, D182): the Dynamic Island, the status bar and the app's navigation (the system puts
 * its own tab bar there, at the bottom; Apple, "Designing for iPhone Duo"), given to the app as one side's safe area.
 * The app's rail goes in it too, under the system's items. Its side and width are read from the safe area, each side
 * its own, never from the device, the orientation or the size: with nothing along the top, the side whose inset is
 * the only one holds it (a phone on its side has the notch's inset on both). NSH has no `verticalBarEdge` to ask
 * instead. Android has none. */
export function verticalBar(): { side: "left" | "right"; inset: number } | null {
  if (platform.os !== "ios") return null;
  const safe = safeArea();
  if (safe.top > 0 || (safe.left > 0) === (safe.right > 0)) return null;
  return safe.right > 0 ? { side: "right", inset: safe.right } : { side: "left", inset: safe.left };
}
/** How far content keeps from each side of the window: the safe area, each side its own (the rail is in the vertical
 * bar, outside it). */
export function contentEdges() {
  const safe = safeArea();
  return { left: safe.left, right: safe.right };
}
/** What a page's content keeps to across the window: `contentEdges`, beside a fold. */
export function contentSpan() {
  const edges = contentEdges();
  return besideFolds(edges.left, windowSize().width - edges.right);
}
/** The reading column, centred in the content span. */
export function readableSpan() {
  const { start, end } = contentSpan();
  const room = Math.max(0, (end - start - readableWidth) / 2);
  return { start: start + room, end: end - room };
}

/** Where the first row starts (D182): the home's status and its top-right button, a page's title row. 8 pt under the
 * safe area, and never higher than 24 pt, so with nothing along the top (iPhone Duo, a phone on its side) it stays clear
 * of the display's rounded corners. */
export const firstRow = () => Math.max(safeArea().top + 8, 24);
