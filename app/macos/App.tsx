import { mount, View } from "nsh";
import { currentWindow } from "nsh/desktop";
import { TitleBar } from "nsh/base";
import { Home } from "../shared/Home";
import { Sidebar } from "../shared/Sidebar";
import { createHome } from "../shared/state";
import { macos } from "../ui/skins/macos";

function App() {
  currentWindow().set({ minSize: { width: 720, height: 520 }, backdrop: "sidebar",
    titleBar: { style: "hidden", height: 40, controlsOffset: { x: 14, y: 14 } } });
  const home = createHome();
  return <View class="flex-1 flex-row">
    <View class="w-20 shrink-0 bg-muted">
      <TitleBar class="h-10" />
      <Sidebar home={home} skin={macos} />
    </View>
    <Home home={home} skin={macos} />
    <TitleBar class="absolute top-0 right-0" style={{ left: 80 + macos.panel }} />
  </View>;
}

mount(App);
