import { host, View } from "nsh";
import { currentWindow } from "nsh/desktop";
import { TitleBar } from "nsh/base";
import { createDesktop } from "../shared/desktop/app";
import { Content, useSystem } from "../shared/desktop/Shell";
import { startDesktop } from "../shared/desktop/start";
import { HomeMap } from "../shared/Home";
import { Sidebar } from "../shared/Sidebar";
import { glass } from "../ui/Desktop";
import { macos } from "../ui/skins/macos";

// macOS (D120, D170): the window's own title bar hidden; the icon rail is a floating Liquid Glass panel inset from
// the window's edges, the traffic lights inside it. The home's map fills the window under it; the pages' background
// runs under it too. The menu bar's menus and the menu bar extra come from the shell.
const inset = 8;
const lead = 80 + inset;
function App() {
  currentWindow().set({ minSize: { width: 760, height: 540 }, backdrop: "sidebar",
    titleBar: { style: "hidden", height: 40, controlsOffset: { x: inset + 10, y: inset + 10 } } });
  const app = createDesktop();
  useSystem(app);
  const home = () => app.home.tab() === 0 && !host.params.gallery;
  return <View class="flex-1 flex-row bg-background">
    <If when={home()}><HomeMap app={app} skin={macos} lead={lead} /></If>
    <View class="shrink-0" style={{ width: lead, paddingLeft: inset, paddingVertical: inset }}>
      <View class="flex-1" style={glass(18)}>
        <TitleBar class="h-10" />
        <Sidebar home={app.home} skin={macos} app={app} />
      </View>
    </View>
    <View class="flex-1 min-w-0" style={home() ? { pointerEvents: "box-none" } : undefined}><Content app={app} skin={macos} /></View>
    <If when={home()}><TitleBar class="absolute top-0 right-0 h-10" style={{ left: lead + macos.panel + inset }} /></If>
  </View>;
}

startDesktop(App);
