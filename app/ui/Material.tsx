import { Canvas, context, Path2D, reduceMotion, signal, Text, token, View, type ViewStyle } from "nsh";
import { Button, Dialog, Input, Radio, RadioGroup, Switch, Tab, Tabs } from "nsh/base";
import type { JSX } from "nsh/types";
import { say } from "../shared/strings/feedback";
import { Glyph } from "./Controls";
import { feel } from "./feel";
import { glyphs, Surface, type ActionVariant } from "./Mobile";

// The phone kit as Android draws it (D100–D104): Material 3 Expressive. The shared components in
// Mobile.tsx hand their Android look to the functions here, so every page gets it and iOS keeps its
// own untouched. Sizes are the M3 specs in dp: 48 dp touch targets, 56 dp list items, 40 dp
// segmented buttons, 56 dp buttons on the home card, a 52 × 32 switch; type from the M3 scale (title
// large 22, body large 16, body medium 14, label large 14, label small 11); colours from the theme's
// tokens (app/android/nsh.json), surfaces tonal rather than drawn with lines.

const words = { cancel: ["取消", "Cancel"], back: ["返回", "Back"], show: ["显示", "Show"], hide: ["隐藏", "Hide"] } as const;

/** Motion (DESIGN.md, Android): colours and fades are short effects; what moves follows a spring, the
 * M3 Expressive fast spatial one, critically damped so a control lands without bouncing. */
export const motion = {
  effect: 150,
  /** M3's standard easing. */ ease: "cubic-bezier(0.2, 0, 0, 1)" as const,
  /** M3 Expressive's fast spatial spring (stiffness 1400, damping ratio 0.9). */ spatial: "spring(1400, 67)" as const,
};

/** Material Symbols-style glyphs Android uses where its idiom differs from iOS's (24-unit strokes,
 * drawn at 24 dp with a 2 dp line, as Material Symbols Rounded at weight 400). */
export const symbols = {
  arrowBack: "M19 12H5 M11 18l-6-6 6-6",
  expandMore: "M7 10l5 5 5-5",
  chevronRight: "M10 7l5 5-5 5",
  openInNew: "M14 4h6v6 M20 4l-8 8 M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5",
};

/** Inside a top app bar: buttons there are plain icon and text buttons; elsewhere (over the home's
 * map) the same button floats on a tonal surface. */
export const InBar = context(false);

const ripple = { ripple: {} };
const roundRipple = { ripple: { borderless: true, radius: 20 } };

/** A floating surface over the map (the home's card, its buttons and labels): surface container,
 * opaque enough to read over any land, a level-2 shadow. */
export function floating(radius: number): ViewStyle {
  return { borderRadius: radius, backgroundColor: token("glass"), boxShadow: `0 2px 8px 0 ${token("shadow-strong")}` };
}

/** The M3 icon button (48 dp target, a 40 dp round state layer), or, off a bar, a small FAB-like
 * tonal button floating over content. Text buttons take `round={false}`. */
export function MaterialButton(props: { label: string; onPress: () => void; children: JSX.Element; round?: boolean; class?: string; testID?: string }) {
  const bar = InBar();
  return <If when={bar} else={
    <Button testID={props.testID} accessibilityLabel={props.label} onPress={props.onPress} android={{ ripple: {}, elevation: 3 }}
      class={`h-12 flex-row items-center justify-center ${props.round ? "w-12" : "px-4"} ${props.class ?? ""}`} style={floating(16)}>
      {props.children}
    </Button>
  }>
    <Button testID={props.testID} accessibilityLabel={props.label} onPress={props.onPress} android={props.round ? roundRipple : ripple}
      class={`h-12 min-w-12 rounded-full flex-row items-center justify-center ${props.round ? "w-12" : "px-3"} ${props.class ?? ""}`}>
      {props.children}
    </Button>
  </If>;
}

/** A top app bar's text action (保存, 导入, 完成): an M3 text button, dimmed while it can't run. */
export function MaterialTextButton(props: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean; dimmed?: boolean;
  testID?: string; tone?: "primary" | "danger" }) {
  return <Button testID={props.testID} accessibilityLabel={props.label} onPress={props.onPress} disabled={props.disabled || props.busy} android={ripple}
    hitSlop={{ top: 4, bottom: 4 }} class="h-10 min-w-12 px-3 rounded-full flex-row items-center justify-center disabled:opacity-40">
    <If when={props.busy} else={
      <Text class="text-[14px] font-medium" classList={{ "text-accent-foreground": !props.dimmed && props.tone !== "danger",
        "text-destructive": props.tone === "danger" && !props.dimmed, "text-faint": !!props.dimmed }}>{props.label}</Text>
    }>
      <View class="animate-spin"><Glyph path={glyphs.spinner} size={20} weight={2.4} color={token("accent-foreground")} /></View>
    </If>
  </Button>;
}

/** The back button of a pushed page's bar: Material's arrow. */
export function BackButton(props: { onPress: () => void }) {
  return <Button accessibilityLabel={say(words.back)} onPress={props.onPress} android={roundRipple} class="size-12 rounded-full items-center justify-center">
    <Glyph path={symbols.arrowBack} size={24} weight={2} color={token("foreground")} />
  </Button>;
}

/** The top app bar's row (64 dp): a pushed page's back arrow and its title (title large, 22), or a tab
 * page's title, which fades in as the large title under it scrolls away; its actions at the end. */
export function MaterialBar(props: { title: string; back?: () => void; actions?: JSX.Element; top: number; titleOpacity?: ViewStyle["opacity"];
  /** A pushed page beside the list it was opened from (D186): its title without the arrow, the list being its way back. */ arrow?: boolean }) {
  const arrow = () => !!props.back && props.arrow !== false;
  return <View class="absolute left-1 right-1 h-16 flex-row items-center" style={{ top: props.top, pointerEvents: "box-none" }}>
    <InBar.Provider value={true}>
      <If when={arrow()}><BackButton onPress={() => props.back?.()} /></If>
      <Text class="flex-1 text-foreground text-[22px] leading-7 line-clamp-1" role={props.back ? "header" : undefined}
        accessibilityElementsHidden={!props.back} style={{ marginLeft: arrow() ? 4 : 12, opacity: props.titleOpacity ?? 1 }}>{props.title}</Text>
      <If when={props.actions}><View class="flex-row items-center">{props.actions}</View></If>
    </InBar.Provider>
  </View>;
}

/** A tab page's large title (M3's medium flexible top app bar, headline medium 28), at the top of its
 * content: it scrolls up under the bar, whose small title then takes over. */
export function LargeTitle(props: { title: string }) {
  return <View class="px-4 pt-2 pb-5">
    <Text class="text-foreground text-[28px] leading-9 line-clamp-2" role="header">{props.title}</Text>
  </View>;
}

/** A group of list items (D101): a section title in the primary colour, then the items on one rounded
 * tonal container, split by 2 dp gaps instead of lines, then its note. In a dialog it is the plain list. */
export function MaterialGroup(props: { title?: string; note?: string; children: JSX.Element; class?: string }) {
  const plain = Surface() === "glass";
  return <View class={`${plain ? "" : "mx-4"} mb-6 ${props.class ?? ""}`}>
    <If when={props.title}><Text class="text-accent-foreground text-[14px] leading-5 font-medium px-4 pt-1 pb-2" role="header">{props.title!}</Text></If>
    <View class={plain ? "" : "overflow-hidden bg-list"} style={{ borderRadius: plain ? 0 : 20 }}>{props.children}</View>
    <If when={props.note}><Text class="text-muted-foreground text-[14px] leading-5 px-4 pt-2">{props.note!}</Text></If>
  </View>;
}

/** The 2 dp gap between items of a group (what a hairline is on iOS), in the page's colour. */
export function Gap() {
  return <If when={Surface() !== "glass"}><View class="absolute top-0 left-0 right-0 h-0.5 bg-background" /></If>;
}

/** A list pane beside the page it opened (D186): which of its rows that page came from, highlighted in the secondary
 * container, and telling it a row was pressed. Rows read it by their title. */
export const PaneSelection = context<{ chosen: () => string | null; choose: (title: string) => void } | null>(null);

/** An M3 list item: a leading icon or selection control, the headline (body large) and its supporting
 * text (body medium), a trailing control. A value that says where a setting stands is supporting text
 * under the headline, as Android's settings write it, unless a note already sits there. No chevrons:
 * Android's lists don't draw them. */
export function MaterialCell(props: {
  title: string; note?: string; value?: string; tile?: JSX.Element; trailing?: JSX.Element; external?: boolean;
  destructive?: boolean; accent?: boolean; divider?: boolean; onPress?: () => void; disabled?: boolean; label?: string;
  selected?: boolean; testID?: string; card?: boolean; mark?: JSX.Element;
}) {
  const below = () => !!props.value && !props.note;
  // In a list pane, the row whose page is open beside it (D186).
  const pane = PaneSelection();
  const chosen = () => !!pane && !!props.onPress && pane.chosen() === props.title;
  // A function, so each branch builds its own: one element moved between the branches loses its text
  // when the branch it left is disposed (an onPress that comes and goes switches the branch).
  const body = () => <>
    <If when={props.divider}><Gap /></If>
    <If when={props.mark}><View class="w-6 items-center justify-center">{props.mark}</View></If>
    {props.tile}
    <View class="flex-1 gap-0.5 py-3">
      <Text class="text-[16px] leading-6" style={{ fontWeight: props.card ? "500" : "400" }}
        classList={{ "text-destructive": !!props.destructive, "text-accent-foreground": !!props.accent && !props.destructive,
          "text-foreground": !props.destructive && !props.accent }}>{props.title}</Text>
      <If when={props.note}><Text class="text-muted-foreground leading-5" style={{ fontSize: props.card ? 12 : 14 }}>{props.note!}</Text></If>
      <If when={below()}><Text class="text-muted-foreground text-[14px] leading-5 line-clamp-2">{props.value!}</Text></If>
    </View>
    <If when={props.value && !below()}><Text class="text-muted-foreground text-[14px] line-clamp-1 shrink">{props.value!}</Text></If>
    {props.trailing}
    <If when={props.external}><Glyph path={symbols.openInNew} size={20} weight={2} color={token("muted-foreground")} /></If>
  </>;
  return <If when={props.onPress} else={<View class="min-h-14 flex-row items-center gap-4 pl-4 pr-5" classList={{ "opacity-40": !!props.disabled }}>{body()}</View>}>
    <Button testID={props.testID} onPress={() => { pane?.choose(props.title); props.onPress?.(); }} disabled={props.disabled} accessibilityLabel={props.label ?? props.title}
      selected={props.selected || chosen()} android={ripple} class="min-h-14 flex-row items-center gap-4 pl-4 pr-5 disabled:opacity-40"
      style={chosen() ? { backgroundColor: token("chip-on") } : undefined}>{body()}</Button>
  </If>;
}

/** A list item's leading icon: 24 dp, the outlined glyph in on-surface-variant (Android's lists carry no
 * coloured tiles); a larger one is a tonal circle. */
export function MaterialIcon(props: { path: string; size?: number }) {
  const size = () => props.size ?? 24;
  return <If when={size() > 32} else={
    <View class="size-6 items-center justify-center"><Glyph path={props.path} size={24} weight={1.8} color={token("muted-foreground")} /></View>
  }>
    <View class="rounded-full bg-accent items-center justify-center" style={{ width: size(), height: size() }}>
      <Glyph path={props.path} size={Math.round(size() * 0.5)} weight={2} color={token("accent-foreground")} />
    </View>
  </If>;
}

/** The M3 switch: a 52 × 32 track, outlined with a small thumb while off, filled with the primary colour
 * and a larger thumb while on; the thumb travels on the spatial spring. */
export function MaterialSwitch(props: { checked: boolean; label: string; onChange: (checked: boolean) => void; disabled?: boolean }) {
  // Off: a 16 dp thumb centred 16 dp in; on: 24 dp, centred 16 dp from the end. The track's 2 dp
  // border leaves 48 × 28 inside, so the thumb starts 6 dp in and moves 16 dp.
  return <Switch checked={props.checked} disabled={props.disabled} accessibilityLabel={props.label} hitSlop={8}
    onChange={({ checked }) => props.onChange(checked)}
    trackClass="w-[52px] h-8 rounded-full border-2 border-faint bg-track checked:bg-primary checked:border-primary justify-center disabled:opacity-40"
    trackStyle={{ transitionProperty: "colors", transitionDuration: reduceMotion() ? 0 : motion.effect }}
    thumbClass="ml-1.5 size-4 rounded-full bg-faint checked:size-6 checked:bg-primary-foreground checked:translate-x-4"
    thumbStyle={{ transitionProperty: "all", transitionTimingFunction: motion.spatial, transitionDuration: reduceMotion() ? 0 : 250 }} />;
}

/** The M3 radio button (one of several) or checkbox (any of several), 20 dp and 18 dp, in the
 * primary colour once chosen. */
export function MaterialMark(props: { checked: boolean; multiple?: boolean }) {
  const ring = () => token(props.checked ? "primary" : "muted-foreground");
  return <If when={props.multiple} else={
    <View class="size-5 rounded-full border-2 items-center justify-center" style={{ borderColor: ring() }}>
      <View class="size-2.5 rounded-full bg-primary" style={{ transform: [{ scale: props.checked ? 1 : 0 }],
        transitionProperty: "transform", transitionTimingFunction: motion.spatial, transitionDuration: reduceMotion() ? 0 : 200 }} />
    </View>
  }>
    <View class="size-[18px] rounded-[2px] border-2 items-center justify-center"
      style={{ borderColor: ring(), backgroundColor: props.checked ? token("primary") : "transparent",
        transitionProperty: "colors", transitionDuration: reduceMotion() ? 0 : motion.effect }}>
      <If when={props.checked}><Glyph path={glyphs.check} size={14} weight={2.6} color={token("primary-foreground")} /></If>
    </View>
  </If>;
}

/** M3 segmented buttons (the mode switch, a page's segments): one outlined 40 dp pill, the chosen
 * segment in the secondary container with a check before its label. */
export function SegmentedButtons<Value extends string>(props: {
  label: string; options: Record<Value, string>; value: Value; disabled: boolean; choose: (value: Value) => void;
}) {
  const keys = () => Object.keys(props.options) as Value[];
  return <RadioGroup axis="horizontal" accessibilityLabel={props.label} class="h-10 flex-row rounded-full border border-faint overflow-hidden"
    style={{ opacity: props.disabled ? 0.38 : 1 }}>
    <Each of={keys()}>{(value, index) => {
      const on = () => props.value === value();
      return <Radio checked={on()} disabled={props.disabled} accessibilityLabel={props.options[value()]} android={ripple} hitSlop={{ top: 4, bottom: 4 }}
        onChange={() => { feel.select(); props.choose(value()); }} class="flex-1 flex-row items-center justify-center gap-2 px-3"
        style={{ backgroundColor: on() ? token("chip-on") : "transparent", transitionProperty: "colors", transitionDuration: reduceMotion() ? 0 : motion.effect }}>
        <If when={index() > 0}><View class="absolute left-0 top-0 bottom-0 w-px bg-faint" /></If>
        <If when={on()}><Glyph path={glyphs.check} size={18} weight={2.2} color={token("foreground")} /></If>
        <Text class="text-foreground text-[14px] font-medium line-clamp-1">{props.options[value()]}</Text>
      </Radio>;
    }}</Each>
  </RadioGroup>;
}

/** The home card's actions as M3 Expressive medium buttons (56 dp, label 16): filled, tonal, or tonal
 * with the error colour; the corners tighten while pressed, as M3 Expressive buttons morph. */
export function MaterialAction(props: {
  label: string; variant: ActionVariant; onPress: () => void; icon?: string; busy?: boolean; disabled?: boolean;
  trailing?: string; accessibilityLabel?: string; class?: string; testID?: string;
}) {
  const fill = () => props.variant === "primary" ? token("primary") : props.variant === "danger" ? token("segment") : token("chip-on");
  const ink = () => token(props.variant === "primary" ? "primary-foreground" : props.variant === "danger" ? "destructive-label" : "foreground");
  return <Button testID={props.testID} accessibilityLabel={props.accessibilityLabel ?? props.label} accessibilityLiveRegion="polite"
    disabled={props.disabled} onPress={props.onPress} android={ripple}
    class={`h-14 px-6 rounded-[28px] active:rounded-[16px] flex-row items-center justify-center gap-2 disabled:opacity-40 ${props.class ?? ""}`}
    style={{ backgroundColor: fill(), transitionProperty: "all", transitionTimingFunction: motion.spatial, transitionDuration: reduceMotion() ? 0 : 200 }}>
    <If when={props.busy || props.icon}>
      <View class={props.busy ? "animate-spin" : ""}>
        <Glyph path={props.busy ? glyphs.spinner : props.icon!} size={22} weight={2} color={ink()} />
      </View>
    </If>
    <If when={props.label}><Text class="text-[16px] font-medium line-clamp-1 shrink" style={{ color: ink() }}>{props.label}</Text></If>
    <If when={props.trailing}><Text class="text-[16px] line-clamp-1" style={{ color: ink() }}>{props.trailing!}</Text></If>
  </Button>;
}

/** A confirmation as an M3 basic dialog (D102): centred, 28 dp corners on surface container high, its
 * icon, the headline (24) and what it does, any choices, then the text buttons at the end. A
 * destructive action is in the error colour. */
export function MaterialDialog(props: {
  open: boolean; title: string; message?: string; icon?: string; confirm: string; cancel?: string;
  destructive?: boolean; busy?: boolean; onClose: () => void; onConfirm: () => void; children?: JSX.Element;
}) {
  return <Dialog open={props.open} animation="fade" role="alertdialog" accessibilityLabel={props.title} accessibilityDescription={props.message}
    onOpenChange={({ open }) => { if (!open) props.onClose(); }} android={{ statusBarTranslucent: true }}
    backdropStyle={{ backgroundColor: token("scrim") }}
    class="m-auto w-[340px] max-w-[88%] px-6 pt-6 pb-5 gap-4" style={{ borderRadius: 28, backgroundColor: token("muted") }}>
    <Surface.Provider value="glass">
      <View class="gap-4" classList={{ "items-center": !!props.icon }}>
        <If when={props.icon}>
          <Glyph path={props.icon!} size={24} weight={2} color={token(props.destructive ? "destructive" : "accent-foreground")} />
        </If>
        <Text class="text-foreground text-[24px] leading-8" classList={{ "text-center": !!props.icon }} role="header">{props.title}</Text>
      </View>
      <If when={props.message}><Text class="text-muted-foreground text-[14px] leading-5">{props.message!}</Text></If>
      <If when={props.children}><View class="-mx-4">{props.children}</View></If>
      <View class="flex-row justify-end gap-2 pt-2 -mr-2">
        <MaterialTextButton label={props.cancel ?? say(words.cancel)} onPress={props.onClose} />
        <MaterialTextButton label={props.confirm} busy={props.busy} tone={props.destructive ? "danger" : "primary"} onPress={props.onConfirm} />
      </View>
    </Surface.Provider>
  </Dialog>;
}

/** A form's text field inside a group, as M3's filled field: its label (body small) over the text (body
 * large), the label and an indicator at the bottom in the primary colour while it is being edited. */
export function MaterialField(props: {
  label: string; value: string; placeholder?: string; onChange: (value: string) => void; divider?: boolean;
  keyboardType?: "default" | "url" | "number-pad"; mono?: boolean; masked?: boolean;
}) {
  const shown = signal(false);
  const focused = signal(false);
  return <View class="min-h-16 pl-4 pr-2 pt-2 pb-1 justify-center">
    <If when={props.divider}><Gap /></If>
    <Text class="text-[12px] leading-4" classList={{ "text-accent-foreground": focused(), "text-muted-foreground": !focused() }}>{props.label}</Text>
    <View class="flex-row items-center gap-1">
      <Input class={`flex-1 h-10 text-foreground text-[16px] ${props.mono ? "font-mono" : ""}`} accessibilityLabel={props.label}
        style={{ placeholderColor: token("faint") }}
        value={props.value} placeholder={props.placeholder} keyboardType={props.keyboardType ?? "default"} autoCapitalize="none"
        masked={!!props.masked && !shown()} onChange={({ value }) => props.onChange(value)}
        onFocus={() => focused.set(true)} onBlur={() => focused.set(false)} />
      <If when={props.masked}>
        <Button accessibilityLabel={shown() ? say(words.hide) : say(words.show)} onPress={() => shown.update(on => !on)} android={roundRipple}
          class="size-12 rounded-full items-center justify-center">
          <Glyph path={shown() ? glyphs.eyeOff : glyphs.eye} size={22} weight={1.8} color={token("muted-foreground")} />
        </Button>
      </If>
    </View>
    <View class="absolute left-0 right-0 bottom-0 h-0.5 bg-primary" style={{ opacity: focused() ? 1 : 0,
      transitionProperty: "opacity", transitionDuration: reduceMotion() ? 0 : motion.effect }} />
  </View>;
}

/** A field of several lines (a certificate, a key) as a filled text field: the label above, monospace text that grows
 * with what is pasted in, the 2 dp indicator in the primary colour while it is edited. */
export function MaterialTextBlock(props: {
  label: string; value: string; placeholder?: string; onChange: (value: string) => void; divider?: boolean;
}) {
  const focused = signal(false);
  return <View class="pl-4 pr-4 pt-2 pb-2">
    <If when={props.divider}><Gap /></If>
    <Text class="text-[12px] leading-4" classList={{ "text-accent-foreground": focused(), "text-muted-foreground": !focused() }}>{props.label}</Text>
    <Input multiline class="min-h-16 pt-1 text-foreground text-[14px] font-mono" accessibilityLabel={props.label} value={props.value}
      style={{ placeholderColor: token("faint") }}
      placeholder={props.placeholder} autoCapitalize="none" autoCorrect={false} onChange={({ value }) => props.onChange(value)}
      onFocus={() => focused.set(true)} onBlur={() => focused.set(false)} />
    <View class="absolute left-0 right-0 bottom-0 h-0.5 bg-primary" style={{ opacity: focused() ? 1 : 0,
      transitionProperty: "opacity", transitionDuration: reduceMotion() ? 0 : motion.effect }} />
  </View>;
}

/** A row's trailing icon button (ⓘ, update): 48 dp, on-surface-variant. */
export function MaterialIconButton(props: { label: string; path: string; onPress: () => void; disabled?: boolean; spinning?: boolean }) {
  return <Button accessibilityLabel={props.label} disabled={props.disabled} onPress={props.onPress} android={roundRipple}
    class="size-12 -my-1 rounded-full items-center justify-center">
    <View class={props.spinning ? "animate-spin" : ""}>
      <Glyph path={props.spinning ? glyphs.spinner : props.path} size={22} weight={1.8} color={token(props.spinning ? "accent-foreground" : "muted-foreground")} />
    </View>
  </Button>;
}

/** M3's assist chip (从剪贴板粘贴, 扫码): 32 dp, 8 dp corners, an outline, its icon in the primary colour. */
export function AssistChip(props: { label: string; icon: string; onPress: () => void }) {
  return <Button accessibilityLabel={props.label} onPress={props.onPress} android={ripple} hitSlop={8}
    class="h-8 rounded-lg border border-faint flex-row items-center gap-2 pl-2 pr-4">
    <Glyph path={props.icon} size={18} weight={2} color={token("accent-foreground")} />
    <Text class="text-foreground text-[14px] font-medium">{props.label}</Text>
  </Button>;
}

/** One destination of the navigation rail: its outlined glyph, and its selected glyph as the bottom bar's filled
 * icon draws it (what fills, what stays a line, a hole cut out by the even-odd rule). */
export interface RailItem { title: string; outline: string; selected: { fill?: string; stroke?: string; evenodd?: boolean } }

function RailGlyph(props: { item: RailItem; on: boolean; color: string }) {
  return <Canvas style={{ width: 24, height: 24 }} draw={(context, size) => {
    context.scale(size.width / 24, size.height / 24);
    context.strokeStyle = props.color;
    context.fillStyle = props.color;
    context.lineWidth = 2;
    context.lineJoin = "round";
    context.lineCap = "round";
    if (!props.on) { context.stroke(new Path2D(props.item.outline)); return; }
    const { fill, stroke, evenodd } = props.item.selected;
    if (fill) {
      const shape = new Path2D(fill);
      context.fill(shape, evenodd ? "evenodd" : "nonzero");
      context.stroke(shape);
    }
    if (stroke) context.stroke(new Path2D(stroke));
  }} />;
}

/** M3 Expressive's collapsed navigation rail (D186): 96 dp at the window's leading edge, on the page's surface, its
 * destinations from the top; each one's icon in a 56 × 32 active indicator over its label, as the bottom bar draws
 * them (the selected one filled and in the primary colour over the indicator at 12%). Screen readers hear a vertical
 * tab list; `left` is the safe area a phone turned sideways keeps under it. */
export function NavigationRail(props: { items: RailItem[]; selected: number; onChange: (index: number) => void; label: string;
  top: number; left?: number; testID?: string }) {
  const tint = () => token("primary").slice(0, 7);
  return <View class="h-full items-center bg-background" style={{ width: 96 + (props.left ?? 0), paddingLeft: props.left ?? 0, paddingTop: props.top + 20 }}>
    <Tabs testID={props.testID} orientation="vertical" accessibilityLabel={props.label} class="items-center gap-3">
      <Each of={props.items}>{(item, index) => {
        const on = () => props.selected === index();
        return <Tab selected={on()} accessibilityLabel={item().title} onPress={() => { if (!on()) feel.select(); props.onChange(index()); }}
          android={{ ripple: { borderless: true, radius: 30 } }} class="w-20 items-center gap-1 py-1">
          <View class="w-14 h-8 rounded-full items-center justify-center" style={{ backgroundColor: on() ? `${tint()}1F` : "transparent",
            transitionProperty: "colors", transitionDuration: reduceMotion() ? 0 : motion.effect }}>
            <RailGlyph item={item()} on={on()} color={on() ? tint() : token("muted-foreground")} />
          </View>
          <Text class="text-[12px] leading-4 font-medium line-clamp-1" style={{ color: on() ? tint() : token("muted-foreground") }}>{item().title}</Text>
        </Tab>;
      }}</Each>
    </Tabs>
  </View>;
}
