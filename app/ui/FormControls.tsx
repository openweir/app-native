import { platform, Scroll, Text, View } from "nsh";
import type { JSX } from "nsh/types";
import { Button, Dialog, Input, Select, Sheet, Switch } from "nsh/base";
import { feedback, type Skin } from "./skin";
import { android } from "./skins/android";
import { linux } from "./skins/linux";
import { macos } from "./skins/macos";
import { windows } from "./skins/windows";

export const skins = { android, linux, macos, windows };
export type Platform = keyof typeof skins;

export function Group(props: { skin: Skin; title: string; children?: JSX.Element }) {
  return <View class="gap-2">
    <Text class="text-foreground font-semibold android:text-accent-foreground">{props.title}</Text>
    <View class="overflow-hidden" style={{ borderRadius: props.skin.mobile ? 20 : props.skin.glass ? 10 : props.skin.radius,
      gap: props.skin.fluent ? 4 : 1 }}>{props.children}</View>
  </View>;
}

export function Row(props: { label: string; note?: string; children?: JSX.Element; warning?: boolean }) {
  return <View class="flex-row items-center gap-3 px-4 py-2 bg-card min-h-11 android:min-h-16" classList={{ "min-h-16 rounded-lg": platform.os === "windows" }}>
    <View class="flex-1 gap-1">
      <Text class="text-foreground text-sm android:text-base">{props.label}</Text>
      <If when={props.note}><Text class={props.warning ? "text-warning text-xs" : "text-muted-foreground text-xs"}>{props.note}</Text></If>
    </View>
    {props.children}
  </View>;
}

export function Toggle(props: { label: string; note?: string; checked: boolean; change: (checked: boolean) => void; warning?: boolean }) {
  return <Row label={props.label} note={props.note} warning={props.warning}>
    <Switch accessibilityLabel={props.label} checked={props.checked} onChange={({ checked }) => props.change(checked)}
      class={`min-h-8 android:min-h-12 min-w-12 items-center justify-center rounded-full ${feedback}`}
      trackClass="w-10 h-6 rounded-full bg-foreground/30 checked:bg-primary p-0.5" thumbClass="size-5 bg-primary-foreground rounded-full checked:translate-x-4" />
  </Row>;
}

export function Choice<Key extends string>(props: { label: string; options: Record<Key, string>; value: Key; change: (key: Key) => void }) {
  return <Select accessibilityLabel={props.label} value={props.value}
    items={Object.entries<string>(props.options).map(([value, title]) => ({ value, title }))}
    onChange={({ value }) => { if (value !== null) props.change(value as Key); }}
    popupClass="rounded-lg border border-border bg-card p-1" itemClass={`text-foreground px-3 py-2 rounded-md selected:bg-accent ${feedback}`}
    trigger={<View class={`rounded-md bg-foreground/5 min-h-8 android:min-h-12 justify-center px-3 ${feedback}`}>
      <Text class="text-foreground text-sm">{`${props.options[props.value]}  ▾`}</Text>
    </View>} />;
}

export function Field(props: { label: string; value: string; change: (text: string) => void; save?: () => void }) {
  return <Input accessibilityLabel={props.label} placeholder={props.label} value={props.value}
    class="rounded-lg bg-foreground/5 px-3 h-9 android:h-12 text-foreground focus:ring-2 focus:ring-ring"
    onChange={({ value }) => props.change(value)} onSubmit={() => props.save?.()} onBlur={() => props.save?.()} />;
}

export function Selectable(props: { label: string; selected?: boolean; press: () => void; children?: JSX.Element }) {
  return <Button accessibilityLabel={props.label} selected={props.selected} onPress={props.press} android={{ ripple: {} }}
    class={`px-3 py-2 min-h-9 android:min-h-12 justify-center rounded-lg ${feedback}`} classList={{ "bg-accent": !!props.selected }}>
    {props.children}
  </Button>;
}

export function Panel(props: { skin: Skin; title: string; close: () => void; children?: JSX.Element }) {
  if (props.skin.mobile) return <Sheet open closeOnSwipe accessibilityLabel={props.title} onOpenChange={({ open }) => { if (!open) props.close(); }}
    backdropClass="bg-foreground/20" popupClass="bg-card rounded-t-3xl p-5 max-h-[90%]">
    <Scroll><View class="gap-3 pb-6">{props.children}</View></Scroll>
  </Sheet>;
  return <Dialog open autoFocus accessibilityLabel={props.title} onOpenChange={() => props.close()} animation="fade"
    backdropClass="bg-foreground/20" class="bg-card border border-border p-5 w-[420px] max-w-[94%] max-h-[90%] self-center m-auto"
    style={{ borderRadius: props.skin.radius, glassEffect: props.skin.glass ? "regular" : undefined }}>
    <Scroll><View class="gap-3">{props.children}</View></Scroll>
  </Dialog>;
}
