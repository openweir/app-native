import { AnimatedValue, Canvas, cleanup, context, createMotion, effect, nativeComponent, PanResponder, Path2D, platform, reduceMotion, safeArea, Scroll, signal, Text, token, View, windowSize, type ViewStyle } from "nsh";
import { Button, Dialog, Input, Progress, Radio, RadioGroup, Switch, Tab, Tabs, type MenuButtonItem } from "nsh/base";
import type { JSX, ScrollRef, TouchProps } from "nsh/types";
import { say, spoken } from "../shared/strings/feedback";
import { Chip, type ChipTone } from "./Chip";
import { Glyph } from "./Controls";
import { feel } from "./feel";
import { firstRow, readableSpan } from "./span";
export { besideFolds, contentEdges, contentSpan, firstRow, railWidth, readableSpan, readableWidth, verticalBar } from "./span";
import { AssistChip, BackButton, floating, Gap, InBar, LargeTitle, MaterialAction, MaterialBar, MaterialButton, MaterialCell, MaterialDialog, MaterialField, PaneSelection,
  MaterialGroup, MaterialIcon, MaterialIconButton, MaterialMark, MaterialSwitch, MaterialTextBlock, MaterialTextButton, SegmentedButtons, symbols } from "./Material";

// The few words the controls say themselves, [Chinese, English].
const words = { cancel: ["取消", "Cancel"], close: ["关闭", "Close"], done: ["完成", "Done"], back: ["返回", "Back"],
  expand: ["展开", "Expand"], collapse: ["收起", "Collapse"], remove: ["删除", "Delete"],
  show: ["显示", "Show"], hide: ["隐藏", "Hide"] } as const;

// The phone layer of the ui kit (iOS home board, Client-design-base): floating glass surfaces,
// round glass buttons, the mode switch and the card's 50 pt action buttons. Android draws the same
// components in Material 3 Expressive (Material.tsx, D100–D104); iOS's look is the code below.

export { BackButton, InBar } from "./Material";

/** Android: each component below hands its look to its Material 3 counterpart. */
const android = platform.os === "android";
/** A press's feedback: Android's ripple; iOS's tint, which Android leaves out. */
const tint = android ? "" : "active:bg-foreground/5 focus-visible:bg-foreground/5 ";
const ripple = { ripple: {} };
/** A row's separator: a hairline from where its text starts (iOS), or Android's 2 dp gap (D101). */
export function RowDivider(props: { left: number }) {
  return <If when={android} else={<View class="absolute top-0 right-4 h-[0.5px] bg-separator" style={{ left: props.left }} />}><Gap /></If>;
}
/** A disclosure chevron: open or closed. iOS's thin tinted one, or Android's expand icon (24 dp, 2 dp line, on-surface-variant). */
function Disclosure(props: { open: boolean }) {
  return <If when={android} else={<Glyph path={props.open ? glyphs.down : glyphs.forward} size={28} weight={1.2} color={token("accent-foreground")} />}>
    <Glyph path={props.open ? symbols.expandMore : symbols.chevronRight} size={24} weight={2} color={token("muted-foreground")} />
  </If>;
}

export const glyphs = {
  share: "M12 3v12 M8 7l4-4 4 4 M5 12v8h14v-8",
  tcp: "M4 8h15 M15 4l4 4-4 4 M20 16H5 M9 12l-4 4 4 4",
  udp: "M3 12h3 M9 12h3 M15 12h5 M16 8l4 4-4 4",
  mesh: "M4 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M16 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M10 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M8 6h8 M7 7.8l4 8.4 M17 7.8l-4 8.4",
  bell: "M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z M10 20.5a2 2 0 0 0 4 0",
  memory: "M7 7h10v10H7z M10 10h4v4h-4z M9 3v4 M15 3v4 M9 17v4 M15 17v4 M3 9h4 M3 15h4 M17 9h4 M17 15h4",
  layers: "M12 3l9 5-9 5-9-5z M3 12.5l9 5 9-5 M3 17l9 5 9-5",
  cloud: "M29 74C19.6 74 12 66.6 12 57.5C12 49.3 18.1 42.5 26.1 41.2C28.6 30.7 38 23 49.2 23C60.1 23 69.3 30.4 72 40.6C81.2 41.6 88 49.1 88 58C88 66.8 80.8 74 72 74Z",
  down: "M6 9l6 6 6-6",
  forward: "M9 6l6 6-6 6",
  globe: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18 M3 12h18 M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9 M12 3c-2.5 2.7-3.8 5.7-3.8 9s1.3 6.3 3.8 9",
  shieldOn: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z M8.5 12l2.5 2.5 4.5-5",
  shieldOff: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z M9.5 9.5l5 5 M14.5 9.5l-5 5",
  shield: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z",
  power: "M12 3v8 M6.3 6.3a8 8 0 1 0 11.4 0",
  retry: "M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7",
  spinner: "M12 3a9 9 0 1 1-9 9",
  branch: "M6 3v12 M18 9a3 3 0 1 0 0-6a3 3 0 1 0 0 6 M6 21a3 3 0 1 0 0-6a3 3 0 1 0 0 6 M18 9a9 9 0 0 1-9 9",
  direct: "M4 12h14 M13 6l6 6-6 6",
  check: "M5 12.5l4.5 4.5L19 7.5",
  back: "M15 6l-6 6 6 6",
  up: "M6 15l6-6 6 6",
  gauge: "M12 14l4-4 M3.5 17a9 9 0 1 1 17 0",
  search: "M11 18a7 7 0 1 0 0-14a7 7 0 0 0 0 14z M20 20l-4-4",
  bolt: "M13 3L5 13h6l-1 8 8-10h-6z",
  route: "M6 19a2 2 0 1 0 0-4a2 2 0 0 0 0 4z M18 9a2 2 0 1 0 0-4a2 2 0 0 0 0 4z M8 17h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7",
  copy: "M9 9h11v11H9z M5 15H4V4h11v1",
  minus: "M5 12h14",
  plus: "M12 5v14 M5 12h14",
  close: "M6 6l12 12 M18 6L6 18",
  moon: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
  lock: "M6 11h12v9H6z M8 11V8a4 4 0 0 1 8 0v3",
  wifi: "M2 9a15 15 0 0 1 20 0 M5 12.5a10 10 0 0 1 14 0 M8.5 16a5 5 0 0 1 7 0 M12 19.5h.01",
  phone: "M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z M11 18h2",
  info: "M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18z M12 11v5 M12 8h.01",
  upload: "M12 15V4 M8 8l4-4 4 4 M5 14v5h14v-5",
  download: "M12 4v11 M8 11l4 4 4-4 M5 14v5h14v-5",
  cloud24: "M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z",
  bug: "M9 9a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0z M4 13h5 M15 13h5 M5 8l4 2 M19 8l-4 2 M5 18l4-2 M19 18l-4-2",
  refresh: "M4.5 12a7.5 7.5 0 0 1 12.8-5.3L19.5 9 M19.5 4.5V9H15 M19.5 12a7.5 7.5 0 0 1-12.8 5.3L4.5 15 M4.5 19.5V15H9",
  sort: "M7 4v16 M3 8l4-4 4 4 M17 20V4 M13 16l4 4 4-4",
  play: "M7 5l12 7-12 7z",
  pause: "M8 5v14 M16 5v14",
  gear: "M12 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  person: "M12 12a4 4 0 1 0 0-8a4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0",
  key: "M15 9a3 3 0 1 0 0-6a3 3 0 0 0 0 6z M13 8l-9 9v3h3l1-1v-2h2v-2h2l1.5-1.5",
  laptop: "M5 5h14v10H5z M3 19h18",
  logout: "M15 4h4v16h-4 M10 8l-4 4 4 4 M6 12h10",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6",
  grip: "M9 6h.01 M15 6h.01 M9 12h.01 M15 12h.01 M9 18h.01 M15 18h.01",
  pulse: "M3 12h4l3-8 4 16 3-8h4",
  alert: "M12 3l10 18H2z M12 10v4 M12 17h.01",
  pencil: "M4 20h4L19 9l-4-4L4 16z M13 7l4 4",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M12 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6z",
  eyeOff: "M3 3l18 18 M10.6 10.6a2 2 0 0 0 2.8 2.8 M9.9 5.2A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4 M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6",
  external: "M14 4h6v6 M20 4l-9 9 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  file: "M7 3h7l5 5v13H7z M14 3v5h5",
  more: "M6 12h.01 M12 12h.01 M18 12h.01",
  code: "M9 8l-4 4 4 4 M15 8l4 4-4 4",
  paste: "M9 4h6v3H9z M7 5H5v16h14V5h-2",
  scan: "M4 8V4h4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4 M4 12h16",
  qr: "M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h2v2h-2z M18 14h2v2 M14 18h2v2 M18 18h2v2h-2",
  list: "M8 6h12 M8 12h12 M8 18h12 M4 6h.01 M4 12h.01 M4 18h.01",
  apps: "M5 5h4v4H5z M15 5h4v4h-4z M5 15h4v4H5z M15 15h4v4h-4z",
  tiles: "M4 7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v0a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z M4 17a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v0a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z M16 7h.01 M8 17h.01",
};

/** The board's floating material: a translucent tint, a blur and a hairline edge. */
export function glass(radius: number, raised = false): ViewStyle {
  return {
    borderRadius: radius, borderCurve: "continuous", borderWidth: 1,
    backgroundColor: token("glass"), borderColor: token("glass-border"),
    backdropFilter: "blur(24px) saturate(1.6)",
    boxShadow: raised ? `0 12px 32px -8px ${token("shadow-strong")}` : `0 8px 24px 0 ${token("shadow")}`,
  };
}

/** Floating controls (the header's buttons, map labels): the system's Liquid Glass on iOS 26 and
 * later, which draws its own edge, highlight and press response; a blur below that. */
export function liquid(radius: number): ViewStyle {
  if (android) return floating(radius >= 20 ? 28 : radius);
  return { borderRadius: radius, borderCurve: "continuous", glassEffect: "regular", backdropFilter: "blur(24px) saturate(1.6)" };
}

const press = "active:opacity-75 focus-visible:ring-2 focus-visible:ring-ring transition-opacity duration-150 motion-reduce:transition-none";

export function GlassButton(props: { label: string; onPress: () => void; children: JSX.Element; round?: boolean; class?: string; testID?: string }) {
  if (android) return MaterialButton(props);
  return <Button testID={props.testID} accessibilityLabel={props.label} onPress={props.onPress}
    class={`h-11 flex-row items-center justify-center ${props.round ? "w-11" : ""} ${press} ${props.class ?? ""}`}
    style={liquid(22)}>
    {props.children}
  </Button>;
}

/** A pushed page's text action in its bar (导入, 完成): glass like the back button, dimmed while it
 * cannot run, a spinner while it runs. Phones push pages for forms rather than raising sheets (D32). */
export function BarAction(props: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean; testID?: string;
  /** Pressable, but shown faint: what it would keep isn't valid yet. */ dimmed?: boolean }) {
  if (android) return MaterialTextButton(props);
  return <Button testID={props.testID} accessibilityLabel={props.label} onPress={props.onPress} disabled={props.disabled || props.busy}
    class={`h-11 px-4 flex-row items-center justify-center disabled:opacity-40 ${press}`} style={liquid(22)}>
    <If when={props.busy} else={<Text class="text-[17px] font-semibold" classList={{ "text-accent-foreground": !props.dimmed, "text-faint": !!props.dimmed }}>{props.label}</Text>}>
      <Glyph path={glyphs.spinner} size={18} weight={2.4} color={token("accent-foreground")} />
    </If>
  </Button>;
}

/** The mode switch: a tinted track and one raised thumb that slides to the chosen mode without
 * overshooting, as iOS's segmented control does (at once with reduced motion). */
export function ModeSwitch<Value extends string>(props: {
  label: string; options: Record<Value, string>; value: Value; disabled: boolean; choose: (value: Value) => void;
}) {
  if (android) return SegmentedButtons(props);
  const width = signal(0);
  const keys = () => Object.keys(props.options) as Value[];
  const segment = () => (width() - 4) / keys().length;
  const index = () => Math.max(0, keys().indexOf(props.value));
  return <View class="h-9 rounded-full bg-segment transition-opacity duration-200 motion-reduce:transition-none"
    style={{ opacity: props.disabled ? 0.4 : 1 }} onLayout={({ bounds }) => width.set(bounds.size.width)}>
    <If when={width() > 0}>
      <View class="absolute top-0.5 bottom-0.5 left-0.5 rounded-full" style={{
        width: segment(), backgroundColor: token("segment-thumb"),
        boxShadow: `inset 0 0 0 0.5px ${token("segment-edge")}`,
        translate: `${index() * segment()}px 0`,
        transitionProperty: "transform",
        // Critically damped: it glides into place and stops, as iOS's segmented control does, no bounce.
        transitionTimingFunction: "spring(400, 40)",
        transitionDuration: reduceMotion() ? 0 : 320,
      }} />
    </If>
    <RadioGroup axis="horizontal" accessibilityLabel={props.label} class="absolute inset-0 flex-row p-0.5">
      <Each of={keys()}>{value => {
        const on = () => props.value === value();
        return <Radio checked={on()} disabled={props.disabled} accessibilityLabel={props.options[value()]}
          onChange={() => { feel.select(); props.choose(value()); }} class="flex-1 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-ring">
          <Text class="text-foreground text-[14px]" style={{ fontWeight: on() ? "600" : "500" }}>{props.options[value()]}</Text>
        </Radio>;
      }}</Each>
    </RadioGroup>
  </View>;
}

export type ActionVariant = "primary" | "tinted" | "danger";

/** The card's 50 pt action: the primary fill, or the tinted track with plain or destructive text. */
export function CardAction(props: {
  label: string; variant: ActionVariant; onPress: () => void; icon?: string; busy?: boolean; disabled?: boolean;
  trailing?: string; accessibilityLabel?: string; class?: string; testID?: string;
}) {
  if (android) return MaterialAction(props);
  const motion = createMotion();
  effect(() => {
    if (props.busy) motion.play("spin");
    else motion.reset();
  });
  const color = () => props.variant === "primary" ? "primary-foreground" : props.variant === "danger" ? "destructive-label" : "foreground";
  const text = () => ({ primary: "text-primary-foreground", danger: "text-destructive-label", tinted: "text-foreground" })[props.variant];
  return <Button testID={props.testID} accessibilityLabel={props.accessibilityLabel ?? props.label} accessibilityLiveRegion="polite"
    disabled={props.disabled} onPress={props.onPress}
    class={`h-[50px] rounded-full flex-row items-center justify-center gap-1.5 ${press} ${props.class ?? ""}`}
    classList={{ "bg-primary": props.variant === "primary", "bg-segment": props.variant !== "primary" }}>
    <If when={props.busy || props.icon}>
      <View style={props.busy ? motion.style : undefined}>
        <Glyph path={props.busy ? glyphs.spinner : props.icon!} size={18} weight={2.2} color={token(color())} />
      </View>
    </If>
    <Text class={`${text()} text-[17px] font-semibold`}>{props.label}</Text>
    <If when={props.trailing}><Text class={`${text()} text-[17px] font-medium`}>{props.trailing!}</Text></If>
  </Button>;
}

/** Latency as the boards colour it: green under 100 ms, amber to 300, red above or on timeout. */
export function Latency(props: { value: number | null | undefined; timeout: string; measuring?: string; size?: number }) {
  const motion = createMotion();
  effect(() => {
    if (props.measuring) motion.play("spin");
    else motion.reset();
  });
  const tone = () => props.value === null || (props.value ?? 0) > 300 ? "text-destructive" : (props.value ?? 0) >= 100 ? "text-warning" : "text-success";
  return <If when={!props.measuring} else={
    <View class="flex-row items-center gap-1">
      <View style={motion.style}><Glyph path={glyphs.spinner} size={12} weight={2.4} color={token("muted-foreground")} /></View>
      <Text class="text-muted-foreground" style={{ fontSize: props.size ?? 15 }}>{props.measuring!}</Text>
    </View>
  }>
    <If when={props.value !== undefined}>
      <Text class={tone()} style={{ fontSize: props.size ?? 15 }}>{props.value === null ? props.timeout : `${props.value} ms`}</Text>
    </If>
  </If>;
}

/** What a node-list row opens: open, closed, a blank slot in the chevron's place (a header that does not open), or nothing. */
export type RowAccessory = "open" | "closed" | "blank" | "none";

/** The mark in front of a row that can be chosen (D46), as iOS marks choices: one of several shows a
 * check in front of the chosen row and nothing in front of the others (Wi-Fi, Settings); any of
 * several shows the selection circle, empty or filled with a check. Either keeps its column, so
 * titles stay aligned. */
export function RadioMark(props: { checked: boolean; multiple?: boolean; /** The circle's size (22, or an icon's). */ size?: number }) {
  if (android) return MaterialMark(props);
  return <If when={props.multiple} else={
    <View class="size-5 items-center justify-center">
      <If when={props.checked}><Glyph path={glyphs.check} size={18} weight={2.8} color={token("primary")} /></If>
    </View>
  }>
    <View class="rounded-full items-center justify-center border-[1.5px] transition-colors duration-150 motion-reduce:transition-none"
      classList={{ "bg-primary border-primary": props.checked, "border-faint": !props.checked }} style={{ width: props.size ?? 22, height: props.size ?? 22 }}>
      <If when={props.checked}><Glyph path={glyphs.check} size={Math.round((props.size ?? 22) * 0.55)} weight={3} color={token("primary-foreground")} /></If>
    </View>
  </If>;
}

/** A row of the node list. Everything that says what the row is sits on the left, in a fixed order:
 * the disclosure chevron (rows that open), the radio (rows that can be chosen), the flag or icon, then
 * the title with its detail under it; the right holds only values, so they line up down the list. */
export function ListRow(props: {
  title: string; detail?: string; inset: number; header?: boolean; strong?: boolean;
  leading?: JSX.Element; trailing?: JSX.Element; accessory?: RowAccessory; divider?: boolean;
  onPress?: () => void; disabled?: boolean; label?: string; expanded?: boolean; selected?: boolean;
  /** A row that can be chosen: a radio in front, filled while `selected`. */ radio?: boolean;
  /** The chevron opens and closes on its own, while a press on the row chooses it. */ onToggle?: () => void;
  right?: number;
  /** A card's row (D57), as a subscription's nodes: 48 pt, the flag in the card's front column, a 16 pt
   * regular title and 10 pt detail. */ compact?: boolean;
}) {
  const accessory = () => props.accessory ?? "none";
  /** The right padding: 16, or less where the row ends in a button of its own (its hit area pads it). */
  const right = () => props.right ?? 16;
  const slot = () => props.compact ? 30 : 32;
  const textStart = () => props.inset + (accessory() !== "none" ? 22 : 0) + (props.radio ? slot() + 8 : 0) + (props.leading ? slot() + 8 : 0);
  return <Button onPress={() => props.onPress?.()} disabled={props.disabled || !props.onPress}
    accessibilityLabel={props.label ?? spoken(...[props.title, props.detail].filter((part): part is string => !!part))}
    expanded={props.expanded} selected={props.selected} android={ripple}
    class={`${android ? "min-h-14 py-1" : props.compact ? "min-h-12 py-1" : "min-h-12 py-1"} flex-row items-center gap-2 ${tint}transition-colors duration-150 motion-reduce:transition-none ${rowSurface()}`}
    style={{ paddingLeft: props.inset, paddingRight: right() }}>
    {/* Rows at every level share the list's colour (D46); the separator starts where the text does,
        not under the chevron, mark or flag columns. */}
    <If when={props.divider}><RowDivider left={textStart()} /></If>
    <If when={accessory() === "open" || accessory() === "closed" || accessory() === "blank"}>
      <If when={props.onToggle && accessory() !== "blank"} else={
        <View class="w-3.5 items-center">
          <If when={accessory() !== "blank"}>
            <Glyph path={accessory() === "open" ? glyphs.down : glyphs.forward} size={16} weight={2} color={token("faint")} />
          </If>
        </View>
      }>
        <Button accessibilityLabel={props.expanded ? say(words.collapse) : say(words.expand)} expanded={props.expanded} onPress={() => props.onToggle?.()}
          class="w-9 -ml-[11px] -mr-[11px] self-stretch items-center justify-center active:opacity-60">
          <Glyph path={accessory() === "open" ? glyphs.down : glyphs.forward} size={16} weight={2} color={token("faint")} />
        </Button>
      </If>
    </If>
    {/* A radio, then the flag or icon, each in a column as tall as the title and its detail together. */}
    <If when={props.radio}><View class="items-center justify-center" style={{ width: slot() }}><RadioMark checked={!!props.selected} /></View></If>
    <If when={props.leading}><View class="items-center justify-center" style={{ width: slot() }}>{props.leading}</View></If>
    <View class="flex-1 gap-0.5">
      <Text class="text-foreground line-clamp-1"
        style={{ fontSize: props.header || props.compact || android ? 16 : 15, fontWeight: props.header || props.strong ? android ? "500" : "600" : props.leading && !props.compact ? "500" : "400" }}>{props.title}</Text>
      <If when={props.detail}><Text class="text-muted-foreground line-clamp-1" style={{ fontSize: android ? 12 : props.compact ? fine : 11 }}>{props.detail!}</Text></If>
    </View>
    {props.trailing}
  </Button>;
}


/** A titled group of rows on one rounded card, with an optional note under it. */
/** What a group sits on: the page, an opaque sheet (iOS raises its colours a level: rows a step
 * lighter in dark) or a Liquid Glass sheet (rows a translucent fill that follows the glass). */
export const Surface = context<"page" | "sheet" | "glass">("page");

export function Group(props: { title?: string; note?: string; children: JSX.Element; class?: string }) {
  if (android) return MaterialGroup(props);
  // iOS's inset grouped list: the header and footer start where the rows' text does (16pt in).
  const rows = { page: "bg-list", sheet: "bg-list-inset", glass: "bg-glass-fill" }[Surface()];
  // On iOS (26) a group of one row is a capsule, and every other group rounds its corners as a 44 pt
  // row's capsule does (22 pt), so the two read as one shape (D64).
  const height = signal(0);
  const radius = () => platform.os !== "ios" ? 16 : height() > 0 && height() <= 72 ? height() / 2 : 22;
  return <View class={`mx-4 mb-7 ${props.class ?? ""}`}>
    <If when={props.title}><Text class="text-muted-foreground text-[13px] px-4 mb-1.5">{props.title!}</Text></If>
    <View class={`overflow-hidden ${rows}`} style={{ borderRadius: radius() }}
      onLayout={({ bounds }) => height.set(Math.round(bounds.size.height))}>{props.children}</View>
    <If when={props.note}><Text class="text-muted-foreground text-[13px] px-4 mt-1.5">{props.note!}</Text></If>
  </View>;
}

/** A small rounded icon tile: tinted (a system colour behind a white glyph) or plain (a field behind a muted glyph). */
export function IconTile(props: { path: string; tint?: string; size?: number }) {
  if (android) return MaterialIcon(props);
  // iOS Settings' icon: 29pt, a quarter of its size for the corner, a white glyph on a system colour.
  const size = () => props.size ?? 29;
  return <View class="items-center justify-center" style={{ width: size(), height: size(), borderRadius: Math.round(size() * 0.24), backgroundColor: props.tint ?? token("field") }}>
    <Glyph path={props.path} size={size() * 0.62} weight={2} color={props.tint ? token("primary-foreground") : token("muted-foreground")} />
  </View>;
}

export { Chip, type ChipTone };

/** A thin usage bar. */
export function UsageBar(props: { value: number; label: string; class?: string }) {
  return <Progress value={Math.max(0, Math.min(100, props.value))} accessibilityLabel={props.label} class={props.class}
    trackClass="h-1 rounded-full bg-track" indicatorClass="h-1 rounded-full bg-primary" />;
}

/** The system-sized switch in the app's colours. */
/** The system switch where the host registers one (iOS: UISwitch, see the host's `Components.swift`). */
const SystemSwitch = nativeComponent<{ checked?: boolean; disabled?: boolean; label?: string; tint?: string }, { change: { checked: boolean } }>(
  "Switch", { props: ["checked", "disabled", "label", "tint"], events: ["change"] });

/** A setting's on/off control: the platform's own switch on iOS, a drawn one elsewhere. */
export function Toggle(props: { checked: boolean; label: string; onChange: (checked: boolean) => void; disabled?: boolean }) {
  if (android) return MaterialSwitch(props);
  return <If when={platform.os === "ios"} else={
    <Switch checked={props.checked} disabled={props.disabled} accessibilityLabel={props.label}
      onChange={({ checked }) => props.onChange(checked)}
      trackClass="w-[51px] h-[31px] rounded-full bg-segment checked:bg-primary p-0.5 transition-colors duration-200 motion-reduce:transition-none disabled:opacity-40"
      thumbClass="size-[27px] rounded-full bg-white shadow checked:translate-x-5 transition-transform duration-200 motion-reduce:transition-none" />
  }>
    <SystemSwitch checked={props.checked} disabled={!!props.disabled} label={props.label} tint={token("primary")} accessibilityLabel={props.label}
      onChange={({ checked }) => props.onChange(checked)} />
  </If>;
}

/** A row of a settings or form group: an optional tile, a title and its note, then a value, a control or a chevron. */
/** The type scale's smallest step: what a card or a card's row holds, under its title (D55). */
export const fine = 10;

export function Cell(props: {
  title: string; note?: string; value?: string; tile?: JSX.Element; trailing?: JSX.Element; chevron?: boolean; external?: boolean;
  destructive?: boolean; accent?: boolean; divider?: boolean; onPress?: () => void; disabled?: boolean; label?: string;
  /** Where the divider starts, when the leading part is not an icon tile. */ inset?: number; selected?: boolean; testID?: string;
  /** A form's field: its value is what was entered, so it reads in the text colour, as typed values do. */ field?: boolean;
  /** Set as a card's head: a 15 pt title and the smallest note, as the cards below it. */ card?: boolean;
  /** The row's choice mark (a RadioMark): at its end on iOS (D80), at its start on Android (D102). */ mark?: JSX.Element;
}) {
  if (android) return MaterialCell(props);
  // A function, so each branch builds its own: one element moved between the branches loses its text
  // when the branch it left is disposed (an onPress that comes and goes switches the branch).
  const body = () => <>
    <If when={props.divider}><View class="absolute top-0 right-4 h-[0.5px] bg-separator" style={{ left: props.inset ?? (props.tile ? 57 : 16) }} /></If>
    {props.tile}
    <View class="flex-1 gap-0.5 py-2.5">
      <Text classList={{ "text-destructive": !!props.destructive, "text-accent-foreground": !!props.accent,
        "text-foreground": !props.destructive && !props.accent }} style={{ fontSize: props.card ? 15 : 17, fontWeight: props.card ? "600" : "400" }}>{props.title}</Text>
      <If when={props.note}><Text class="text-muted-foreground" style={{ fontSize: props.card ? fine : 13 }}>{props.note!}</Text></If>
    </View>
    <If when={props.value}><Text class="text-[17px] line-clamp-1 shrink" classList={{ "text-foreground": !!props.field, "text-muted-foreground": !props.field }}>{props.value!}</Text></If>
    {props.trailing}
    {props.mark}
    <If when={props.chevron}><Glyph path={glyphs.forward} size={13} weight={2.6} color={token("faint")} /></If>
    <If when={props.external}><Glyph path={glyphs.external} size={14} weight={2.2} color={token("faint")} /></If>
  </>;
  return <If when={props.onPress} else={<View class="min-h-11 flex-row items-center gap-3 pl-4 pr-4">{body()}</View>}>
    <Button testID={props.testID} onPress={() => props.onPress?.()} disabled={props.disabled} accessibilityLabel={props.label ?? props.title} selected={props.selected}
      class="min-h-11 flex-row items-center gap-3 pl-4 pr-4 active:bg-foreground/5 focus-visible:bg-foreground/5 disabled:opacity-40">{body()}</Button>
  </If>;
}


/** A decision that needs a yes, as an iOS bottom sheet: the system sheet at the height of its
 * content, an icon, the question and what it does, any choices, then 取消 and the action side by
 * side. A destructive action is red. The sheet follows its content's height as it changes. */
export function ConfirmSheet(props: {
  open: boolean; title: string; message?: string; icon?: string; tint?: string; confirm: string; cancel?: string;
  destructive?: boolean; busy?: boolean; onClose: () => void; onConfirm: () => void; children?: JSX.Element;
}) {
  if (android) return MaterialDialog(props);
  const height = signal(320);
  return <Dialog open={props.open} presentation="pageSheet" detents={[{ height: height() }]} grabber
    onOpenChange={({ open }) => { if (!open) props.onClose(); }} class="flex-1" accessibilityLabel={props.title}>
    {/* The system sheet is Liquid Glass (iOS 26): the rows and 取消 are translucent fills over it.
        In dark its glass comes out pale, so a tint (clear in light) darkens it; the tint reaches far
        below the content, so a sheet dragged up and stretching stays dark to its bottom edge. */}
    <View class="absolute left-0 right-0 top-0 bg-sheet-tint" style={{ height: height() + 1200, pointerEvents: "none" }} />
    <Surface.Provider value="glass">
    <View class="px-5 pt-7 pb-4 gap-5" onLayout={({ bounds }) => height.set(Math.ceil(bounds.size.height))}>
      <View class="items-center gap-2.5 px-2">
        <If when={props.icon}><IconTile path={props.icon!} size={52} tint={props.tint ?? token(props.destructive ? "destructive" : "primary")} /></If>
        <Text class="text-foreground text-[20px] font-bold text-center" role="header">{props.title}</Text>
        <If when={props.message}><Text class="text-muted-foreground text-[15px] text-center">{props.message!}</Text></If>
      </View>
      {props.children}
      <View class="flex-row gap-3">
        <Button accessibilityLabel={props.cancel ?? say(words.cancel)} onPress={props.onClose}
          class="flex-1 h-[52px] rounded-full bg-field items-center justify-center active:opacity-75 focus-visible:ring-2 focus-visible:ring-ring">
          <Text class="text-foreground text-[17px] font-semibold">{props.cancel ?? say(words.cancel)}</Text>
        </Button>
        <Button accessibilityLabel={props.confirm} disabled={props.busy} onPress={props.onConfirm}
          class="flex-1 h-[52px] rounded-full items-center justify-center flex-row gap-2 active:opacity-75 disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-ring"
          classList={{ "bg-primary": !props.destructive, "bg-destructive": !!props.destructive }}>
          <If when={props.busy}><Glyph path={glyphs.spinner} size={18} weight={2.4} color={token("primary-foreground")} /></If>
          <Text class="text-primary-foreground text-[17px] font-semibold">{props.confirm}</Text>
        </Button>
      </View>
    </View>
    </Surface.Provider>
  </Dialog>;
}


/** A small pill button on a field (从剪贴板粘贴, 扫码). */
export function PillButton(props: { label: string; icon: string; onPress: () => void }) {
  if (android) return AssistChip(props);
  return <Button accessibilityLabel={props.label} onPress={props.onPress}
    class="h-[34px] rounded-full bg-field flex-row items-center gap-1.5 px-3.5 active:opacity-75 focus-visible:ring-2 focus-visible:ring-ring">
    <Glyph path={props.icon} size={15} weight={2.2} color={token("foreground")} />
    <Text class="text-foreground text-[15px] font-semibold">{props.label}</Text>
  </Button>;
}

/** How far a page keeps its header row and its rows from each edge of the page (D185, D182): the system's safe area
 * (a notch or Dynamic Island, iPhone Duo's vertical bar on one side with the rail in it, the status bar) and the first row's margin, and,
 * past the reading width, the room that centres them. Each edge is its
 * own: a vertical bar sits on one side only. The page's background still runs to its edges. The shell provides it;
 * a page that reads none gets the system's safe area, and on iOS the centring too. */
export interface PageInsetsValue { top: () => number; left: () => number; right: () => number }
export const PageInsets = context<PageInsetsValue>({
  // The header row (at `top` + 4) is the first row on iOS (D182): under the safe area by 8, never above 24.
  top: () => android ? safeArea().top : firstRow() - 4,
  // Android lays its pages into panes of their own width (D186): the safe area alone there. The reading column,
  // centred by the window, is for iOS, whose pages span the window.
  left: () => android ? safeArea().left : readableSpan().start,
  right: () => android ? safeArea().right : windowSize().width - readableSpan().end,
});

/** What stays at a page's foot over its rows (a notice), inside the page's insets (D185). */
export function PageFoot(props: { bottom: number; children: JSX.Element }) {
  const insets = PageInsets();
  return <View class="absolute" style={{ bottom: props.bottom, left: insets.left(), right: insets.right() }}>{props.children}</View>;
}

/** One entry of the app's navigation (D182): its title and its icon as 24-unit paths, outlined, and filled while
 * selected (`fill` filled and stroked, with the even-odd rule if set; `stroke` stroked). The shape of Android's rail
 * items (D186), so one model feeds every bar. */
export interface NavItem { title: string; outline: string; selected: { fill?: string; stroke?: string; evenodd?: boolean } }

/** A navigation entry's icon, as the system's tab bar draws its symbols: outlined, filled while selected. */
export function NavGlyph(props: { item: NavItem; selected: boolean; color: string; size?: number }) {
  return <Canvas style={{ width: props.size ?? 24, height: props.size ?? 24 }} draw={(context, size) => {
    context.scale(size.width / 24, size.height / 24);
    context.strokeStyle = props.color;
    context.fillStyle = props.color;
    context.lineJoin = "round";
    context.lineCap = "round";
    context.lineWidth = 1.9;
    if (!props.selected) {
      context.stroke(new Path2D(props.item.outline));
      return;
    }
    const { fill, stroke, evenodd } = props.item.selected;
    context.lineWidth = 1.6;
    if (fill) {
      const shape = new Path2D(fill);
      context.fill(shape, evenodd ? "evenodd" : "nonzero");
      context.stroke(shape);
    }
    if (stroke) {
      context.lineWidth = 2.2;
      context.stroke(new Path2D(stroke));
    }
  }} />;
}

/** The app's own tab bar in Liquid Glass (D182), where the system's would not go where it belongs: along the bottom of
 * a wide window (iPadOS puts its own along the top there) and down iPhone Duo's vertical bar, under the system's items (`vertical`). A tab list
 * for screen readers and the keyboard (arrows, Home, End; Space and Return), each tab named, hover on a pointer; the
 * selected tab sits on a pill that springs to it, at once with reduced motion. */
export function GlassTabs(props: { items: NavItem[]; selected: number; onChange: (index: number) => void; label: string;
  vertical?: boolean; testID?: string; style?: ViewStyle }) {
  const vertical = !!props.vertical;
  return <Tabs testID={props.testID} accessibilityLabel={props.label} orientation={vertical ? "vertical" : "horizontal"}
    class={vertical ? "flex-col p-1 gap-0.5" : "flex-row p-1"} style={{ ...liquid(vertical ? 34 : 32), ...props.style }}
    indicatorClass={vertical ? "inset-x-1 rounded-full bg-field" : "inset-y-1 rounded-full bg-field"}>
    <Each of={props.items}>{(item, index) => {
      const on = () => index() === props.selected;
      const color = () => token(on() ? "accent-foreground" : "foreground");
      return <Tab selected={on()} onPress={() => props.onChange(index())} accessibilityLabel={item().title}
        class={`items-center justify-center gap-0.5 rounded-full hover:bg-foreground/5 active:opacity-75 focus-visible:ring-2 focus-visible:ring-ring
          transition-opacity duration-150 motion-reduce:transition-none ${vertical ? "w-[60px] h-[60px]" : "flex-1 h-14"}`}>
        <NavGlyph item={item()} selected={on()} color={color()} />
        <Text class="text-[10px] leading-3 font-semibold" style={{ color: color() }}>{item().title}</Text>
      </Tab>;
    }}</Each>
  </Tabs>;
}

/** Whether the page being built is the first one opened from a list beside it (Android's detail pane, D186): its bar
 * keeps the title and drops the back arrow. */
export const DetailRoot = context<() => boolean>(() => false);

/** The scroll view of the page a part sits on, for a drag that scrolls it near its edges (D39). */
export interface PageScrollApi {
  /** How far the page is scrolled. */ offset: () => number;
  /** Where, in the window, the visible content starts and ends (under the bar, above the tab bar). */ edges: () => { top: number; bottom: number };
  /** Scrolls by `dy`, within the content; returns how far it went. */ by: (dy: number) => number;
}
export const PageScroll = context<PageScrollApi | null>(null);
/** The colour of a list's rows on the surface they sit on. */
const rowSurface = () => ({ page: "bg-list", sheet: "bg-list-inset", glass: "bg-glass-fill" } as const)[Surface()];

/** Drag to reorder fixed-height rows (D39): a row's ≡, at its front, lifts it under the finger; the rows
 * it passes make room and letting go moves it. Near the visible content's top or bottom the page
 * scrolls under it (faster nearer the edge), and the row's travel adds what the page scrolled. */
export function createDragOrder(options: { height: number; count: () => number; move: (from: number, to: number) => void }) {
  const page = PageScroll();
  const drag = signal<{ from: number; dy: number } | null>(null);
  let finger = { from: 0, dy: 0, y: 0, start: 0 };
  let timer: ReturnType<typeof setInterval> | undefined;
  cleanup(() => clearInterval(timer));
  const zone = 72;
  const target = () => {
    const current = drag();
    return current ? Math.max(0, Math.min(options.count() - 1, current.from + Math.round(current.dy / options.height))) : null;
  };
  function follow() {
    if (page) {
      const { top, bottom } = page.edges();
      const speed = finger.y < top + zone ? -Math.min(1, (top + zone - finger.y) / zone)
        : finger.y > bottom - zone ? Math.min(1, (finger.y - (bottom - zone)) / zone) : 0;
      if (speed !== 0) page.by(speed * 14);
    }
    drag.set({ from: finger.from, dy: finger.dy + (page?.offset() ?? 0) - finger.start });
    // A tick each time the row reaches a new place (D67).
    const to = target();
    if (to !== crossed) { crossed = to; feel.select(); }
  }
  let crossed: number | null = null;
  const stop = () => { clearInterval(timer); timer = undefined; drag.set(null); crossed = null; };
  return {
    /** The row being dragged. */
    lifted: (index: number) => drag()?.from === index,
    /** How far a row moves: the dragged one follows the finger, the ones it passed make room. */
    offset: (index: number) => {
      const current = drag();
      const to = target();
      if (!current || to === null) return 0;
      if (index === current.from) return current.dy;
      if (current.from < to && index > current.from && index <= to) return -options.height;
      if (current.from > to && index >= to && index < current.from) return options.height;
      return 0;
    },
    /** The touch handlers for row `from`'s ≡. */
    handle: (from: number): TouchProps => PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: (_, gesture) => {
        finger = { from, dy: 0, y: gesture.y0, start: page?.offset() ?? 0 };
        drag.set({ from, dy: 0 });
        crossed = from;
        feel.tap("medium");
        clearInterval(timer);
        timer = setInterval(follow, 16);
      },
      onPanResponderMove: (_, gesture) => {
        finger = { ...finger, dy: gesture.dy, y: gesture.moveY };
        follow();
      },
      onPanResponderRelease: () => {
        const to = target();
        if (to !== null && to !== from) options.move(from, to);
        feel.tap("soft");
        stop();
      },
      onPanResponderTerminate: stop,
    }).panHandlers,
  };
}

/** A row that swipes left onto its delete button, as iOS lists do (D67): a short swipe opens it, a long
 * one (past 60%) deletes at once. Only a clearly sideways move is taken, so scrolling and a row's ≡
 * keep theirs. Without `remove` it is the row alone. */
export function SwipeRow(props: { remove?: () => void; label?: string; children: JSX.Element; /** Its own classes (flex-1 in a row). */ class?: string;
  /** Its content side by side (a ≡ and a row), instead of a card filling its width. */ row?: boolean }) {
  const action = 84;
  const x = new AnimatedValue(0);
  const opened = signal(false);
  // The button exists only while the row is moved off it, so screen readers don't meet a hidden one.
  const revealed = signal(false);
  const width = signal(0);
  let base = 0;
  const settle = (to: number) => {
    opened.set(to !== 0);
    void x.spring(to, { stiffness: 420, damping: 42 }).then(() => { if (to === 0 && !opened()) revealed.set(false); });
  };
  const remove = () => { feel.tap("rigid"); settle(0); props.remove?.(); };
  const pan = PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => !!props.remove && Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
    onPanResponderGrant: () => { base = opened() ? -action : 0; revealed.set(true); },
    onPanResponderMove: (_, gesture) => x.set(Math.min(0, base + gesture.dx)),
    onPanResponderRelease: (_, gesture) => {
      const at = base + gesture.dx;
      if (width() && at < -width() * 0.6) remove();
      else settle(at < -action / 2 ? -action : 0);
    },
    onPanResponderTerminate: () => settle(opened() ? -action : 0),
  });
  return <If when={props.remove} else={props.children}>
    <View class={`flex-row overflow-hidden ${props.class ?? ""}`} onLayout={({ bounds }) => width.set(bounds.size.width)}>
      <If when={revealed()}>
        <Button accessibilityLabel={props.label ?? say(words.remove)} onPress={remove}
          class="absolute top-0 bottom-0 right-0 bg-destructive items-center justify-center active:opacity-80" style={{ width: action }}>
          <Text class="text-primary-foreground text-[15px] font-medium">{say(words.remove)}</Text>
        </Button>
      </If>
      <View class={`flex-1 ${props.row ? "flex-row" : ""} ${rowSurface()}`} style={{ translate: [x, 0] }} {...pan.panHandlers}
        onTouchStart={opened() ? () => settle(0) : undefined}>{props.children}</View>
    </View>
  </If>;
}

/** A row of a list that drags: its place (and lift) while a drag goes on. */
export function DragSlot(props: { height: number; offset: number; lifted: boolean; children: JSX.Element }) {
  const rows = rowSurface();
  return <View class={`${rows} flex-row`} classList={{ "z-10 shadow-lg": props.lifted, "transition-transform duration-150 motion-reduce:transition-none": !props.lifted }}
    style={{ height: props.height, translate: [0, props.offset] }}>
    {props.children}
  </View>;
}

/** The geometry every card shares (D57, D59): the front column's middle (chevron, flag, logo) 31 pt in,
 * titles 54 pt in, ⓘ's middle 30 pt from the right edge. Icons are sized from the 16 pt title and share
 * its regular stroke (~1.4 pt): the chevron ~14 pt tall, ⓘ and update ~17 pt, flags and logos 22 pt. */
export const cardLayout = { front: 11, column: 40, text: 54, right: 14 };

/** A card's update button: the two-arrow circle, as big as ⓘ; a spinner while it runs. */
export function UpdateButton(props: { label: string; updating: boolean; onPress: () => void }) {
  if (android) return MaterialIconButton({ get label() { return props.label; }, path: glyphs.refresh, onPress: () => props.onPress(),
    get disabled() { return props.updating; }, get spinning() { return props.updating; } });
  return <Button accessibilityLabel={props.label} disabled={props.updating} onPress={props.onPress} class="size-8 items-center justify-center active:opacity-60">
    <View class={props.updating ? "animate-spin" : ""}>
      <If when={props.updating} else={<Glyph path={glyphs.refresh} size={26} weight={1.3} color={token("accent-foreground")} />}>
        <Glyph path={glyphs.spinner} size={21} weight={1.6} color={token("accent-foreground")} />
      </If>
    </View>
  </Button>;
}

/** A row inside a card (D60), on the card's columns: its chevron in the front column, a 22 pt flag or
 * icon where the card's title starts, its title after that (86 pt), so a region's nodes, set in
 * (`indent`), line up under its name. A tap chooses it; the chosen one is tagged (已选), as a card is.
 * Titles 16 pt, detail 10 pt, as on the cards; 48 pt tall. */
export function CardRow(props: {
  title: string; detail?: string; leading?: JSX.Element; indent?: boolean;
  opened?: boolean; toggle?: () => void; chosen?: boolean; chosenLabel?: string;
  onPress?: () => void; disabled?: boolean; divider?: boolean; trailing?: JSX.Element;
  /** No chevron column (D66): the flag or icon at the 16 pt margin, titles 48 pt in, for a page of choices. */ flat?: boolean;
}) {
  const textAt = () => (props.flat ? 16 : cardLayout.text) + (props.leading || props.indent ? 32 : 0);
  return <Button accessibilityLabel={spoken(...[props.title, props.detail].filter((part): part is string => !!part))} selected={!!props.chosen}
    expanded={props.toggle ? !!props.opened : undefined} disabled={props.disabled || !props.onPress} onPress={() => props.onPress?.()} android={ripple}
    class={`${android ? "min-h-14" : "min-h-12"} py-1 flex-row items-center ${android ? "" : "active:bg-foreground/5 "}transition-colors duration-150 motion-reduce:transition-none ${rowSurface()}`}
    style={{ paddingLeft: props.flat ? 16 : cardLayout.front, paddingRight: 16 }}>
    <If when={props.divider}><RowDivider left={textAt()} /></If>
    <View class="self-stretch" style={{ width: props.flat ? 0 : cardLayout.column }}>
      <If when={props.toggle && !props.flat}>
        <Button accessibilityLabel={props.opened ? say(words.collapse) : say(words.expand)} expanded={!!props.opened} onPress={() => props.toggle?.()}
          class="flex-1 items-center justify-center active:opacity-60" android={{ ripple: { borderless: true, radius: 20 } }}>
          <Disclosure open={!!props.opened} />
        </Button>
      </If>
    </View>
    <View class="flex-1 flex-row items-center" style={{ paddingLeft: props.flat ? 0 : cardLayout.text - cardLayout.front - cardLayout.column }}>
      <If when={props.leading || props.indent}><View class="w-[22px] mr-2.5 items-center justify-center">{props.leading}</View></If>
      <View class="flex-1 gap-0.5">
        <View class="min-h-5 flex-row items-center gap-2">
          <Text class="text-foreground text-[16px] line-clamp-1 shrink">{props.title}</Text>
          <If when={props.chosen && props.chosenLabel}><Chip label={props.chosenLabel!} tone="ok" small /></If>
        </View>
        <If when={props.detail}><Text class="text-muted-foreground line-clamp-1" style={{ fontSize: android ? 12 : 10 }}>{props.detail!}</Text></If>
      </View>
    </View>
    <View class="flex-row items-center ml-2">{props.trailing}</View>
  </Button>;
}

/** A card's head (D44, D49, D54, D57), one rule for every card: a tap on it chooses it (已启用 / 当前), its chevron
 * opens it in place, ⓘ opens its page. A 16 pt title, one 9 pt line of what it holds; its actions
 * (update, ⓘ) sit together at the right edge. `leading` takes the chevron's column (an account's logo). */
export function CardHead(props: {
  title: string; stats: string; opened: boolean; toggle?: () => void; chosen: boolean; chosenLabel: string;
  choose?: () => void; open?: () => void; openLabel?: string; tags?: JSX.Element; trailing?: JSX.Element; leading?: JSX.Element;
}) {
  // In a list pane (D186), the card whose page is open beside it is highlighted, as a list's row is.
  const pane = PaneSelection();
  const showing = () => !!pane && !!props.open && pane.chosen() === props.title;
  const openPage = () => { pane?.choose(props.title); props.open?.(); };
  // A card that can't be chosen opens its page; one with nothing but its chevron opens in place.
  return <Button accessibilityLabel={props.title} selected={props.chosen} disabled={!props.choose && !props.open && !props.toggle}
    onPress={() => { if (props.choose) { feel.select(); props.choose(); } else if (props.open) openPage(); else props.toggle?.(); }}
    class={`flex-row items-center ${android ? "min-h-16 py-1" : "py-1.5 active:bg-foreground/5"}`} android={ripple}
    style={{ paddingLeft: cardLayout.front, paddingRight: cardLayout.right, backgroundColor: showing() ? token("chip-on") : undefined }}>
    <If when={props.leading} else={
      <If when={props.toggle} else={<View style={{ width: cardLayout.column }} />}>
        <Button accessibilityLabel={props.opened ? say(words.collapse) : say(words.expand)} expanded={props.opened} onPress={() => props.toggle?.()}
          class="self-stretch items-center justify-center active:opacity-60" style={{ width: cardLayout.column }} android={{ ripple: { borderless: true, radius: 20 } }}>
          <Disclosure open={props.opened} />
        </Button>
      </If>
    }>
      <View class="items-center justify-center" style={{ width: cardLayout.column }}>{props.leading}</View>
    </If>
    <View class="flex-1 gap-0.5" style={{ paddingLeft: cardLayout.text - cardLayout.front - cardLayout.column }}>
      {/* The title line is at least as tall as a tag, so the tag moving doesn't move the list; a larger text size grows it. */}
      <View class="min-h-5 flex-row items-center gap-2">
        <Text class="text-foreground text-[16px] line-clamp-1 shrink" style={{ fontWeight: android ? "500" : "400" }}>{props.title}</Text>
        <If when={props.chosen}><Chip label={props.chosenLabel} tone="ok" small /></If>
        {props.tags}
      </View>
      {/* 9 pt, the reference's size, the same on every card: a 50-character ↑ ↓ TOT EXPIRE fits; only a longer
          one shrinks, a little, rather than cut off. */}
      <Text class="text-muted-foreground line-clamp-1" adjustsFontSizeToFit minimumFontScale={android ? 0.8 : 0.85} style={{ fontSize: android ? 11 : 9 }}>{props.stats}</Text>
    </View>
    <View class="flex-row items-center ml-2">
      {props.trailing}
      <If when={props.open}><InfoButton label={`${props.title} ${props.openLabel ?? ""}`} onPress={openPage} /></If>
    </View>
  </Button>;
}

/** The way into a row's details or editor (D48): ⓘ at the row's right edge, the same everywhere. */
export function InfoButton(props: { label: string; onPress: () => void }) {
  if (android) return MaterialIconButton({ get label() { return props.label; }, path: glyphs.info, onPress: () => props.onPress() });
  return <Button accessibilityLabel={props.label} onPress={props.onPress} class="size-8 items-center justify-center active:opacity-60">
    <Glyph path={glyphs.info} size={23} weight={1.46} color={token("accent-foreground")} />
  </Button>;
}

/** The ≡ at a row's front that drags it; without handlers it keeps the room, so titles stay aligned. */
export function DragHandle(props: { handlers?: TouchProps; label: string }) {
  return <If when={props.handlers} else={<View class="w-10" />}>
    <View {...props.handlers!} accessibilityLabel={props.label} class="w-10 self-stretch items-center justify-center pl-1">
      <Glyph path={glyphs.grip} size={18} weight={3} color={token("faint")} />
    </View>
  </If>;
}

/** A tab's page under a large title on the row of its buttons; scrolling up shrinks the title where
 * it stands, with no bar behind it (the scroll offset drives it natively). A pushed page, with a
 * back button, has a small centred title instead. */
export function CollapsingPage(props: { title: string; actions?: JSX.Element; back?: () => void; bottom: number; children: JSX.Element; scroll?: AnimatedValue;
  /** Pull to refresh (D67): what pulling the page down does; the spinner shows until it ends. */ refresh?: () => Promise<unknown> | void }) {
  const scroll = props.scroll ?? new AnimatedValue(0);
  const view = signal<ScrollRef | null>(null);
  const refreshing = signal(false);
  async function pull() {
    refreshing.set(true);
    try { await props.refresh?.(); feel.done(); } catch { feel.done("error"); } finally { refreshing.set(false); }
  }
  // Where the content is, for PageScroll: the offset and how far it can go (the last onScroll's sizes).
  const offsetY = signal(0);
  const extent = signal({ content: Infinity, size: 0 });
  const height = signal(0);
  const insets = PageInsets();
  const besideList = DetailRoot();
  const top = () => insets.top();
  // iOS's bar row is 54 pt; Android's top app bar 64 dp (D100).
  const header = () => android ? 64 : 54;
  const fade = (from: number, to: number, a: number, b: number) =>
    scroll.interpolate({ inputRange: [from, to], outputRange: [a, b], extrapolate: "clamp" });
  // The bar over the content: on iOS 26 the system's scroll edge effect takes its shape (content
  // scrolling under it blurs and fades, translucent, as in every iOS app); elsewhere a blur that
  // fades out downward stands in for it, showing once the content has scrolled.
  // The edge is the bar's only while content is under it: at rest nothing is covered or blurred.
  const under = signal(false);
  const edge = () => view() && under() ? { scrollEdgeElement: { scrollView: view()!, edge: "top" as const } } : undefined;
  // On a floating surface (Android's node panel over a tablet's map, D186) the page takes the surface's colour.
  return <View class="flex-1" classList={{ "bg-background": Surface() !== "glass" }}>
    <PageScroll.Provider value={{
      offset: () => offsetY(),
      edges: () => ({ top: top() + header(), bottom: height() - props.bottom }),
      by: dy => {
        const max = Math.max(0, extent().content - extent().size);
        const next = Math.max(0, Math.min(max, offsetY() + dy));
        const moved = next - offsetY();
        if (moved !== 0) { offsetY.set(next); view()?.scrollTo({ y: next, animated: false }); }
        return moved;
      },
    }}>
    <Scroll class="flex-1" ref={ref => view.set(ref)} scrollValue={scroll}
      contentStyle={{ paddingTop: android ? top() + header() + (props.back ? 8 : 0) : top() + header() + 10, paddingBottom: props.bottom + 16,
        paddingLeft: insets.left(), paddingRight: insets.right() }}
      onLayout={({ bounds }) => height.set(bounds.size.height)}
      refreshing={refreshing()} onRefresh={props.refresh ? () => void pull() : undefined}
      onScroll={({ offset, contentSize, size }) => {
        under.set(offset.y > 4);
        offsetY.set(offset.y);
        extent.set({ content: contentSize.height, size: size.height });
      }}>
      {/* Android's tab pages open under a large title in their content (M3's medium flexible top app bar). */}
      <If when={android && !props.back}><LargeTitle title={props.title} /></If>
      {props.children}
    </Scroll>
    </PageScroll.Provider>
    {/* Android, as Material 3's top app bar: a solid surface-container fill once content scrolls under it
        (no blur, which Android draws too faintly to keep the title readable). */}
    <If when={platform.os === "android"} else={<If when={platform.os !== "ios"}>
      <View class="absolute left-0 right-0 top-0" style={{ pointerEvents: "none", height: top() + header() + 24, backdropFilter: "blur(16px)",
        maskImage: "linear-gradient(#000 55%, #0000)", opacity: fade(0, 16, 0, 1) }} />
    </If>}>
      <View class="absolute left-0 right-0 top-0 bg-muted" style={{ pointerEvents: "none", height: top() + header(), opacity: fade(0, 16, 0, 1) }} />
    </If>
    {/* Android's top app bar (D100): a pushed page's back arrow and title, or a tab page's small title
        fading in as its large one scrolls under the bar; the actions at the end. */}
    <If when={android}>
      <View class="absolute top-0" style={{ pointerEvents: "box-none", height: top() + header(), left: insets.left(), right: insets.right() }}>
        <MaterialBar title={props.title} back={props.back} actions={props.actions} top={top()} titleOpacity={props.back ? 1 : fade(36, 64, 0, 1)}
          arrow={!besideList()} />
      </View>
    </If>
    {/* The bar ends at its row, above the content, so its edge effect only reaches content scrolled under it. */}
    <If when={!android}>
    <View class="absolute left-0 right-0 top-0" style={{ pointerEvents: "box-none", height: top() + header() - 6 }} ios={edge()}>
    {/* The row's buttons and titles keep to the page's insets; the edge effect spans the page. */}
    <View class="absolute top-0 bottom-0" style={{ pointerEvents: "box-none", left: insets.left(), right: insets.right() }}>
      <If when={props.back} else={
        // A tab's own page, as iOS's large titles go: the title at the left of the bar's row, which
        // fades and rises as the content scrolls up while the small title fades in at the centre.
        <>
          <View class="absolute left-5 right-28 h-11 justify-center" style={{ top: top() + 4, opacity: fade(0, 22, 1, 0),
            transform: [{ translateY: fade(0, 22, 0, -6) }] }}>
            <Text class="text-foreground text-[24px] leading-[28px] font-bold line-clamp-1" role="header">{props.title}</Text>
          </View>
          <View class="absolute left-24 right-24 h-11 items-center justify-center" style={{ pointerEvents: "none", top: top() + 4, opacity: fade(14, 34, 0, 1) }}>
            <Text class="text-foreground text-[17px] font-semibold line-clamp-1">{props.title}</Text>
          </View>
        </>
      }>
        {/* A pushed page: the back button and its small title in the middle, from the start. */}
        <View class="absolute left-4 right-4 h-11 flex-row items-center" style={{ top: top() + 4 }}>
          <GlassButton label={say(words.back)} round onPress={() => props.back?.()}><Glyph path={glyphs.back} size={22} weight={2.2} color={token("foreground")} /></GlassButton>
          <View class="absolute left-14 right-14 items-center">
            <Text class="text-foreground text-[17px] font-semibold line-clamp-1" role="header">{props.title}</Text>
          </View>
        </View>
      </If>
      <If when={props.actions}>
        <View class="absolute right-4 flex-row gap-2" style={{ top: top() + 4 }}>{props.actions}</View>
      </If>
    </View>
    </View>
    </If>
  </View>;
}

/** A form row with its label on the left and the text field on the right, as iOS forms put them. */
export function FieldCell(props: {
  label: string; value: string; placeholder?: string; onChange: (value: string) => void; divider?: boolean;
  keyboardType?: "default" | "url" | "number-pad"; mono?: boolean;
  /** Hidden text (a password, a key), with an eye that shows it. */ masked?: boolean;
}) {
  if (android) return MaterialField(props);
  const shown = signal(false);
  return <View class="min-h-11 flex-row items-center gap-3 px-4">
    <If when={props.divider}><View class="absolute top-0 left-4 right-4 h-[0.5px] bg-separator" /></If>
    <Text class="text-foreground text-[17px]">{props.label}</Text>
    <Input class={`flex-1 h-11 text-foreground text-[17px] text-right ${props.mono ? "font-mono" : ""}`} style={{ placeholderColor: token("faint") }} accessibilityLabel={props.label}
      value={props.value} placeholder={props.placeholder} keyboardType={props.keyboardType ?? "default"} autoCapitalize="none"
      masked={!!props.masked && !shown()} onChange={({ value }) => props.onChange(value)} />
    <If when={props.masked}>
      <Button accessibilityLabel={shown() ? say(words.hide) : say(words.show)} onPress={() => shown.update(on => !on)}
        class="size-9 -mr-2 items-center justify-center active:opacity-60">
        <Glyph path={shown() ? glyphs.eyeOff : glyphs.eye} size={20} weight={1.6} color={token("muted-foreground")} />
      </Button>
    </If>
  </View>;
}

/** A field of several lines (a certificate, a key): its label above, the text below in monospace, growing
 * with what is pasted in. */
export function TextBlockCell(props: {
  label: string; value: string; placeholder?: string; onChange: (value: string) => void; divider?: boolean;
}) {
  if (android) return MaterialTextBlock(props);
  return <View class="px-4 pt-2.5 pb-3 gap-1">
    <If when={props.divider}><View class="absolute top-0 left-4 right-4 h-[0.5px] bg-separator" /></If>
    <Text class="text-foreground text-[17px]">{props.label}</Text>
    <Input multiline class="min-h-16 text-foreground text-[13px] font-mono" style={{ placeholderColor: token("faint") }} accessibilityLabel={props.label} value={props.value}
      placeholder={props.placeholder} autoCapitalize="none" autoCorrect={false} onChange={({ value }) => props.onChange(value)} />
  </View>;
}

/** Bar buttons that belong together share one glass capsule, as iOS 26 groups them. */
export function GlassGroup(props: { children: JSX.Element }) {
  if (android) return <View class="flex-row items-center">{props.children}</View>;
  return <View class="h-11 flex-row items-center px-1" style={liquid(22)}>{props.children}</View>;
}

/** An icon button inside a GlassGroup. */
export function BarIcon(props: { label: string; path: string; onPress: () => void; weight?: number }) {
  if (android) return MaterialButton({ get label() { return props.label; }, onPress: () => props.onPress(), round: true,
    children: <Glyph path={props.path} size={24} weight={2} color={token("foreground")} /> });
  return <Button accessibilityLabel={props.label} onPress={props.onPress} class={`size-10 rounded-full items-center justify-center ${press}`}>
    <Glyph path={props.path} size={21} weight={props.weight ?? 2.1} color={token("foreground")} />
  </Button>;
}

/** One value to pick, iOS-style: a page of its options with a check on the current one. */
export interface Choice {
  title: string;
  /** The footnote under the options, or a function of it when it follows the choice. */
  note?: string | (() => string);
  /** The options, or a function of them when they change while the page is open. */
  options: ChoiceOption[] | (() => ChoiceOption[]);
  value: () => string;
  choose: (id: string) => void;
  /** Several may be checked: each press toggles one (choose), and `selected` says which are. */
  selected?: (id: string) => boolean;
  /** Rows of actions below the options (管理订阅, 新建方案…), each closing the page or not as it does. */
  actions?: ChoiceAction[] | (() => ChoiceAction[]);
}
export interface ChoiceOption { id: string; label: string; note?: string;
  /** What the option means, on a line under it (D64): for choices a word on the right can't explain. */ detail?: string;
  /** Shown but not chosen (this platform can't, D105): greyed, its detail saying why. */ disabled?: boolean }
export interface ChoiceAction { label: string; onPress: () => void; destructive?: boolean }

/** The page a Choice opens on: choosing moves the check at once; back returns. An option's note is its
 * value on the right; what it means, when it needs saying, is a line under it (`detail`). */
export function ChoicePage(props: { request: Choice; back: () => void; bottom: number }) {
  // One of several: the check moves, then the page returns (D51), as iOS's pickers in a form do.
  // Any of several stays, since more than one is usually picked.
  let leaving: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(leaving));
  function pick(id: string) {
    feel.select();
    props.request.choose(id);
    if (props.request.selected) return;
    clearTimeout(leaving);
    leaving = setTimeout(props.back, reduceMotion() ? 0 : 180);
  }
  const options = () => typeof props.request.options === "function" ? props.request.options() : props.request.options;
  const actions = () => typeof props.request.actions === "function" ? props.request.actions() : props.request.actions ?? [];
  return <CollapsingPage title={props.request.title} back={props.back} bottom={props.bottom}>
    <Group note={typeof props.request.note === "function" ? props.request.note() : props.request.note}>
      <Each of={options()}>{(option, index) => {
        const on = () => props.request.selected ? props.request.selected(option().id) : props.request.value() === option().id;
        // The check at the row's end, as iOS's lists mark a choice (D80), one or several alike.
        // On Android the radio leads the row and several are checkboxes (D102).
        return <Cell title={option().label} note={option().detail} value={option().note} divider={index() > 0} selected={on()} disabled={option().disabled}
          onPress={() => pick(option().id)} mark={<RadioMark checked={on()} multiple={android && !!props.request.selected} />} />;
      }}</Each>
    </Group>
    <If when={actions().length}>
      <Group>
        <Each of={actions()}>{(action, index) =>
          <Cell title={action().label} accent={!action().destructive} destructive={action().destructive} divider={index() > 0} onPress={action().onPress} />
        }</Each>
      </Group>
    </If>
  </CollapsingPage>;
}
