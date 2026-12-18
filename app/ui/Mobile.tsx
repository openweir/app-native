import { type AnimatedNode, AnimatedValue, Canvas, cleanup, computed, context, createMotion, effect, nativeComponent, PanResponder, Path2D, platform, reduceMotion, safeArea, Scroll, signal, Text, token, untracked, View, windowSize, type ViewStyle } from "nsh";
import { Button, ContextMenu, type ContextMenuProps, Dialog, Input, Progress, Radio, RadioGroup, Switch, Tab, Tabs } from "nsh/base";
import type { GestureResponderEvent, JSX, PanActivation, PanEvent, ScrollRef, TouchProps } from "nsh/types";
import { say, spoken } from "../shared/strings/feedback";
import { Chip, type ChipTone } from "./Chip";
import { Glyph, Turn } from "./Controls";
import { feel, glide, refreshed, unfold } from "./feel";
import { FieldColumn, FieldLabel } from "./FieldLabel";
import { firstRow, readableSpan } from "./span";
export { besideFolds, contentEdges, contentSpan, firstRow, railWidth, readableSpan, readableWidth, verticalBar } from "./span";
import { AssistChip, floating, Gap, LargeTitle, MaterialAction, MaterialBar, MaterialButton, MaterialCell, MaterialDialog, MaterialField, PaneSelection,
  MaterialGroup, MaterialIcon, MaterialIconButton, MaterialMark, MaterialSwitch, MaterialTextBlock, MaterialTextButton, SegmentedButtons, symbols } from "./Material";

const words = { cancel: ["取消", "Cancel"], close: ["关闭", "Close"], done: ["完成", "Done"], back: ["返回", "Back"],
  expand: ["展开", "Expand"], collapse: ["收起", "Collapse"], remove: ["删除", "Delete"],
  show: ["显示", "Show"], hide: ["隐藏", "Hide"] } as const;

export { BackButton, InBar } from "./Material";

const android = platform.os === "android";
const tint = android ? "" : "active:bg-foreground/5 focus-visible:bg-foreground/5 ";
const ripple = { ripple: {} };
/** The row a view is in: how far it has slid aside, which its divider undoes to stay with the group,
 * and whether the touch now ending slid it or closed it, which is then no tap on the row. */
const Slide = context<{ x: AnimatedNode; slid: () => boolean } | null>(null);
/** How far a touch on a row went: on iOS one that goes as far as a list's own drag would is no press. */
function travel() {
  let from: [number, number] | null = null, far = false;
  return {
    start: (e: GestureResponderEvent) => { from = [e.pageX, e.pageY]; far = false; },
    move: (e: GestureResponderEvent) => { if (!android && from && Math.hypot(e.pageX - from[0], e.pageY - from[1]) > 10) far = true; },
    /** Whether the last touch went far, forgotten once read, so a press with no touch (a screen reader's) counts. */
    took: () => { const was = far; from = null; far = false; return was; },
  };
}

/** A row's press, unless the touch that ends it slid the row aside or went too far. `start` and `move` go on a view
 * around the row's button. */
export function rowPress(press: () => void) {
  const slide = Slide();
  const moved = travel();
  return { start: moved.start, move: moved.move, press: () => { if (!moved.took() && !tookShut() && !slide?.slid()) press(); } };
}

/** A row's system menu. The menu draws its trigger in a tree of its own, so the row's slide goes in with it. */
export function RowMenu(props: { title: string; items: ContextMenuProps["items"]; onSelect: (id: string) => void; trigger: JSX.Element }) {
  const slide = Slide();
  return <ContextMenu title={props.title} items={props.items} onSelect={({ id }) => props.onSelect(id)}
    trigger={<Slide.Provider value={slide}>{props.trigger}</Slide.Provider>} />;
}

export function RowDivider(props: { left: number }) {
  const slide = Slide();
  return <If when={android} else={<View class="absolute top-0 right-4 h-[0.5px] bg-separator"
    style={{ left: props.left, translate: slide ? [slide.x.mul(-1), 0] : [0, 0] }} />}><Gap /></If>;
}
function Disclosure(props: { open: boolean }) {
  return <Turn open={props.open}>
    <If when={android} else={<Glyph path={glyphs.forward} size={28} weight={1.2} color={token("accent-foreground")} />}>
      <Glyph path={symbols.chevronRight} size={24} weight={2} color={token("muted-foreground")} />
    </If>
  </Turn>;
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

export function glass(radius: number, raised = false): ViewStyle {
  return {
    borderRadius: radius, borderCurve: "continuous", borderWidth: 1,
    backgroundColor: token("glass"), borderColor: token("glass-border"),
    backdropFilter: "blur(24px) saturate(1.6)",
    boxShadow: raised ? `0 12px 32px -8px ${token("shadow-strong")}` : `0 8px 24px 0 ${token("shadow")}`,
  };
}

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

export function BarAction(props: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean; testID?: string;
  dimmed?: boolean }) {
  if (android) return MaterialTextButton(props);
  return <Button testID={props.testID} accessibilityLabel={props.label} onPress={props.onPress} disabled={props.disabled || props.busy}
    class={`h-11 px-4 flex-row items-center justify-center disabled:opacity-40 ${press}`} style={liquid(22)}>
    <If when={props.busy} else={<Text class="text-[17px] font-semibold" classList={{ "text-accent-foreground": !props.dimmed, "text-faint": !!props.dimmed }}>{props.label}</Text>}>
      <Glyph path={glyphs.spinner} size={18} weight={2.4} color={token("accent-foreground")} />
    </If>
  </Button>;
}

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

export function CardAction(props: {
  label: string; variant: ActionVariant; onPress: () => void; icon?: string; busy?: boolean; disabled?: boolean;
  trailing?: string; accessibilityLabel?: string; class?: string; testID?: string;
}) {
  if (android) return MaterialAction(props);
  const motion = createMotion();
  const fade = refreshed(() => props.label);
  effect(() => {
    if (props.busy) motion.play("spin");
    else motion.reset();
  });
  const color = () => props.variant === "primary" ? "primary-foreground" : props.variant === "danger" ? "destructive-label" : "foreground";
  const text = () => ({ primary: "text-primary-foreground", danger: "text-destructive-label", tinted: "text-foreground" })[props.variant];
  return <Button testID={props.testID} accessibilityLabel={props.accessibilityLabel ?? props.label} accessibilityLiveRegion="polite"
    disabled={props.disabled} onPress={props.onPress}
    class={`h-[50px] rounded-full flex-row items-center justify-center gap-1.5 px-4 ${press} ${props.class ?? ""}`}
    classList={{ "bg-primary": props.variant === "primary", "bg-segment": props.variant !== "primary" }}>
    <If when={props.busy || props.icon}>
      <View style={props.busy ? motion.style : undefined}>
        <Glyph path={props.busy ? glyphs.spinner : props.icon!} size={18} weight={2.2} color={token(color())} />
      </View>
    </If>
    <Text class={`${text()} text-[17px] font-semibold shrink`} style={{ numberOfLines: 1, opacity: fade }} adjustsFontSizeToFit minimumFontScale={0.6}>{props.label}</Text>
    <If when={props.trailing}><Text class={`${text()} text-[17px] font-medium shrink-0`}>{props.trailing!}</Text></If>
  </Button>;
}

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

export type RowAccessory = "open" | "closed" | "blank" | "none";

export function RadioMark(props: { checked: boolean; multiple?: boolean; size?: number }) {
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

export function ListRow(props: {
  title: string; detail?: string; inset: number; header?: boolean; strong?: boolean;
  leading?: JSX.Element; trailing?: JSX.Element; accessory?: RowAccessory; divider?: boolean;
  onPress?: () => void; disabled?: boolean; label?: string; expanded?: boolean; selected?: boolean;
  radio?: boolean;
  onToggle?: () => void;
  right?: number;
  compact?: boolean;
}) {
  const accessory = () => props.accessory ?? "none";
  const right = () => props.right ?? 16;
  const slot = () => props.compact ? 30 : 32;
  const textStart = () => props.inset + (accessory() !== "none" ? 22 : 0) + (props.radio ? slot() + 8 : 0) + (props.leading ? slot() + 8 : 0);
  return <Button onPress={() => { if (props.expanded !== undefined && !props.onToggle) unfold(); props.onPress?.(); }} disabled={props.disabled || !props.onPress}
    accessibilityLabel={props.label ?? spoken(...[props.title, props.detail].filter((part): part is string => !!part))}
    expanded={props.expanded} selected={props.selected} android={ripple}
    class={`${android ? "min-h-14 py-1" : props.compact ? "min-h-12 py-1" : "min-h-12 py-1"} flex-row items-center gap-2 ${tint}transition-colors duration-150 motion-reduce:transition-none ${rowSurface()}`}
    style={{ paddingLeft: props.inset, paddingRight: right() }}>
    <If when={props.divider}><RowDivider left={textStart()} /></If>
    <If when={accessory() === "open" || accessory() === "closed" || accessory() === "blank"}>
      <If when={props.onToggle && accessory() !== "blank"} else={
        <View class="w-3.5 items-center">
          <If when={accessory() !== "blank"}>
            <Turn open={accessory() === "open"}><Glyph path={glyphs.forward} size={16} weight={2} color={token("faint")} /></Turn>
          </If>
        </View>
      }>
        <Button accessibilityLabel={props.expanded ? say(words.collapse) : say(words.expand)} expanded={props.expanded} onPress={() => { unfold(); props.onToggle?.(); }}
          class="w-9 -ml-[11px] -mr-[11px] self-stretch items-center justify-center active:opacity-60">
          <Turn open={accessory() === "open"}><Glyph path={glyphs.forward} size={16} weight={2} color={token("faint")} /></Turn>
        </Button>
      </If>
    </If>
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

export const Surface = context<"page" | "sheet" | "glass">("page");

/** A group's title drawn on its own, as `Group` draws it, for a card that moves apart from its title. */
export function GroupTitle(props: { title: string }) {
  if (android) return <Text class="text-accent-foreground text-[14px] leading-5 font-medium mx-4 px-4 pt-1 pb-2" role="header">{props.title}</Text>;
  return <Text class="text-muted-foreground text-[13px] mx-4 px-4 mb-1.5" role="header">{props.title}</Text>;
}

export function Group(props: { title?: string; note?: string; children: JSX.Element; class?: string; card?: boolean }) {
  if (android) return MaterialGroup(props);
  const rows = { page: "bg-list", sheet: "bg-list-inset", glass: "bg-glass-fill" }[Surface()];
  const height = signal(0);
  const radius = () => platform.os !== "ios" && !props.card ? 16 : height() > 0 && height() <= 72 ? height() / 2 : props.card ? 28 : 22;
  return <View class={`mx-4 ${props.card ? "mb-2" : "mb-7"} ${props.class ?? ""}`}>
    <If when={props.title}><Text class="text-muted-foreground text-[13px] px-4 mb-1.5">{props.title!}</Text></If>
    <View class={`overflow-hidden ${rows}`} style={{ borderRadius: radius() }}
      onLayout={({ bounds }) => height.set(Math.round(bounds.size.height))}><FieldColumn>{props.children}</FieldColumn></View>
    <If when={props.note}><Text class="text-muted-foreground text-[13px] px-4 mt-1.5">{props.note!}</Text></If>
  </View>;
}

/** A tile of glass an icon stands on, as Settings draws them: the tile takes no color, the glyph on it does. */
export function glassTile(size: number): ViewStyle {
  return { width: size, height: size, borderRadius: Math.round(size * 0.24), borderCurve: "continuous",
    glassEffect: "regular", backdropFilter: "blur(12px) saturate(1.6)" };
}

export function IconTile(props: { path: string; tint?: string; size?: number }) {
  if (android) return MaterialIcon(props);
  const size = () => props.size ?? 29;
  return <View class="items-center justify-center" style={glassTile(size())}>
    <Glyph path={props.path} size={size() * 0.62} weight={2} color={props.tint ?? token("muted-foreground")} />
  </View>;
}

export { Chip, type ChipTone };

export function UsageBar(props: { value: number; label: string; class?: string }) {
  return <Progress value={Math.max(0, Math.min(100, props.value))} accessibilityLabel={props.label} class={props.class}
    trackClass="h-1 rounded-full bg-track" indicatorClass="h-1 rounded-full bg-primary" />;
}

const SystemSwitch = nativeComponent<{ checked?: boolean; disabled?: boolean; label?: string; tint?: string }, { change: { checked: boolean } }>(
  "Switch", { props: ["checked", "disabled", "label", "tint"], events: ["change"] });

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

export const fine = 10;

export function Cell(props: {
  title: string; note?: string; value?: string; tile?: JSX.Element; trailing?: JSX.Element; chevron?: boolean; external?: boolean;
  destructive?: boolean; accent?: boolean; divider?: boolean; onPress?: () => void; disabled?: boolean; label?: string;
  inset?: number; selected?: boolean; testID?: string;
  field?: boolean;
  card?: boolean;
  mark?: JSX.Element;
  count?: string; warn?: boolean;
  /** The note stays on one line, its font shrinking to fit. */
  fit?: boolean;
}) {
  if (android) return MaterialCell(props);
  const row = rowPress(() => props.onPress?.());
  const body = () => <>
    <If when={props.divider}><RowDivider left={props.inset ?? (props.tile ? 57 : 16)} /></If>
    {props.tile}
    <View class={`flex-1 ${props.note && !props.card ? "py-1.5" : "gap-0.5 py-2.5"}`}>
      <View class="flex-row items-baseline gap-1.5">
        <Text class="shrink" classList={{ "text-destructive": !!props.destructive, "text-accent-foreground": !!props.accent,
          "text-foreground": !props.destructive && !props.accent }} style={{ fontSize: props.card ? 15 : 17, fontWeight: props.card ? "600" : "400" }}>{props.title}</Text>
        <If when={props.count}><Text class="text-faint text-[13px]">{props.count!}</Text></If>
      </View>
      <If when={props.note}><Text classList={{ "text-warning": !!props.warn, "text-muted-foreground": !props.warn }} style={{ fontSize: props.card ? fine : 13, numberOfLines: props.fit ? 1 : 0 }}
        adjustsFontSizeToFit={props.fit} minimumFontScale={0.5}>{props.note!}</Text></If>
    </View>
    <If when={props.value}><Text class="text-[17px] line-clamp-1 shrink" classList={{ "text-foreground": !!props.field, "text-muted-foreground": !props.field }}>{props.value!}</Text></If>
    {props.trailing}
    {props.mark}
    <If when={props.chevron}><Glyph path={glyphs.forward} size={13} weight={2.6} color={token("faint")} /></If>
    <If when={props.external}><Glyph path={glyphs.external} size={14} weight={2.2} color={token("faint")} /></If>
  </>;
  return <If when={props.onPress} else={<View class="min-h-11 flex-row items-center gap-3 pl-4 pr-4">{body()}</View>}>
    <View onTouchStartCapture={row.start} onTouchMoveCapture={row.move}>
      <Button testID={props.testID} onPress={row.press} disabled={props.disabled} accessibilityLabel={props.label ?? props.title} selected={props.selected}
        class="min-h-11 flex-row items-center gap-3 pl-4 pr-4 active:bg-foreground/5 focus-visible:bg-foreground/5 disabled:opacity-40">{body()}</Button>
    </View>
  </If>;
}

export function ConfirmSheet(props: {
  open: boolean; title: string; message?: string; icon?: string; tint?: string; confirm: string; cancel?: string;
  destructive?: boolean; busy?: boolean; onClose: () => void; onConfirm: () => void; children?: JSX.Element;
  /** Drawn in place of the icon's tile on iOS. */
  art?: JSX.Element;
  /** A third, quieter choice: under the buttons on iOS, at the start of the actions on Android. */
  neutral?: { label: string; onPress: () => void };
}) {
  if (android) return MaterialDialog(props);
  const height = signal(320);
  return <Dialog open={props.open} presentation="pageSheet" detents={[{ height: height() }]} grabber
    onOpenChange={({ open }) => { if (!open) props.onClose(); }} class="flex-1" accessibilityLabel={props.title}>
    <View class="absolute left-0 right-0 top-0 bg-sheet-tint" style={{ height: height() + 1200, pointerEvents: "none" }} />
    <Surface.Provider value="glass">
    <View class="px-5 pt-7 pb-4 gap-5" onLayout={({ bounds }) => height.set(Math.ceil(bounds.size.height))}>
      <View class="items-center gap-2.5 px-2">
        <If when={props.art} else={<If when={props.icon}><IconTile path={props.icon!} size={52} tint={props.tint ?? token(props.destructive ? "destructive" : "primary")} /></If>}>{props.art}</If>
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
      <If when={props.neutral}>
        <Button accessibilityLabel={props.neutral!.label} onPress={() => props.neutral!.onPress()}
          class="self-center h-9 px-3 -mt-2 rounded-full items-center justify-center active:opacity-60 focus-visible:ring-2 focus-visible:ring-ring">
          <Text class="text-muted-foreground text-[15px]">{props.neutral!.label}</Text>
        </Button>
      </If>
    </View>
    </Surface.Provider>
  </Dialog>;
}

export function PillButton(props: { label: string; icon: string; onPress: () => void }) {
  if (android) return AssistChip(props);
  return <Button accessibilityLabel={props.label} onPress={props.onPress}
    class="h-[34px] rounded-full bg-field flex-row items-center gap-1.5 px-3.5 active:opacity-75 focus-visible:ring-2 focus-visible:ring-ring">
    <Glyph path={props.icon} size={15} weight={2.2} color={token("foreground")} />
    <Text class="text-foreground text-[15px] font-semibold">{props.label}</Text>
  </Button>;
}

export interface PageInsetsValue { top: () => number; left: () => number; right: () => number }
export const PageInsets = context<PageInsetsValue>({
  top: () => android ? safeArea().top : firstRow() - 4,
  left: () => android ? safeArea().left : readableSpan().start,
  right: () => android ? safeArea().right : windowSize().width - readableSpan().end,
});

export function PageFoot(props: { bottom: number; children: JSX.Element }) {
  const insets = PageInsets();
  return <View class="absolute" style={{ bottom: props.bottom, left: insets.left(), right: insets.right() }}>{props.children}</View>;
}

export interface NavItem { title: string; outline: string; selected: { fill?: string; stroke?: string; evenodd?: boolean } }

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

export const DetailRoot = context<() => boolean>(() => false);

export interface PageScrollApi {
  offset: () => number;
  edges: () => { top: number; bottom: number };
  by: (dy: number) => number;
}
export const PageScroll = context<PageScrollApi | null>(null);
const rowSurface = () => ({ page: "bg-list", sheet: "bg-list-inset", glass: "bg-glass-fill" } as const)[Surface()];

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
    const to = target();
    if (to !== crossed) { crossed = to; feel.select(); }
  }
  let crossed: number | null = null;
  let granted = false;
  let held = false;
  const moved = travel();
  const stop = () => { clearInterval(timer); timer = undefined; drag.set(null); crossed = null; };
  return {
    lifted: (index: number) => drag()?.from === index,
    offset: (index: number) => {
      const current = drag();
      const to = target();
      if (!current || to === null) return 0;
      if (index === current.from) return current.dy;
      if (current.from < to && index > current.from && index <= to) return -options.height;
      if (current.from > to && index >= to && index < current.from) return options.height;
      return 0;
    },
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
    /** A row lifted by a long press, then dragged: the row keeps its tap for opening it, but not
     * at the end of the touch that lifted it. */
    hold: (from: number) => {
      const pan = PanResponder.create({
        onMoveShouldSetPanResponderCapture: () => drag()?.from === from,
        onMoveShouldSetPanResponder: () => drag()?.from === from,
        onPanResponderGrant: (_, gesture) => {
          granted = true;
          finger = { from, dy: 0, y: gesture.moveY || gesture.y0, start: page?.offset() ?? 0 };
          clearInterval(timer);
          timer = setInterval(follow, 16);
        },
        onPanResponderMove: (_, gesture) => {
          finger = { ...finger, dy: gesture.dy, y: gesture.moveY };
          follow();
        },
        onPanResponderRelease: () => {
          granted = false;
          const to = target();
          if (to !== null && to !== from) options.move(from, to);
          feel.tap("soft");
          stop();
        },
        onPanResponderTerminate: () => { granted = false; stop(); },
      });
      return {
        handlers: { ...pan.panHandlers, onTouchStartCapture: (e: GestureResponderEvent) => { held = false; moved.start(e); },
          onTouchMoveCapture: moved.move } as TouchProps,
        press: (open: () => void) => { if (!moved.took() && !tookShut() && !held) open(); },
        lift: () => {
          held = true;
          granted = false;
          finger = { from, dy: 0, y: 0, start: page?.offset() ?? 0 };
          drag.set({ from, dy: 0 });
          crossed = from;
          feel.tap("medium");
        },
        drop: () => { if (!granted && drag()?.from === from) stop(); },
      };
    },
  };
}

/** What a row uncovers when it slides aside: a labelled button, tinted with one of the tile colors. */
export interface SwipeAction { label: string; describe?: string; tint: keyof typeof swipeTints; onPress: () => void }
const swipeTints = { gray: "bg-tile-gray", blue: "bg-tile-blue", orange: "bg-tile-orange", indigo: "bg-tile-indigo" };

/** The row whose actions are uncovered: one at a time, as in an iOS list. */
let openRow: { close: () => void } | null = null;
/** Whether the touch going on began while a row stood open elsewhere: as on iOS, it only shuts that row. */
let shutting = false;
/** For a page's root, on every touch that reaches it: a touch outside the open row shuts the row, and is no press. */
export function shutSwipe() { shutting = openRow !== null; openRow?.close(); }
function tookShut() { const was = shutting; shutting = false; return was; }

/** A row of a group that slides aside to uncover full-height buttons, as an iOS list's swipe actions: `more` and
 * `remove` at its end, `lead` at its start. The row follows the finger on the UI thread; a release settles open or
 * shut by where the finger was heading, and a drag far past the buttons spreads the outermost one over the row and
 * runs it. */
export function SwipeRow(props: { remove?: () => void; label?: string; more?: SwipeAction; lead?: SwipeAction[];
  children: JSX.Element; class?: string; row?: boolean }) {
  const action = 84;
  const trailing = () => (props.remove ? 1 : 0) + (props.more ? 1 : 0);
  const leading = () => props.lead?.length ?? 0;
  const drag = new AnimatedValue(0);
  const rest = signal(0);
  const revealed = signal(false);
  const width = signal(0);
  let slid = false;
  /** Whether this touch began on the row standing open, and whether it has dragged it since. */
  let opened = false, panned = false;
  const across = () => width() || 390;
  const end = () => trailing() * action;
  const start = () => leading() * action;
  /** How far a drag goes before the outermost button of that side takes the whole row. */
  const fullEnd = () => Math.max(end() + 60, across() * 0.55);
  const fullStart = () => Math.max(start() + 60, across() * 0.55);
  /** Where the row is: with the finger as far as it goes on a side with buttons, a quarter as far on one without. One
   * node for the row's life, so the views inside that hold it (a divider standing still) keep following it. */
  const shown: AnimatedNode = (() => {
    const far = 4000, least = untracked(trailing) ? -far : 0, most = untracked(leading) ? far : 0;
    if (least === most) return drag;
    return drag.interpolate({ inputRange: [least - far, least, most, most + far], outputRange: [least - far / 4, least, most, most + far / 4], extrapolate: "clamp" });
  })();
  /** Where the uncovered `remove` starts: its share of the uncovered width, then all of it past `fullEnd`. */
  const removeAt = computed(() => {
    const row = across(), past = fullEnd();
    return shown.interpolate({ inputRange: [-2 * row, -(past + 16), -past, 0], outputRange: [-row, row - past - 16, row - past / Math.max(1, trailing()), row], extrapolate: "clamp" });
  });
  const me = { close: () => settle(0) };
  cleanup(() => { if (openRow === me) openRow = null; });
  function settle(to: number, velocity = 0) {
    rest.set(to);
    if (to !== 0) { if (openRow && openRow !== me) openRow.close(); openRow = me; }
    else if (openRow === me) openRow = null;
    void glide(drag, to, "release", velocity)
      .then(({ finished }) => { if (finished && rest() === 0) revealed.set(false); });
  }
  /** After the finger lifts, once the drag's own events (which come later than the touch's) are in: a tap on the open
   * row shuts it; a touch that moved nothing hides the buttons again. */
  function lifted() {
    if (opened && !panned) settle(0);
    else if (!slid && rest() === 0) revealed.set(false);
  }
  const remove = () => { feel.tap("rigid"); settle(0); props.remove?.(); };
  /** How far the first `lead` button is from its place at the row's start: it ends at its share of the uncovered
   * width, then, past `fullStart`, where the row starts; its tint reaches back past the row's start. */
  const leadAt = computed(() => {
    const row = across(), past = fullStart();
    return shown.interpolate({ inputRange: [0, past, past + 16, 2 * row], outputRange: [-action, past / Math.max(1, leading()) - action, past + 16 - action, 2 * row - action], extrapolate: "clamp" });
  });
  const run = (item: SwipeAction) => { feel.select(); settle(0); item.onPress(); };
  function release(e: PanEvent) {
    if (e.cancelled) return settle(rest());
    const at = e.value?.x ?? 0;
    if (trailing() && at <= -fullEnd()) return props.remove ? remove() : run(props.more!);
    if (leading() && at >= fullStart()) return run(props.lead![0]);
    const heading = at + e.velocity.x * 0.15;
    if (trailing() && heading < -end() / 2) settle(-end(), e.velocity.x);
    else if (leading() && heading > start() / 2) settle(start(), e.velocity.x);
    else settle(0, e.velocity.x);
  }
  const activation = (): PanActivation => {
    const sideways = { activeOffsetX: 14, failOffsetY: 10 };
    if (rest() !== 0) return sideways;
    return !leading() ? { ...sideways, direction: "left" } : !trailing() ? { ...sideways, direction: "right" } : sideways;
  };
  /** A button that keeps its tint across the gap that opens beside it as the row is pulled past the buttons. */
  const face = (label: string, describe: string, tint: string, onPress: () => void) => <>
    <View class={`absolute top-0 bottom-0 left-0 ${tint}`} style={{ right: -across() }} />
    <Button accessibilityLabel={describe} onPress={onPress} class="flex-1 items-center justify-center px-2 active:opacity-80">
      <Text class="text-primary-foreground text-[15px] font-medium text-center" style={{ numberOfLines: 1 }} adjustsFontSizeToFit minimumFontScale={0.5}>{label}</Text>
    </Button>
  </>;
  return <If when={trailing() + leading() > 0} else={props.children}>
    <View class={`flex-row overflow-hidden ${props.class ?? ""}`} onLayout={({ bounds }) => width.set(bounds.size.width)}
      onTouchStart={(e) => { if (openRow === me) e.stopPropagation(); }}>
      <If when={revealed()}>
        <Each of={(props.lead ?? []).slice(1)}>{(item, index) =>
          <View class="absolute top-0 bottom-0 left-0" style={{ width: action, left: (index() + 1) * action, translate: [shown.sub(start()).mul((index() + 1) / leading()), 0] }}>
            {face(item().label, item().describe ?? item().label, swipeTints[item().tint], () => run(item()))}
          </View>
        }</Each>
        <If when={props.lead?.length}>
          <View class="absolute top-0 bottom-0 left-0" style={{ width: action, translate: [leadAt(), 0] }}>
            <View class={`absolute top-0 bottom-0 right-0 ${swipeTints[props.lead![0].tint]}`} style={{ left: -2 * across() }} />
            <Button accessibilityLabel={props.lead![0].describe ?? props.lead![0].label} onPress={() => run(props.lead![0])} class="flex-1 items-center justify-center px-2 active:opacity-80">
              <Text class="text-primary-foreground text-[15px] font-medium text-center" style={{ numberOfLines: 1 }} adjustsFontSizeToFit minimumFontScale={0.5}>{props.lead![0].label}</Text>
            </Button>
          </View>
        </If>
        <If when={props.more}>
          <View class="absolute top-0 bottom-0" style={{ width: action, right: end() - action, translate: [shown.add(end()), 0] }}>
            {face(props.more!.label, props.more!.describe ?? props.more!.label, swipeTints[props.more!.tint], () => run(props.more!))}
          </View>
        </If>
        <If when={props.remove}>
          <View class="absolute top-0 bottom-0 left-0 flex-row bg-destructive" style={{ width: across() * 2, translate: [removeAt(), 0] }}>
            <Button accessibilityLabel={props.label ?? say(words.remove)} onPress={remove} class="items-center justify-center px-2 active:opacity-80" style={{ width: action }}>
              <Text class="text-primary-foreground text-[15px] font-medium text-center" style={{ numberOfLines: 1 }} adjustsFontSizeToFit minimumFontScale={0.5}>{say(words.remove)}</Text>
            </Button>
          </View>
        </If>
      </If>
      <View class={`flex-1 ${props.row ? "flex-row" : ""} ${rowSurface()}`} style={{ translate: [shown, 0] }}
        pan={{ x: drag }} panActivation={activation()} onPanEnd={release}
        onPanStart={() => { slid = true; panned = true; revealed.set(true); }}
        onTouchStartCapture={() => {
          opened = rest() !== 0; panned = false;
          const other = openRow !== null && openRow !== me;
          if (other) openRow!.close();
          slid = opened || other;
          revealed.set(true);
        }}
        onTouchEnd={() => setTimeout(lifted, 100)} onTouchCancel={() => setTimeout(lifted, 100)}>
        <Slide.Provider value={{ x: shown, slid: () => slid }}>{props.children}</Slide.Provider>
      </View>
    </View>
  </If>;
}

export function DragSlot(props: { height: number; offset: number; lifted: boolean; children: JSX.Element }) {
  const rows = rowSurface();
  return <View class={`${rows} flex-row`} classList={{ "z-10 shadow-lg": props.lifted, "transition-transform duration-150 motion-reduce:transition-none": !props.lifted }}
    style={{ height: props.height, translate: [0, props.offset] }}>
    {props.children}
  </View>;
}

export const cardLayout = { front: 11, column: 40, text: 54, right: 14 };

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

export function CardRow(props: {
  title: string; detail?: string; leading?: JSX.Element;
  opened?: boolean; toggle?: () => void; chosen?: boolean; chosenLabel?: string;
  onPress?: () => void; disabled?: boolean; divider?: boolean; trailing?: JSX.Element;
  flat?: boolean;
  check?: boolean;
  label?: string;
}) {
  const textAt = () => (props.flat ? 16 : cardLayout.text) + (props.leading ? 32 : 0);
  const row = rowPress(() => props.onPress?.());
  const toggle = rowPress(() => { unfold(); props.toggle?.(); });
  return <View onTouchStartCapture={(e) => { row.start(e); toggle.start(e); }} onTouchMoveCapture={(e) => { row.move(e); toggle.move(e); }}><Button accessibilityLabel={props.label ?? spoken(...[props.title, props.detail].filter((part): part is string => !!part))} selected={!!props.chosen}
    expanded={props.toggle ? !!props.opened : undefined} disabled={props.disabled || !props.onPress} onPress={row.press} android={ripple}
    class={`${android ? "min-h-14" : "min-h-12"} py-1 flex-row items-center ${android ? "" : "active:bg-foreground/5 "}transition-colors duration-150 motion-reduce:transition-none ${rowSurface()}`}
    style={{ paddingLeft: props.flat ? 16 : cardLayout.front, paddingRight: 16 }}>
    <If when={props.divider}><RowDivider left={textAt()} /></If>
    <View class="self-stretch" style={{ width: props.flat ? 0 : cardLayout.column }}>
      <If when={props.toggle && !props.flat}>
        <Button accessibilityLabel={props.opened ? say(words.collapse) : say(words.expand)} expanded={!!props.opened} onPress={toggle.press}
          class="flex-1 items-center justify-center active:opacity-60" android={{ ripple: { borderless: true, radius: 20 } }}>
          <Disclosure open={!!props.opened} />
        </Button>
      </If>
    </View>
    <View class="flex-1 flex-row items-center" style={{ paddingLeft: props.flat ? 0 : cardLayout.text - cardLayout.front - cardLayout.column }}>
      <If when={props.leading}><View class="w-[22px] mr-2.5 items-center justify-center">{props.leading}</View></If>
      <View class="flex-1 gap-0.5">
        <View class="min-h-5 flex-row items-center gap-2">
          <Text class="text-[16px] line-clamp-1 shrink text-foreground">{props.title}</Text>
          <If when={props.chosen && props.chosenLabel && !props.check}><Chip label={props.chosenLabel!} tone="ok" small /></If>
        </View>
        <If when={props.detail}><Text class="line-clamp-1 text-muted-foreground" style={{ fontSize: android ? 12 : 10 }}>{props.detail!}</Text></If>
      </View>
    </View>
    <View class="flex-row items-center ml-2">{props.trailing}</View>
    <If when={props.check}>
      <View class="w-5 ml-2 items-center justify-center">
        <If when={props.chosen}><Glyph path={glyphs.check} size={18} weight={2.4} color={token("primary")} /></If>
      </View>
    </If>
  </Button></View>;
}

export function CardHead(props: {
  title: string; stats: string; opened: boolean; toggle?: () => void; chosen: boolean; chosenLabel: string;
  choose?: () => void; open?: () => void; openLabel?: string; tags?: JSX.Element; trailing?: JSX.Element; leading?: JSX.Element;
}) {
  const pane = PaneSelection();
  const showing = () => !!pane && !!props.open && pane.chosen() === props.title;
  const openPage = () => { pane?.choose(props.title); props.open?.(); };
  return <Button accessibilityLabel={props.title} selected={props.chosen} disabled={!props.choose && !props.open && !props.toggle}
    onPress={() => { if (props.choose) { feel.select(); props.choose(); } else if (props.open) openPage(); else props.toggle?.(); }}
    class={`flex-row items-center ${android ? "min-h-16 py-1" : "py-1.5 active:bg-foreground/5"}`} android={ripple}
    style={{ paddingLeft: cardLayout.front, paddingRight: cardLayout.right, backgroundColor: showing() ? token("chip-on") : undefined }}>
    <If when={props.leading} else={
      <If when={props.toggle} else={<View style={{ width: cardLayout.column }} />}>
        <Button accessibilityLabel={props.opened ? say(words.collapse) : say(words.expand)} expanded={props.opened} onPress={() => { unfold(); props.toggle?.(); }}
          class="self-stretch items-center justify-center active:opacity-60" style={{ width: cardLayout.column }} android={{ ripple: { borderless: true, radius: 20 } }}>
          <Disclosure open={props.opened} />
        </Button>
      </If>
    }>
      <View class="items-center justify-center" style={{ width: cardLayout.column }}>{props.leading}</View>
    </If>
    <View class="flex-1 gap-0.5" style={{ paddingLeft: cardLayout.text - cardLayout.front - cardLayout.column }}>
      <View class="min-h-5 flex-row items-center gap-2">
        <Text class="text-foreground text-[16px] line-clamp-1 shrink" style={{ fontWeight: android ? "500" : "400" }}>{props.title}</Text>
        <If when={props.chosen}><Chip label={props.chosenLabel} tone="ok" small /></If>
        {props.tags}
      </View>
      <Text class="text-muted-foreground line-clamp-1" adjustsFontSizeToFit minimumFontScale={android ? 0.8 : 0.85} style={{ fontSize: android ? 11 : 9 }}>{props.stats}</Text>
    </View>
    <View class="flex-row items-center ml-2">
      {props.trailing}
      <If when={props.open}><InfoButton label={`${props.title} ${props.openLabel ?? ""}`} onPress={openPage} /></If>
    </View>
  </Button>;
}

export function InfoButton(props: { label: string; onPress: () => void }) {
  if (android) return MaterialIconButton({ get label() { return props.label; }, path: glyphs.info, onPress: () => props.onPress() });
  return <Button accessibilityLabel={props.label} onPress={props.onPress} class="size-8 items-center justify-center active:opacity-60">
    <Glyph path={glyphs.info} size={23} weight={1.46} color={token("accent-foreground")} />
  </Button>;
}

export function DragHandle(props: { handlers?: TouchProps; label: string }) {
  return <If when={props.handlers} else={<View class="w-10" />}>
    <View {...props.handlers!} accessibilityLabel={props.label} class="w-10 self-stretch items-center justify-center pl-1">
      <Glyph path={glyphs.grip} size={18} weight={3} color={token("faint")} />
    </View>
  </If>;
}

/** Rows a page that wraps another page adds after that page's own content; the pages inside it see none. */
export const PageTail = context<(() => JSX.Element) | null>(null);

export function CollapsingPage(props: { title: string; actions?: JSX.Element; back?: () => void; bottom: number; children: JSX.Element; scroll?: AnimatedValue;
  refresh?: () => Promise<unknown> | void }) {
  const tail = PageTail();
  const scroll = props.scroll ?? new AnimatedValue(0);
  const view = signal<ScrollRef | null>(null);
  const refreshing = signal(false);
  async function pull() {
    refreshing.set(true);
    try { await props.refresh?.(); feel.done(); } catch { feel.done("error"); } finally { refreshing.set(false); }
  }
  const offsetY = signal(0);
  const extent = signal({ content: Infinity, size: 0 });
  const height = signal(0);
  const insets = PageInsets();
  const besideList = DetailRoot();
  const top = () => insets.top();
  const header = () => android ? 64 : 54;
  const fade = (from: number, to: number, a: number, b: number) =>
    scroll.interpolate({ inputRange: [from, to], outputRange: [a, b], extrapolate: "clamp" });
  const under = signal(false);
  const edge = () => view() && under() ? { scrollEdgeElement: { scrollView: view()!, edge: "top" as const } } : undefined;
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
      <If when={android && !props.back}><LargeTitle title={props.title} /></If>
      <PageTail.Provider value={null}>{props.children}</PageTail.Provider>
      {tail?.()}
    </Scroll>
    </PageScroll.Provider>
    <If when={platform.os === "android"} else={<If when={platform.os !== "ios"}>
      <View class="absolute left-0 right-0 top-0" style={{ pointerEvents: "none", height: top() + header() + 24, backdropFilter: "blur(16px)",
        maskImage: "linear-gradient(#000 55%, #0000)", opacity: fade(0, 16, 0, 1) }} />
    </If>}>
      <View class="absolute left-0 right-0 top-0 bg-muted" style={{ pointerEvents: "none", height: top() + header(), opacity: fade(0, 16, 0, 1) }} />
    </If>
    <If when={android}>
      <View class="absolute top-0" style={{ pointerEvents: "box-none", height: top() + header(), left: insets.left(), right: insets.right() }}>
        <MaterialBar title={props.title} back={props.back} actions={props.actions} top={top()} titleOpacity={props.back ? 1 : fade(36, 64, 0, 1)}
          arrow={!besideList()} />
      </View>
    </If>
    <If when={!android}>
    <View class="absolute left-0 right-0 top-0" style={{ pointerEvents: "box-none", height: top() + header() - 6 }} ios={edge()}>
    <View class="absolute top-0 bottom-0" style={{ pointerEvents: "box-none", left: insets.left(), right: insets.right() }}>
      <If when={props.back} else={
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

export { FieldColumn, FieldLabel };

export function FieldCell(props: {
  label: string; value: string; placeholder?: string; onChange: (value: string) => void; divider?: boolean;
  keyboardType?: "default" | "url" | "number-pad"; mono?: boolean;
  masked?: boolean; unit?: string; onCommit?: () => void;
}) {
  if (android) return MaterialField(props);
  const shown = signal(false);
  return <View class="min-h-11 flex-row items-center gap-4 px-4">
    <If when={props.divider}><View class="absolute top-0 left-4 right-4 h-[0.5px] bg-separator" /></If>
    <FieldLabel text={props.label} class="text-foreground text-[17px]" />
    <Input class={`flex-1 h-11 text-foreground text-[17px] ${props.mono ? "font-mono" : ""}`} style={{ placeholderColor: token("faint") }} accessibilityLabel={props.label}
      value={props.value} placeholder={props.placeholder} keyboardType={props.keyboardType ?? "default"} autoCapitalize="none"
      masked={!!props.masked && !shown()} onChange={({ value }) => props.onChange(value)}
      onBlur={() => props.onCommit?.()} onSubmit={() => props.onCommit?.()} />
    <If when={props.unit}><Text class="text-muted-foreground text-[17px]">{props.unit!}</Text></If>
    <If when={props.masked}>
      <Button accessibilityLabel={shown() ? say(words.hide) : say(words.show)} onPress={() => shown.update(on => !on)}
        class="size-9 -mr-2 items-center justify-center active:opacity-60">
        <Glyph path={shown() ? glyphs.eyeOff : glyphs.eye} size={20} weight={1.6} color={token("muted-foreground")} />
      </Button>
    </If>
  </View>;
}

export function TextBlockCell(props: {
  label: string; value: string; placeholder?: string; onChange: (value: string) => void; divider?: boolean;
}) {
  if (android) return MaterialTextBlock(props);
  return <View class="flex-row items-start gap-4 px-4 py-2.5">
    <If when={props.divider}><View class="absolute top-0 left-4 right-4 h-[0.5px] bg-separator" /></If>
    <FieldLabel text={props.label} class="text-foreground text-[17px] leading-[22px]" />
    <Input multiline class="flex-1 min-h-16 text-foreground text-[13px] font-mono" style={{ placeholderColor: token("faint") }} accessibilityLabel={props.label} value={props.value}
      placeholder={props.placeholder} autoCapitalize="none" autoCorrect={false} onChange={({ value }) => props.onChange(value)} />
  </View>;
}

export function GlassGroup(props: { children: JSX.Element }) {
  if (android) return <View class="flex-row items-center">{props.children}</View>;
  return <View class="h-11 flex-row items-center px-1" style={liquid(22)}>{props.children}</View>;
}

export function BarIcon(props: { label: string; path: string; onPress: () => void; weight?: number }) {
  if (android) return MaterialButton({ get label() { return props.label; }, onPress: () => props.onPress(), round: true,
    children: <Glyph path={props.path} size={24} weight={2} color={token("foreground")} /> });
  return <Button accessibilityLabel={props.label} onPress={props.onPress} class={`size-10 rounded-full items-center justify-center ${press}`}>
    <Glyph path={props.path} size={21} weight={props.weight ?? 2.1} color={token("foreground")} />
  </Button>;
}

export interface Choice {
  title: string;
  note?: string | (() => string);
  options: ChoiceOption[] | (() => ChoiceOption[]);
  value: () => string;
  choose: (id: string) => void;
  selected?: (id: string) => boolean;
  actions?: ChoiceAction[] | (() => ChoiceAction[]);
}
export interface ChoiceOption { id: string; label: string; note?: string;
  detail?: string;
  disabled?: boolean }
export interface ChoiceAction { label: string; onPress: () => void; destructive?: boolean }

export function ChoicePage(props: { request: Choice; back: () => void; bottom: number }) {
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
