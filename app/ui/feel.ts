import { platform } from "nsh";
import { Haptics } from "nsh/mobile";

// What a touch feels like (D67), on the phones only: the system's own haptics, as iOS and Android
// apps play them. A choice changing is a selection tick; a press that starts or ends something is an
// impact; a task that ended says how.
const touch = platform.os === "ios" || platform.os === "android";

export const feel = {
  /** A choice changed: a segment, a picker's option, a subscription, plan or node, a row's new place. */
  select: () => { if (touch) Haptics.selection(); },
  /** Something began or landed: connecting, a row picked up or dropped. */
  tap: (style: "light" | "medium" | "heavy" | "soft" | "rigid" = "light") => { if (touch) Haptics.impact(style); },
  /** A task ended: connected (success), failed (error), refreshed. */
  done: (kind: "success" | "warning" | "error" = "success") => { if (touch) Haptics.notification(kind); },
};
