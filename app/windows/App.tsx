import { mount, signal, Text, View, windowSize } from "nsh";
import { currentWindow } from "nsh/desktop";
import { TitleBar } from "nsh/base";
import { Home } from "../shared/Home";
import { Sidebar } from "../shared/Sidebar";
import { createHome } from "../shared/state";
import { zh } from "../shared/zh";
import { Action, Mark } from "../ui/Controls";
import { windows } from "../ui/skins/windows";

function NavigationView() {
  currentWindow().set({ minSize: { width: 620, height: 540 }, backdrop: "window", titleBar: { style: "hidden", height: 48 } });
  const home = createHome();
  const toggled = signal(false);
  const compact = () => (windowSize().width < 1008) !== toggled();
  return <View class="flex-1 bg-muted">
    <TitleBar class="items-center gap-2 h-12">
      <Action label={zh.menu} icon="M3 6h18 M3 12h18 M3 18h18" onPress={() => toggled.set(!toggled())} />
      <Mark size={20} tile />
      <Text class="text-foreground font-semibold">{zh.brand}</Text>
    </TitleBar>
    <View class="flex-1 flex-row">
      <View style={{ width: compact() ? 60 : 216 }}><Sidebar home={home} skin={windows} compact={compact()} /></View>
      <View class="flex-1 rounded-tl-lg overflow-hidden"><Home home={home} skin={windows} /></View>
    </View>
  </View>;
}

mount(NavigationView);
