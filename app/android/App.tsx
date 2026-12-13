import { mount, safeArea, Text, View } from "nsh";
import { createNavStack, NavPage, NavStack } from "nsh/base";
import { Icon, TabBar } from "nsh/mobile";
import { Home } from "../shared/Home";
import { Servers } from "../shared/Servers";
import { createHome } from "../shared/state";
import { zh } from "../shared/zh";
import { Action, icons, Mark } from "../ui/Controls";
import { android } from "../ui/skins/android";

function App() {
  const home = createHome();
  const nav = createNavStack(["home"]);
  const change = () => nav.push("nodes");
  const back = () => nav.pop();
  const items = zh.tabs.slice(0, 5).map((title, index) => ({ title,
    icon: <Icon svg={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="none" stroke="black" stroke-width="2" d="${icons[index]}"/></svg>`} />,
  }));
  return <NavStack class="flex-1 bg-background" state={nav}>{route =>
    <NavPage headerVisible={false}>
      <View class="flex-1 bg-background" style={{ paddingTop: safeArea().top }}>
        <If when={route === "home"} else={<View class="flex-1"><Action label={zh.back} onPress={back} /><Servers home={home} skin={android} close={back} /></View>}>
          <Home home={home} skin={android} change={change} />
          <If when={home.tab() === 0}>
            <View class="absolute left-4 right-4 flex-row items-center h-16" style={{ top: safeArea().top }}>
              <View class="flex-row items-center h-11 rounded-full bg-card pl-1.5 pr-3 gap-2.5">
                <Mark size={32} /><Text class="text-foreground font-semibold">{zh.profile}</Text><Text class="text-muted-foreground">{zh.provider}</Text>
              </View>
              <View class="flex-1" />
              <View class="size-12 rounded-full bg-card items-center"><Action label={zh.nodes} icon="M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20 M2 12h20 M12 2q-9 10 0 20q9-10 0-20" onPress={change} /></View>
            </View>
          </If>
          <TabBar class="h-[88px] bg-muted" items={items} selectedIndex={home.tab()} onChange={({ index }) => home.tab.set(index)} />
        </If>
      </View>
    </NavPage>
  }</NavStack>;
}

mount(App);
