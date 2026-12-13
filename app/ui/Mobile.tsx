import { AnimatedValue, context, createMotion, effect, nativeComponent, platform, reduceMotion, safeArea, Scroll, signal, Text, token, View, type ViewStyle } from "nsh";
import { Button, Dialog, Input, Progress, Radio, RadioGroup, Switch, type MenuButtonItem } from "nsh/base";
import type { JSX, ScrollRef } from "nsh/types";
import { say } from "../shared/strings/feedback";
import { Glyph } from "./Controls";

// The few words the controls say themselves, [Chinese, English].
const words = { cancel: ["取消", "Cancel"], close: ["关闭", "Close"], done: ["完成", "Done"], back: ["返回", "Back"] } as const;

// The phone layer of the ui kit (iOS home board, Client-design-base): floating glass surfaces,
// round glass buttons, the mode switch and the card's 50 pt action buttons.

export const glyphs = {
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
  refresh: "M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7",
  sort: "M7 4v16 M3 8l4-4 4 4 M17 20V4 M13 16l4 4 4-4",
  play: "M7 5l12 7-12 7z",
  pause: "M8 5v14 M16 5v14",
  gear: "M12 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  person: "M12 12a4 4 0 1 0 0-8a4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0",
  key: "M15 9a3 3 0 1 0 0-6a3 3 0 0 0 0 6z M13 8l-9 9v3h3l1-1v-2h2v-2h2l1.5-1.5",
  laptop: "M5 5h14v10H5z M3 19h18",
  logout: "M15 4h4v16h-4 M10 8l-4 4 4 4 M6 12h10",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6",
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
  return { borderRadius: radius, borderCurve: "continuous", glassEffect: "regular", backdropFilter: "blur(24px) saturate(1.6)" };
}

const press = "active:opacity-75 focus-visible:ring-2 focus-visible:ring-ring transition-opacity duration-150 motion-reduce:transition-none";

export function GlassButton(props: { label: string; onPress: () => void; children: JSX.Element; round?: boolean; class?: string }) {
  return <Button accessibilityLabel={props.label} onPress={props.onPress}
    class={`h-11 flex-row items-center justify-center ${props.round ? "w-11" : ""} ${press} ${props.class ?? ""}`}
    style={liquid(22)}>
    {props.children}
  </Button>;
}

/** The mode switch: a tinted track and one raised thumb that slides to the chosen mode on a
 * spring, as the system tab bar's selection does (at once with reduced motion). */
export function ModeSwitch<Value extends string>(props: {
  label: string; options: Record<Value, string>; value: Value; disabled: boolean; choose: (value: Value) => void;
}) {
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
        transitionTimingFunction: "spring(380, 30)",
        transitionDuration: reduceMotion() ? 0 : 320,
      }} />
    </If>
    <RadioGroup axis="horizontal" accessibilityLabel={props.label} class="absolute inset-0 flex-row p-0.5">
      <Each of={keys()}>{value => {
        const on = () => props.value === value();
        return <Radio checked={on()} disabled={props.disabled} accessibilityLabel={props.options[value()]}
          onChange={() => props.choose(value())} class="flex-1 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-ring">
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

export type RowAccessory = "open" | "closed" | "check" | "none";

/** A row of a grouped list: 44 pt headers, 40 pt inset rows, a hairline above that starts at the text. */
export function ListRow(props: {
  title: string; detail?: string; inset: number; header?: boolean; strong?: boolean;
  leading?: JSX.Element; trailing?: JSX.Element; accessory?: RowAccessory; divider?: boolean;
  onPress?: () => void; disabled?: boolean; label?: string; expanded?: boolean; selected?: boolean;
}) {
  const accessory = () => props.accessory ?? "none";
  return <Button onPress={() => props.onPress?.()} disabled={props.disabled || !props.onPress}
    accessibilityLabel={props.label ?? [props.title, props.detail].filter(Boolean).join("，")}
    expanded={props.expanded} selected={props.selected}
    class="flex-row items-center gap-2 active:bg-foreground/5 focus-visible:bg-foreground/5 transition-colors duration-150 motion-reduce:transition-none"
    classList={{ "h-11 bg-list": !!props.header, "h-10 bg-list-inset": !props.header }}
    style={{ paddingLeft: props.inset, paddingRight: accessory() === "none" ? 21 : 16 }}>
    <If when={props.divider}>
      <View class="absolute top-0 right-0 h-[0.5px] bg-separator" style={{ left: props.inset }} />
    </If>
    {props.leading}
    <View class="flex-1 flex-row items-baseline gap-1.5">
      <Text class="text-foreground line-clamp-1"
        style={{ fontSize: props.header ? 17 : 16, fontWeight: props.header || props.strong ? "600" : props.leading ? "500" : "400" }}>{props.title}</Text>
      <If when={props.detail}><Text class="text-muted-foreground text-[12px] line-clamp-1 shrink">{props.detail!}</Text></If>
    </View>
    {props.trailing}
    <If when={accessory() !== "none"}>
      <If when={accessory() === "check"} else={
        <Glyph path={accessory() === "open" ? glyphs.up : glyphs.down} size={14} weight={2.4} color={token("faint")} />
      }>
        <Glyph path={glyphs.check} size={18} weight={2.6} color={token("primary")} />
      </If>
    </If>
  </Button>;
}

/** A tab's large title and the line under it, scrolling with the page (the boards' 34 pt title). */
export function PageTitle(props: { title: string; subtitle?: string; top: number }) {
  return <View class="px-5 gap-1 mb-5" style={{ paddingTop: props.top }}>
    <Text class="text-foreground text-[34px] font-bold" role="header">{props.title}</Text>
    <If when={props.subtitle}><Text class="text-muted-foreground text-[13px]">{props.subtitle!}</Text></If>
  </View>;
}

/** A titled group of rows on one rounded card, with an optional note under it. */
/** What a group sits on: the page, an opaque sheet (iOS raises its colours a level: rows a step
 * lighter in dark) or a Liquid Glass sheet (rows a translucent fill that follows the glass). */
const Surface = context<"page" | "sheet" | "glass">("page");

export function Group(props: { title?: string; note?: string; children: JSX.Element; class?: string }) {
  // iOS's inset grouped list: the header and footer start where the rows' text does (16pt in).
  const rows = { page: "bg-list", sheet: "bg-list-inset", glass: "bg-glass-fill" }[Surface()];
  return <View class={`mx-4 mb-7 ${props.class ?? ""}`}>
    <If when={props.title}><Text class="text-muted-foreground text-[13px] px-4 mb-1.5">{props.title!}</Text></If>
    <View class={`rounded-2xl overflow-hidden ${rows}`}>{props.children}</View>
    <If when={props.note}><Text class="text-muted-foreground text-[13px] px-4 mt-1.5">{props.note!}</Text></If>
  </View>;
}

/** A small rounded icon tile: tinted (a system colour behind a white glyph) or plain (a field behind a muted glyph). */
export function IconTile(props: { path: string; tint?: string; size?: number }) {
  // iOS Settings' icon: 29pt, a quarter of its size for the corner, a white glyph on a system colour.
  const size = () => props.size ?? 29;
  return <View class="items-center justify-center" style={{ width: size(), height: size(), borderRadius: Math.round(size() * 0.24), backgroundColor: props.tint ?? token("field") }}>
    <Glyph path={props.path} size={size() * 0.62} weight={2} color={props.tint ? token("primary-foreground") : token("muted-foreground")} />
  </View>;
}

export type ChipTone = "ok" | "warn" | "bad" | "plain";

/** A status chip: a coloured dot and a word, on a field. */
export function Chip(props: { label: string; tone?: ChipTone }) {
  const dot = () => ({ ok: "bg-success", warn: "bg-warning", bad: "bg-destructive", plain: "" })[props.tone ?? "plain"];
  return <View class="h-5 px-2 rounded-full bg-field flex-row items-center gap-1">
    <If when={props.tone && props.tone !== "plain"}><View class={`size-1.5 rounded-full ${dot()}`} /></If>
    <Text class="text-foreground text-[12px] font-medium">{props.label}</Text>
  </View>;
}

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
export function Cell(props: {
  title: string; note?: string; value?: string; tile?: JSX.Element; trailing?: JSX.Element; chevron?: boolean; external?: boolean;
  destructive?: boolean; accent?: boolean; divider?: boolean; onPress?: () => void; disabled?: boolean; label?: string;
}) {
  const body = <>
    <If when={props.divider}><View class="absolute top-0 right-0 h-[0.5px] bg-separator" style={{ left: props.tile ? 57 : 16 }} /></If>
    {props.tile}
    <View class="flex-1 gap-0.5 py-2.5">
      <Text class="text-[17px]" classList={{ "text-destructive": !!props.destructive, "text-accent-foreground": !!props.accent,
        "text-foreground": !props.destructive && !props.accent }}>{props.title}</Text>
      <If when={props.note}><Text class="text-muted-foreground text-[13px]">{props.note!}</Text></If>
    </View>
    <If when={props.value}><Text class="text-muted-foreground text-[17px] line-clamp-1 shrink">{props.value!}</Text></If>
    {props.trailing}
    <If when={props.chevron}><Glyph path={glyphs.forward} size={13} weight={2.6} color={token("faint")} /></If>
    <If when={props.external}><Glyph path={glyphs.external} size={14} weight={2.2} color={token("faint")} /></If>
  </>;
  return <If when={props.onPress} else={<View class="min-h-11 flex-row items-center gap-3 pl-4 pr-4">{body}</View>}>
    <Button onPress={() => props.onPress?.()} disabled={props.disabled} accessibilityLabel={props.label ?? props.title}
      class="min-h-11 flex-row items-center gap-3 pl-4 pr-4 active:bg-foreground/5 focus-visible:bg-foreground/5 disabled:opacity-40">{body}</Button>
  </If>;
}

/** A form sheet as the boards draw it: the system's sheet, a close button, the title and a confirm button. */
export function FormSheet(props: {
  open: boolean; title: string; subtitle?: string; confirm?: string; busy?: boolean; canConfirm?: boolean;
  onClose: () => void; onConfirm?: () => void; children: JSX.Element;
}) {
  return <Dialog open={props.open} presentation="pageSheet" grabber onOpenChange={({ open }) => { if (!open) props.onClose(); }}
    class="flex-1 bg-sheet" accessibilityLabel={props.title}>
    <Surface.Provider value="sheet">
    <View class="flex-row items-center justify-between px-4 pt-5 pb-3">
      <GlassButton label={say(props.confirm ? words.cancel : words.close)} round onPress={props.onClose}>
        <Glyph path={glyphs.close} size={18} weight={2.4} color={token("foreground")} />
      </GlassButton>
      <View class="absolute left-16 right-16 items-center">
        <Text class="text-foreground text-[17px] font-semibold">{props.title}</Text>
        <If when={props.subtitle}><Text class="text-muted-foreground text-[12px]">{props.subtitle!}</Text></If>
      </View>
      <If when={props.onConfirm}>
        <Button accessibilityLabel={props.confirm ?? say(words.done)} disabled={props.canConfirm === false || props.busy} onPress={() => props.onConfirm?.()}
          class="size-11 rounded-full bg-primary items-center justify-center active:opacity-75 disabled:opacity-40">
          <Glyph path={props.busy ? glyphs.spinner : glyphs.check} size={20} weight={2.6} color={token("primary-foreground")} />
        </Button>
      </If>
    </View>
    {props.children}
    </Surface.Provider>
  </Dialog>;
}

/** A decision that needs a yes, as an iOS bottom sheet: the system sheet at the height of its
 * content, an icon, the question and what it does, any choices, then 取消 and the action side by
 * side. A destructive action is red. The sheet follows its content's height as it changes. */
export function ConfirmSheet(props: {
  open: boolean; title: string; message?: string; icon?: string; tint?: string; confirm: string; cancel?: string;
  destructive?: boolean; busy?: boolean; onClose: () => void; onConfirm: () => void; children?: JSX.Element;
}) {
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

/** A choice of actions as an iOS bottom sheet instead of a pop-up menu: the system sheet (Liquid
 * Glass) at its content's height, the options as rows, and 取消 below. Choosing one closes it. */
export function OptionSheet(props: {
  open: boolean; title?: string; options: { id: string; label: string; icon?: string; note?: string }[];
  onSelect: (id: string) => void; onClose: () => void; cancel?: string;
}) {
  const height = signal(280);
  return <Dialog open={props.open} presentation="pageSheet" detents={[{ height: height() }]} grabber
    onOpenChange={({ open }) => { if (!open) props.onClose(); }} class="flex-1" accessibilityLabel={props.title ?? say(words.cancel)}>
    <View class="absolute left-0 right-0 top-0 bg-sheet-tint" style={{ height: height() + 1200, pointerEvents: "none" }} />
    <Surface.Provider value="glass">
    <View class="px-5 pt-6 pb-4 gap-4" onLayout={({ bounds }) => height.set(Math.ceil(bounds.size.height))}>
      <If when={props.title}><Text class="text-foreground text-[17px] font-semibold text-center" role="header">{props.title!}</Text></If>
      <Group class="mx-0 mb-0">
        <Each of={props.options}>{(option, index) =>
          <Cell title={option().label} note={option().note} divider={index() > 0}
            tile={option().icon ? <IconTile path={option().icon!} tint={token("primary")} /> : undefined}
            onPress={() => { props.onClose(); props.onSelect(option().id); }} />
        }</Each>
      </Group>
      <Button accessibilityLabel={props.cancel ?? say(words.cancel)} onPress={props.onClose}
        class="h-[52px] rounded-full bg-field items-center justify-center active:opacity-75 focus-visible:ring-2 focus-visible:ring-ring">
        <Text class="text-foreground text-[17px] font-semibold">{props.cancel ?? say(words.cancel)}</Text>
      </Button>
    </View>
    </Surface.Provider>
  </Dialog>;
}

/** A small pill button on a field (从剪贴板粘贴, 扫码). */
export function PillButton(props: { label: string; icon: string; onPress: () => void }) {
  return <Button accessibilityLabel={props.label} onPress={props.onPress}
    class="h-[34px] rounded-full bg-field flex-row items-center gap-1.5 px-3.5 active:opacity-75 focus-visible:ring-2 focus-visible:ring-ring">
    <Glyph path={props.icon} size={15} weight={2.2} color={token("foreground")} />
    <Text class="text-foreground text-[15px] font-semibold">{props.label}</Text>
  </Button>;
}

/** A tab's page under a large title on the row of its buttons; scrolling up shrinks the title where
 * it stands, with no bar behind it (the scroll offset drives it natively). A pushed page, with a
 * back button, has a small centred title instead. */
export function CollapsingPage(props: { title: string; actions?: JSX.Element; back?: () => void; bottom: number; children: JSX.Element; scroll?: AnimatedValue }) {
  const scroll = props.scroll ?? new AnimatedValue(0);
  const view = signal<ScrollRef | null>(null);
  const top = () => safeArea().top;
  const header = () => 54;
  const fade = (from: number, to: number, a: number, b: number) =>
    scroll.interpolate({ inputRange: [from, to], outputRange: [a, b], extrapolate: "clamp" });
  // The bar over the content: on iOS 26 the system's scroll edge effect takes its shape (content
  // scrolling under it blurs and fades, translucent, as in every iOS app); elsewhere a blur that
  // fades out downward stands in for it, showing once the content has scrolled.
  // The edge is the bar's only while content is under it: at rest nothing is covered or blurred.
  const under = signal(false);
  const edge = () => view() && under() ? { scrollEdgeElement: { scrollView: view()!, edge: "top" as const } } : undefined;
  return <View class="flex-1 bg-background">
    <Scroll class="flex-1" ref={ref => view.set(ref)} scrollValue={scroll} contentStyle={{ paddingTop: top() + header() + 10, paddingBottom: props.bottom + 16 }}
      onScroll={({ offset }) => under.set(offset.y > 4)}>
      {props.children}
    </Scroll>
    <If when={platform.os !== "ios"}>
      <View class="absolute left-0 right-0 top-0" style={{ pointerEvents: "none", height: top() + header() + 24, backdropFilter: "blur(16px)",
        maskImage: "linear-gradient(#000 55%, #0000)", opacity: fade(0, 16, 0, 1) }} />
    </If>
    {/* The bar ends at its row, above the content, so its edge effect only reaches content scrolled under it. */}
    <View class="absolute left-0 right-0 top-0" style={{ pointerEvents: "box-none", height: top() + header() - 6 }} ios={edge()}>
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
  </View>;
}

/** A form row with its label on the left and the text field on the right, as iOS forms put them. */
export function FieldCell(props: {
  label: string; value: string; placeholder?: string; onChange: (value: string) => void; divider?: boolean;
  keyboardType?: "default" | "url" | "number-pad"; mono?: boolean;
}) {
  return <View class="min-h-11 flex-row items-center gap-3 px-4">
    <If when={props.divider}><View class="absolute top-0 right-0 left-4 h-[0.5px] bg-separator" /></If>
    <Text class="text-foreground text-[17px]">{props.label}</Text>
    <Input class={`flex-1 h-11 text-muted-foreground text-[17px] text-right ${props.mono ? "font-mono" : ""}`} accessibilityLabel={props.label}
      value={props.value} placeholder={props.placeholder} keyboardType={props.keyboardType ?? "default"} autoCapitalize="none"
      onChange={({ value }) => props.onChange(value)} />
  </View>;
}

/** Bar buttons that belong together share one glass capsule, as iOS 26 groups them. */
export function GlassGroup(props: { children: JSX.Element }) {
  return <View class="h-11 flex-row items-center px-1" style={liquid(22)}>{props.children}</View>;
}

/** An icon button inside a GlassGroup. */
export function BarIcon(props: { label: string; path: string; onPress: () => void; weight?: number }) {
  return <Button accessibilityLabel={props.label} onPress={props.onPress} class={`size-10 rounded-full items-center justify-center ${press}`}>
    <Glyph path={props.path} size={21} weight={props.weight ?? 2.1} color={token("foreground")} />
  </Button>;
}

/** One value to pick, iOS-style: a page of its options with a check on the current one. */
export interface Choice {
  title: string;
  note?: string;
  /** The options, or a function of them when they change while the page is open. */
  options: ChoiceOption[] | (() => ChoiceOption[]);
  value: () => string;
  choose: (id: string) => void;
  /** Several may be checked: each press toggles one (choose), and `selected` says which are. */
  selected?: (id: string) => boolean;
  /** Rows of actions below the options (管理订阅, 新建方案…), each closing the page or not as it does. */
  actions?: ChoiceAction[] | (() => ChoiceAction[]);
}
export interface ChoiceOption { id: string; label: string; note?: string }
export interface ChoiceAction { label: string; onPress: () => void; destructive?: boolean }

/** The page a Choice opens on: choosing moves the check at once; back returns. */
export function ChoicePage(props: { request: Choice; back: () => void; bottom: number }) {
  const options = () => typeof props.request.options === "function" ? props.request.options() : props.request.options;
  const actions = () => typeof props.request.actions === "function" ? props.request.actions() : props.request.actions ?? [];
  return <CollapsingPage title={props.request.title} back={props.back} bottom={props.bottom}>
    <Group note={props.request.note}>
      <Each of={options()}>{(option, index) =>
        <Cell title={option().label} note={option().note} divider={index() > 0} onPress={() => props.request.choose(option().id)}
          trailing={<If when={props.request.selected ? props.request.selected(option().id) : props.request.value() === option().id}>
            <Glyph path={glyphs.check} size={18} weight={2.6} color={token("primary")} /></If>} />
      }</Each>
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
