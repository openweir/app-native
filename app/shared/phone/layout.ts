import { cleanup, host, signal } from "nsh";

// Android on every screen (D186): the window, not the device, picks the layout, by Material 3's window size
// classes in dp. The bottom navigation bar in a compact width (< 600) that is not short; the navigation rail from
// 600 wide and in any window under 480 tall (a phone on its side, a phone's half of a split screen). From 840 wide
// two panes: the home's node panel floats over the map at the leading edge (as the iPad's, D185), 规则 / 订阅 /
// 设置 show their own page as a list and what it opens beside it. A fold that runs down the window splits the
// panes; half open with the fold across (tabletop), the map takes the top half and the card the bottom.

/** M3 Expressive's collapsed navigation rail. */
export const railWidth = 96;
/** The list pane beside a detail pane, and the home's node panel. */
export const listWidth = 360;
/** The space between two panes. */
export const paneGap = 24;
/** The room between the floating node panel and what is around it. */
export const panelGap = 12;
/** The widest a detail pane's page runs; past it the pane keeps to its leading side. */
export const detailWidth = 960;

/** Where the screen folds across the window, as the Android host reports it (MainActivity's `posture`): a line
 * down the window (`vertical`, a book) or across it (`horizontal`, tabletop), `at` points from the window's left or
 * top edge; `half` while the device is half open. */
export interface Fold { axis: "vertical" | "horizontal"; at: number; half: boolean }

/** The fold in this window, or none (a phone, a tablet, the device closed, a window clear of the hinge). */
export const fold = signal<Fold | null>(null);

/** Hears the host's posture while the app runs: it sends one whenever the hinge or the window moves, and answers
 * a call with the one now. NSH reports no fold on Android (its `reservedRegions()` is empty there), so the host
 * reads the hinge itself. */
export function followPosture() {
  if (!host.available()) return;
  const take = (data: Fold | null) => fold.set(data && (data.axis === "vertical" || data.axis === "horizontal") ? data : null);
  cleanup(host.on<Fold | null>("posture", take));
  host.call<Fold | null>("posture").then(take).catch(() => {});
}

export interface WindowLayout {
  /** The navigation rail at the leading edge instead of the bottom bar. */ rail: boolean;
  /** Two panes: the home's floating node panel, a tab's list beside its detail. */ panes: boolean;
  /** Where a fold down the window divides the panes, from the window's left edge; else the list's fixed width. */ split: number | null;
  /** Where a fold across the window lies while half open (tabletop): the home puts its card below it. */ tabletop: number | null;
  /** Under 480 tall: the home's card lays its two controls in a row. */ short: boolean;
}

export function windowLayout(width: number, height: number, at: Fold | null): WindowLayout {
  const short = height < 480;
  const rail = width >= 600 || short;
  const down = at?.axis === "vertical" ? at : null;
  // A fold down the window that leaves room either side splits it in two, the panes one each side: a book
  // posture (half open) from a medium width, a flat unfolded screen once it is expanded anyway.
  const lead = rail ? railWidth : 0;
  const splits = !!down && down.at - lead >= 280 && width - down.at >= 300;
  const panes = width >= 840 || (splits && !!down?.half && width >= 600);
  const across = at?.axis === "horizontal" && at.half && at.at > 200 && height - at.at > 200 ? at.at : null;
  return { rail, panes, split: panes && splits ? down!.at : null, tabletop: across, short };
}
