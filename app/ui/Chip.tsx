import { platform, Text, View } from "nsh";

// The tag a phone puts on a row or a card (D36, D57): a state (已选, 已启用) with its tone's dot. Its own module so
// the shared rows (ui/Controls) use the very same tag (D182).
const android = platform.os === "android";

export type ChipTone = "ok" | "warn" | "bad" | "plain";

/** A status chip: a coloured dot and a word, on a field. `small` sits beside a card's title (D57),
 * lighter than it: 16 pt tall, 10 pt muted text. */
export function Chip(props: { label: string; tone?: ChipTone; small?: boolean }) {
  const dot = () => ({ ok: "bg-success", warn: "bg-warning", bad: "bg-destructive", plain: "" })[props.tone ?? "plain"];
  return <View class="rounded-full bg-field flex-row items-center gap-1" classList={{ "h-5 px-2": !props.small || android, "h-4 px-1.5": !!props.small && !android }}>
    <If when={props.tone && props.tone !== "plain"}><View class={`size-1.5 rounded-full ${dot()}`} /></If>
    <Text class="font-medium" classList={{ "text-foreground text-[12px]": !props.small, "text-muted-foreground": !!props.small }}
      style={props.small ? { fontSize: android ? 11 : 10 } : undefined}>{props.label}</Text>
  </View>;
}
