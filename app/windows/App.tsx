import { mount, signal, Text, View, windowSize } from "nsh";
import { currentWindow } from "nsh/desktop";
import { TitleBar } from "nsh/base";
import { createDesktop } from "../shared/desktop/app";
import { Content, useSystem } from "../shared/desktop/Shell";
import { shell } from "../shared/desktop/strings";
import { Sidebar } from "../shared/Sidebar";
import { zh } from "../shared/zh";
import { Mark } from "../ui/Controls";
import { IconButton } from "../ui/Desktop";
import { windows } from "../ui/skins/windows";

// Windows 11 (D120): Mica under a TitleBar (back, the pane's toggle, the icon and name), the
// NavigationView's pane, expanded from 1008 points and compact below, and the content layer.
function NavigationView() {
  currentWindow().set({ minSize: { width: 640, height: 540 }, backdrop: "window", titleBar: { style: "hidden", height: 48 } });
  const app = createDesktop();
  useSystem(app);
  const toggled = signal(false);
  const compact = () => (windowSize().width < 1008) !== toggled();
  return <View class="flex-1 bg-muted">
    <TitleBar class="flex-row items-center gap-1 h-12 px-1">
      <IconButton label={shell.back} icon="chevronLeft" disabled={!app.canGoBack()} onPress={app.back} />
      <IconButton label={shell.toggleSidebar} icon="menu" onPress={() => toggled.set(!toggled())} />
      <View class="ml-2 mr-1"><Mark size={16} tile /></View>
      <Text class="text-foreground text-xs">{zh.brand}</Text>
    </TitleBar>
    <View class="flex-1 flex-row">
      <View style={{ width: compact() ? 52 : 216 }}><Sidebar home={app.home} skin={windows} compact={compact()} app={app} /></View>
      <View class="flex-1 min-w-0 rounded-tl-lg overflow-hidden border-t border-l border-foreground/10 bg-background"><Content app={app} skin={windows} /></View>
    </View>
  </View>;
}

mount(NavigationView);
