import { mount, View } from "nsh";
import { currentWindow } from "nsh/desktop";
import { TitleBar } from "nsh/base";
import { createDesktop } from "../shared/desktop/app";
import { Content, useSystem } from "../shared/desktop/Shell";
import { Sidebar } from "../shared/Sidebar";
import { macos } from "../ui/skins/macos";

// macOS (D120): the window's own title bar hidden, the traffic lights in the icon rail; the menu bar's menus
// and the menu bar extra come from the shell.
function App() {
  currentWindow().set({ minSize: { width: 760, height: 540 }, backdrop: "sidebar",
    titleBar: { style: "hidden", height: 40, controlsOffset: { x: 14, y: 14 } } });
  const app = createDesktop();
  useSystem(app);
  return <View class="flex-1 flex-row">
    <View class="w-20 shrink-0 bg-muted">
      <TitleBar class="h-10" />
      <Sidebar home={app.home} skin={macos} app={app} />
    </View>
    <View class="flex-1 min-w-0 bg-background"><Content app={app} skin={macos} /></View>
    <If when={app.home.tab() === 0}><TitleBar class="absolute top-0 right-0 h-10" style={{ left: 80 + macos.panel }} /></If>
  </View>;
}

mount(App);
