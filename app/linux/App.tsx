import { mount, View, windowSize } from "nsh";
import { currentWindow } from "nsh/desktop";
import { TitleBar } from "nsh/base";
import { Home } from "../shared/Home";
import { ServerHeader } from "../shared/Servers";
import { Sidebar } from "../shared/Sidebar";
import { createHome } from "../shared/state";
import { linux } from "../ui/skins/linux";

function App() {
  currentWindow().set({ minSize: { width: 620, height: 540 }, titleBar: { style: "hidden", height: 47 } });
  const home = createHome();
  const compact = () => windowSize().width < 900;
  return <View class="flex-1 flex-row bg-background">
    <View style={{ width: compact() ? 64 : 220 }}><Sidebar home={home} skin={linux} compact={compact()} /></View>
    <View class="flex-1">
      <TitleBar class="h-[47px] bg-muted">
        <If when={home.tab() === 0}><ServerHeader home={home} header /></If>
      </TitleBar>
      <Home home={home} skin={linux} />
    </View>
  </View>;
}

mount(App);
