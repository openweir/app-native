import { Text, View } from "nsh";
import { Button } from "nsh/base";
import { Glyph, icons, Mark } from "../ui/Controls";
import { feedback, type Skin } from "../ui/skin";
import type { HomeState } from "./state";
import { zh } from "./zh";

export function Sidebar(props: { home: HomeState; skin: Skin; compact?: boolean }) {
  const skin = props.skin;
  const rail = skin.rail;
  return <View class="flex-1 bg-muted" style={{ paddingHorizontal: rail ? 8 : skin.fluent ? 4 : 6,
    paddingTop: skin.fluent ? 4 : 0, paddingBottom: rail ? 10 : skin.fluent ? 8 : 6, gap: skin.fluent ? 4 : 2 }}>
    <If when={rail}><View class="self-center mt-1 mb-2.5"><Mark size={36} /></View></If>
    <If when={!props.compact && skin.header}>
      <View class="flex-row items-center gap-2 px-1.5 h-[47px] mb-1">
        <Mark size={24} tile /><Text class="text-foreground font-bold">{zh.brand}</Text>
      </View>
    </If>
    <Each of={zh.tabs}>{(title, index) => {
      const active = () => props.home.tab() === index();
      return <Button accessibilityLabel={title()} onPress={() => props.home.tab.set(index())} selected={active()}
        class={`${rail ? "gap-1 justify-center" : skin.fluent ? "flex-row gap-4 px-3" : "flex-row gap-3 px-3"} items-center ${feedback}`}
        style={{ minHeight: rail ? 51 : skin.fluent ? 36 : 40, borderRadius: rail ? 10 : skin.fluent ? 4 : 6 }}
        classList={{ "mt-auto": index() === 5, "bg-foreground/10": active(), "justify-center": !!props.compact }}>
        <If when={skin.fluent && active()}><View class="absolute left-0 h-4 w-[3px] rounded-full bg-accent-foreground" /></If>
        <Glyph path={icons[index()]} active={rail || active()} size={rail ? 19 : 18} />
        <If when={!props.compact}><Text class={active() ? "text-foreground font-semibold" : "text-muted-foreground"} style={{ fontSize: rail ? 11 : 14 }}>{title()}</Text></If>
      </Button>;
    }}</Each>
  </View>;
}
