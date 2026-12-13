import { createMotion, effect, reduceMotion, signal, Text, token, View, type ViewStyle } from "nsh";
import { Button, Dialog, MenuButton, Progress, Radio, RadioGroup, Switch, type MenuButtonItem } from "nsh/base";
import type { JSX } from "nsh/types";
import { Glyph } from "./Controls";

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
  external: "M14 4h6v6 M20 4l-9 9 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  file: "M7 3h7l5 5v13H7z M14 3v5h5",
  more: "M6 12h.01 M12 12h.01 M18 12h.01",
  code: "M9 8l-4 4 4 4 M15 8l4 4-4 4",
  paste: "M9 4h6v3H9z M7 5H5v16h14V5h-2",
  scan: "M4 8V4h4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4 M4 12h16",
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

/** Glass content that opens the system's own pull-down menu (UIMenu; Liquid Glass on iOS 26). */
export function GlassMenu(props: {
  label: string; title?: string; items: MenuButtonItem[]; onSelect: (id: string) => void; children: JSX.Element; round?: boolean; class?: string;
}) {
  return <MenuButton accessibilityLabel={props.label} title={props.title} items={props.items} onSelect={({ id }) => props.onSelect(id)}
    class={`h-11 flex-row items-center justify-center ${props.round ? "w-11" : ""} ${props.class ?? ""}`} style={liquid(22)}>
    {props.children}
  </MenuButton>;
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
export function Group(props: { title?: string; note?: string; children: JSX.Element; class?: string }) {
  return <View class={`mx-4 mb-5 ${props.class ?? ""}`}>
    <If when={props.title}><Text class="text-muted-foreground text-[13px] font-medium mb-2">{props.title!}</Text></If>
    <View class="rounded-2xl overflow-hidden bg-list">{props.children}</View>
    <If when={props.note}><Text class="text-muted-foreground text-[13px] mt-2">{props.note!}</Text></If>
  </View>;
}

/** A small rounded icon tile: tinted (a system colour behind a white glyph) or plain (a field behind a muted glyph). */
export function IconTile(props: { path: string; tint?: string; size?: number }) {
  const size = () => props.size ?? 30;
  return <View class="items-center justify-center rounded-lg" style={{ width: size(), height: size(), backgroundColor: props.tint ?? token("field") }}>
    <Glyph path={props.path} size={size() * 0.6} weight={2} color={props.tint ? token("primary-foreground") : token("muted-foreground")} />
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
export function Toggle(props: { checked: boolean; label: string; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return <Switch checked={props.checked} disabled={props.disabled} accessibilityLabel={props.label}
    onChange={({ checked }) => props.onChange(checked)}
    trackClass="w-[51px] h-[31px] rounded-full bg-segment checked:bg-primary p-0.5 transition-colors duration-200 motion-reduce:transition-none disabled:opacity-40"
    thumbClass="size-[27px] rounded-full bg-white shadow checked:translate-x-5 transition-transform duration-200 motion-reduce:transition-none" />;
}

/** A row of a settings or form group: an optional tile, a title and its note, then a value, a control or a chevron. */
export function Cell(props: {
  title: string; note?: string; value?: string; tile?: JSX.Element; trailing?: JSX.Element; chevron?: boolean; external?: boolean;
  destructive?: boolean; accent?: boolean; divider?: boolean; onPress?: () => void; disabled?: boolean; label?: string;
}) {
  const body = <>
    <If when={props.divider}><View class="absolute top-0 right-0 h-[0.5px] bg-separator" style={{ left: props.tile ? 58 : 16 }} /></If>
    {props.tile}
    <View class="flex-1 gap-0.5 py-2.5">
      <Text class="text-[17px]" classList={{ "text-destructive": !!props.destructive, "text-accent-foreground": !!props.accent,
        "text-foreground": !props.destructive && !props.accent }}>{props.title}</Text>
      <If when={props.note}><Text class="text-muted-foreground text-[13px]">{props.note!}</Text></If>
    </View>
    <If when={props.value}><Text class="text-muted-foreground text-[17px] line-clamp-1 shrink">{props.value!}</Text></If>
    {props.trailing}
    <If when={props.chevron}><Glyph path={glyphs.forward} size={14} weight={2.4} color={token("faint")} /></If>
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
    class="flex-1 bg-background" accessibilityLabel={props.title}>
    <View class="flex-row items-center justify-between px-4 pt-5 pb-3">
      <GlassButton label={props.confirm ? "取消" : "关闭"} round onPress={props.onClose}>
        <Glyph path={glyphs.close} size={18} weight={2.4} color={token("foreground")} />
      </GlassButton>
      <View class="absolute left-16 right-16 items-center">
        <Text class="text-foreground text-[17px] font-semibold">{props.title}</Text>
        <If when={props.subtitle}><Text class="text-muted-foreground text-[12px]">{props.subtitle!}</Text></If>
      </View>
      <If when={props.onConfirm}>
        <Button accessibilityLabel={props.confirm ?? "完成"} disabled={props.canConfirm === false || props.busy} onPress={() => props.onConfirm?.()}
          class="size-11 rounded-full bg-primary items-center justify-center active:opacity-75 disabled:opacity-40">
          <Glyph path={props.busy ? glyphs.spinner : glyphs.check} size={20} weight={2.6} color={token("primary-foreground")} />
        </Button>
      </If>
    </View>
    {props.children}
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
