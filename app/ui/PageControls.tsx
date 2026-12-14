import { type JSX, Scroll, Text, token, View, windowSize } from "nsh";
import { AlertDialog, Button, Dialog, Input, Switch } from "nsh/base";
import { android } from "./skins/android";
import { linux } from "./skins/linux";
import { macos } from "./skins/macos";
import { windows } from "./skins/windows";
import { feedback, type Skin } from "./skin";

export const platforms = { android, linux, macos, windows };
export interface PageProps { platform: keyof typeof platforms; language?: "zh" | "en" }

export function Command(props: {
  skin: Skin; label: string; id?: string; primary?: boolean; danger?: boolean; disabled?: boolean;
  wide?: boolean; onPress: () => void; caption?: string;
}) {
  return <Button testID={props.id} accessibilityLabel={props.label} disabled={props.disabled} onPress={props.onPress}
    android={{ ripple: {} }} class={`justify-center items-center px-3 disabled:opacity-50 ${feedback}`}
    classList={{ "bg-primary": !!props.primary, "flex-1": !!props.wide }}
    style={{ minHeight: props.skin.mobile ? 48 : props.skin.segment, borderRadius: props.skin.control }}>
    <Text class={props.primary ? "text-primary-foreground font-semibold" : props.danger ? "text-destructive" : "text-accent-foreground font-medium"}>{props.caption ?? props.label}</Text>
  </Button>;
}

export function Field(props: {
  label: string; value: string; change: (value: string) => void; masked?: boolean; multiline?: boolean;
  placeholder?: string; busy?: boolean; submit?: () => void; error?: string;
}) {
  return <View class="gap-1">
    <Text class="text-sm text-muted-foreground">{props.label}</Text>
    <Input testID={`field-${props.label}`} accessibilityLabel={props.label} value={props.value} placeholder={props.placeholder} masked={props.masked}
      style={{ placeholderColor: token("faint") }}
      autoCapitalize="none" readonly={props.busy} multiline={props.multiline} onSubmit={props.submit}
      class="px-3 rounded-lg text-foreground bg-foreground/5 border focus-visible:ring-2 focus-visible:ring-ring"
      classList={{ "border-destructive": !!props.error, "border-border": !props.error, "h-28": !!props.multiline, "h-9 android:h-12": !props.multiline }}
      onChange={({ value }) => props.change(value)} />
    <If when={props.error}><Text accessibilityLiveRegion="polite" class="text-destructive text-sm">{props.error}</Text></If>
  </View>;
}

export function Group(props: { skin: Skin; title?: string; children: JSX.Element }) {
  return <View class="gap-2">
    <If when={props.title}><Text role="header" class="font-semibold text-foreground">{props.title}</Text></If>
    <View class="overflow-hidden bg-card border border-border" style={{ borderRadius: props.skin.glass ? 12 : props.skin.radius }}>{props.children}</View>
  </View>;
}

export function Setting(props: { label: string; checked: boolean; disabled?: boolean; change: (checked: boolean) => void }) {
  return <Switch accessibilityLabel={props.label} checked={props.checked} disabled={props.disabled} onChange={({ checked }) => props.change(checked)}
    class={`flex-row items-center min-h-12 gap-3 ${feedback}`} trackClass="w-10 h-6 p-1 rounded-full bg-foreground/20 checked:bg-primary"
    thumbClass="w-4 h-4 rounded-full bg-white checked:translate-x-4">
    <Text class="text-foreground">{props.label}</Text>
  </Switch>;
}

export function Panel(props: { skin: Skin; title: string; close: () => void; children: JSX.Element; menu?: boolean; busy?: boolean }) {
  const narrow = () => props.skin.header && windowSize().width < 520;
  return <Dialog accessibilityLabel={props.title} animation={props.skin.mobile || narrow() ? "slide" : "fade"}
    closeOnBackdropPress={!props.busy} closeOnEscape={!props.busy} onOpenChange={() => props.close()}
    backdropClass="bg-foreground/10" class={`bg-card p-5 gap-4 border border-border shadow-lg max-h-full ${props.skin.mobile || narrow()
      ? props.menu || narrow() ? "mt-auto w-full rounded-t-3xl" : "flex-1 w-full" : "m-auto w-[460px] max-w-full"}`}
    style={{ borderRadius: props.skin.mobile || narrow() ? undefined : props.skin.radius }}>
    <Text role="header" class="text-xl font-semibold text-foreground">{props.title}</Text>
    <If when={props.skin.mobile && !props.menu} else={props.children}><Scroll class="flex-1">{props.children}</Scroll></If>
  </Dialog>;
}

export async function confirmRemoval(title: string, description: string, cancel: string, action: string) {
  const result = await AlertDialog.show({ title, description, closeOnEscape: true, actions: [
    { id: "cancel", label: cancel, role: "cancel" }, { id: "remove", label: action, role: "destructive" },
  ] });
  return result.action === "remove";
}
