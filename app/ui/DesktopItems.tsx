import { Image, signal, Text, token, View, type JSX } from "nsh";
import { Button as Pressable, Progress } from "nsh/base";
import type { ContextMenuEvent } from "nsh/types";
import { Glyph } from "./Controls";
import { Icon, metrics as scale, os, type Tone } from "./Desktop";
import type { IconName } from "./icons";

// The desktops' `ui` layer, continued (D120): the parts of a list of items the settings rows don't cover —
// an item with its title, badges, lines and a meter; the chevron that opens it in place; a usage meter; a
// spinner; a provider's logo tile. Each draws the platform's look by `os`, as Desktop.tsx does.

const wash = "hover:bg-foreground/5 active:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring transition-colors duration-150 motion-reduce:transition-none";
const toneText: Record<Tone, string> = {
  foreground: "text-foreground", muted: "text-muted-foreground", accent: "text-accent-foreground", primary: "text-primary", destructive: "text-destructive",
  success: "text-success", warning: "text-warning", info: "text-info", inverse: "text-primary-foreground",
};

/** A line under an item's title: muted by default, a state's tone where it says one (a failed update). */
export interface ItemLine { text: string; tone?: Tone; mono?: boolean }

/** One item of a list (a subscription, a node, an account): its leading part, its title with badges beside
 * it, lines under it, a meter (under the lines on macOS, before the trailing part elsewhere) and its trailing
 * controls. With `onPress` the whole row is a button; `nested` rows sit under an opened item, indented to
 * its title. Rows divide with the platform's hairline (inset on macOS, full width in Fluent and libadwaita). */
export function ItemRow(props: {
  title: string; badges?: JSX.Element; lines?: ItemLine[]; meter?: JSX.Element; leading?: JSX.Element; trailing?: JSX.Element;
  onPress?: () => void; onContextMenu?: (event: ContextMenuEvent) => void; describe?: string; id?: string; nested?: boolean;
  /** Points the row's content starts further in. */ indent?: number;
  /** The leading part sits in the disclosure's lane, so titles line up with the opened items' around it. */ lane?: boolean;
  disabled?: boolean; selected?: boolean; chevron?: boolean; strong?: boolean; expanded?: boolean;
}) {
  const tall = () => (props.lines?.length ?? 0) > 0;
  const weight = () => props.strong === false ? "" : os === "linux" ? "font-bold" : os === "windows" ? "font-semibold" : "font-medium";
  // Nested rows (an opened item's nodes) are a step denser than the items around them.
  const pad = () => ({ paddingLeft: scale.inset + (props.indent ?? 0), paddingRight: os === "macos" ? 10 : scale.inset,
    paddingVertical: props.nested ? (os === "macos" ? 5 : 6) : os === "macos" ? 8 : 10,
    minHeight: props.nested ? scale.row : tall() ? scale.tall : scale.row, gap: os === "windows" ? 14 : 12 });
  const body = () => <>
    <View class="absolute top-0 h-px bg-foreground/10" style={{ left: os === "macos" ? scale.inset : 0, right: os === "macos" ? scale.inset : 0 }} />
    <If when={props.lane} else={props.leading}>
      <View class="items-center justify-center shrink-0" style={{ width: lane }}>{props.leading}</View>
    </If>
    <View class="flex-1 min-w-0" style={{ gap: props.nested ? 0 : os === "macos" ? 2 : 3, opacity: props.disabled ? 0.5 : 1 }}>
      <View class="flex-row items-center gap-2" style={{ minHeight: os === "linux" ? 22 : 20 }}>
        <Text class={`text-foreground shrink ${weight()}`} style={{ fontSize: scale.body, numberOfLines: 1 }}>{props.title}</Text>
        {props.badges}
      </View>
      <Each of={props.lines ?? []}>{line =>
        <Text class={`${toneText[line().tone ?? "muted"]} ${line().mono ? "font-mono" : ""}`} style={{ fontSize: scale.small, numberOfLines: 2 }}>{line().text}</Text>
      }</Each>
      <If when={props.meter && os === "macos"}><View class="pt-1" style={{ width: 300, maxWidth: "100%" }}>{props.meter}</View></If>
    </View>
    <If when={props.meter && os !== "macos"}><View class="shrink-0" style={{ width: os === "windows" ? 96 : 80 }}>{props.meter}</View></If>
    <If when={props.trailing}><View class="flex-row items-center gap-1 shrink-0">{props.trailing}</View></If>
    <If when={props.chevron}><Icon name="chevronRight" size={os === "linux" ? 16 : 13} tone="muted" /></If>
  </>;
  return <If when={props.onPress} else={
    <View testID={props.id} class="flex-row items-center" classList={{ "bg-foreground/5": !!props.nested }} style={pad()} onContextMenu={props.onContextMenu}>{body()}</View>
  }>
    <Pressable testID={props.id} accessibilityLabel={props.describe ?? [props.title, ...(props.lines ?? []).map(line => line.text)].join("，")}
      disabled={props.disabled} selected={props.selected} expanded={props.expanded} onPress={() => props.onPress?.()} onContextMenu={props.onContextMenu}
      class={`flex-row items-center ${wash}`} classList={{ "bg-foreground/5": !!props.nested, "bg-accent": !!props.selected }} style={pad()}>{body()}</Pressable>
  </If>;
}

/** The width of the disclosure's lane at an item's front. */
const lane = os === "macos" ? 20 : 28;

/** The chevron at an item's front that opens it in place: right when closed, turned down when open. */
export function Disclosure(props: { label: string; open: boolean; onPress: () => void; id?: string }) {
  const side = () => lane;
  return <Pressable testID={props.id} accessibilityLabel={props.label} expanded={props.open} onPress={props.onPress}
    class={`items-center justify-center shrink-0 ${wash}`} style={{ width: side(), height: side(), borderRadius: scale.round }}>
    <View class="transition-transform duration-150 motion-reduce:transition-none" classList={{ "rotate-90": props.open }}>
      <Icon name="chevronRight" size={os === "macos" ? 12 : 14} tone="muted" weight={2.2} />
    </View>
  </Pressable>;
}

/** How much of something is used (a subscription's traffic): macOS's and libadwaita's level bar, Fluent's thin
 * progress line. Warns from 90 %. */
export function Meter(props: { value: number; label: string; warn?: boolean }) {
  const high = () => props.warn || props.value >= 90;
  const height = () => os === "windows" ? 3 : os === "linux" ? 6 : 5;
  return <Progress value={props.value} accessibilityLabel={props.label} class="w-full"
    trackClass={`w-full rounded-full ${os === "windows" ? "bg-foreground/20" : "bg-foreground/10"}`} trackStyle={{ height: height() }}
    indicatorClass={`rounded-full ${high() ? "bg-warning" : "bg-primary"}`} indicatorStyle={{ height: height() }} />;
}

/** Work under way (an update, a sign-in): a turning arc, still when the user asks for less motion. */
export function Spinner(props: { label: string; size?: number; tone?: "muted" | "accent"; /** A square it sits centred in (a button's place). */ box?: number }) {
  return <View role="progressbar" accessibilityLabel={props.label} class="items-center justify-center" style={{ width: props.box, height: props.box }}>
    <View class="animate-spin motion-reduce:animate-none">
      <Glyph path="M21 12a9 9 0 1 1-9-9" size={props.size ?? (os === "macos" ? 13 : 16)} weight={2.4} color={token(props.tone === "accent" ? "accent-foreground" : "muted-foreground")} />
    </View>
  </View>;
}

/** A provider's logo: its own image when the business layer has it (`image`, state/logos.ts), else its
 * mark where it has one (bare on macOS, on the accent tile in Fluent and libadwaita), else its initial on a
 * neutral tile. The mark or initial stays until the image has loaded, and comes back if it fails. */
export function Avatar(props: { initial: string; icon?: IconName; image?: string; size?: number }) {
  const size = () => props.size ?? (os === "windows" ? 36 : os === "linux" ? 39 : 34);
  const radius = () => os === "macos" ? 8 : size() * 0.24;
  const failed = signal<string | null>(null);
  const loaded = signal<string | null>(null);
  const image = () => props.image && failed() !== props.image ? props.image : undefined;
  const shown = () => !!image() && loaded() === image();
  return <View style={{ width: size(), height: size() }}>
    <If when={!shown()}>
      <If when={props.icon} else={
        <View class="items-center justify-center bg-foreground/10" style={{ width: size(), height: size(), borderRadius: radius() }}>
          <Text class="text-foreground font-semibold" style={{ fontSize: Math.round(size() * 0.4) }}>{props.initial}</Text>
        </View>
      }>
        <View class="items-center justify-center" classList={{ "bg-primary": os !== "macos" }}
          style={{ width: size(), height: size(), borderRadius: size() * 0.24 }}>
          <Icon name={props.icon!} size={Math.round(size() * (os === "macos" ? 0.9 : 0.55))} tone={os === "macos" ? "foreground" : "inverse"} />
        </View>
      </If>
    </If>
    <If when={image()}>
      <Image src={image()!} onLoad={() => loaded.set(props.image ?? null)} onError={() => failed.set(props.image ?? null)} class="absolute inset-0"
        style={{ width: size(), height: size(), borderRadius: radius(), objectFit: "contain", opacity: shown() ? 1 : 0 }} />
    </If>
  </View>;
}
