import { platform, safeArea, signal, View } from "nsh";
import { createNavStack, NavPage, NavStack } from "nsh/base";
import { Icon, TabBar } from "nsh/mobile";
import { icons } from "../../ui/Controls";
import { ChoicePage, type Choice } from "../../ui/Mobile";
import type { Skin } from "../../ui/skin";
import { MobileHome } from "../home/MobileHome";
import { MobileNodes } from "../home/MobileNodes";
import type { HomeState } from "../state";
import { zh } from "../zh";
import { Choose, Directory, SignIn, TwoFactor, type AccountRoute } from "./Account";
import { PhoneActivity } from "./Activity";
import { GroupPage, RulePage } from "./PlanEditor";
import { PhoneSettings } from "./Settings";
import { PhoneSubscriptions, SourcePage } from "./Subscriptions";

// The phone app, the same on iOS and Android (D22, D23): 首页 / 规则 / 活动 / 订阅 / 设置 in the
// system's tab bar, the node page, provider sign-in and choice pages pushed over them. iOS floats
// its tab bar over the content (Liquid Glass); Android's bottom navigation sits below it.

// The tabs, as indexes of zh.tabs (账号 lives inside 订阅, D23; 规则 opens from 活动 as 分流, D29),
// with SF Symbols for iOS and the app's vector icons for Android.
const tabs = [0, 2, 4, 5];
// 路由 (index 2) takes the branching arrows: where the traffic goes.
const symbols = ["shield", "arrow.triangle.branch", "arrow.triangle.branch", "person.crop.circle", "link", "gearshape"];
const vectors = [icons[0], icons[1], icons[1], icons[3], icons[4], icons[5]];
// Given both, NSH draws the vector: so iOS gets only its symbol, Android only the vector.
const tabIcons = symbols.map((symbol, index) => platform.os === "ios" ? <Icon symbol={symbol} />
  : <Icon svg={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="${vectors[index]}"/></svg>`} />);
// Read in a binding, so the titles follow a change of language.
const items = () => tabs.map(index => ({ title: zh.tabs[index], icon: tabIcons[index] }));

export function PhoneShell(props: { home: HomeState; skin: Skin }) {
  const home = props.home;
  const nav = createNavStack(["root"]);
  const choice = signal<Choice | null>(null);
  // What the plan editors open: a rule's index or a group's name, null for a new one.
  const rule = signal<number | null>(null);
  const group = signal<string | null>(null);
  const source = signal("");
  const choose = (request: Choice) => { choice.set(request); nav.push("choice"); };
  const floating = platform.os === "ios";
  // Room the pages leave at the bottom: over iOS's floating tab bar, or above Android's.
  const bottom = () => floating ? safeArea().bottom + 84 : 16;
  const nodes = (region?: number) => {
    home.query.set("");
    home.region.set(region ?? -1);
    nav.push("nodes");
  };
  const select = ({ index }: { index: number }) => {
    nav.popToRoot();
    home.tab.set(tabs[index]);
  };
  const push = (next: AccountRoute) => nav.push(next);
  const done = () => nav.popToRoot();
  return <View class="flex-1 bg-background">
    <NavStack class="flex-1" state={nav}>{route => {
      if (route === "nodes") return <NavPage headerVisible={false} title={zh.nodes}>
        <MobileNodes home={home} back={() => nav.pop()} bottom={bottom()} />
      </NavPage>;
      if (route === "choice") return <NavPage headerVisible={false}><ChoicePage request={choice()!} back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "rule") return <NavPage headerVisible={false}><RulePage index={rule()} back={() => nav.pop()} bottom={bottom()} choose={choose} /></NavPage>;
      if (route === "source") return <NavPage headerVisible={false}><SourcePage id={source()} back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "group") return <NavPage headerVisible={false}><GroupPage name={group()} back={() => nav.pop()} bottom={bottom()} choose={choose} /></NavPage>;
      if (route === "providers") return <NavPage headerVisible={false}><Directory bottom={bottom()} push={push} back={() => nav.pop()} /></NavPage>;
      if (route === "signin") return <NavPage headerVisible={false}><SignIn bottom={bottom()} push={push} back={() => nav.pop()} done={done} /></NavPage>;
      if (route === "twofactor") return <NavPage headerVisible={false}><TwoFactor bottom={bottom()} push={push} back={() => nav.pop()} done={done} /></NavPage>;
      if (route === "choose") return <NavPage headerVisible={false}><Choose bottom={bottom()} back={() => nav.pop()} done={done} /></NavPage>;
      return <NavPage headerVisible={false} headerBackTitle={zh.back}>
        <If when={home.tab() !== 0} else={
          <MobileHome home={home} skin={props.skin} bottom={floating ? safeArea().bottom + 66 : 16} nodes={nodes}
            subscriptions={() => select({ index: tabs.indexOf(4) })} addProvider={() => nav.push("providers")} choose={choose} />
        }>
          <If when={home.tab() !== 2} else={<PhoneActivity home={home} skin={props.skin} bottom={bottom()} choose={choose}
            openRule={index => { rule.set(index); nav.push("rule"); }} openGroup={name => { group.set(name); nav.push("group"); }} />}>
            <If when={home.tab() !== 4} else={<PhoneSubscriptions bottom={bottom()} addProvider={() => nav.push("providers")}
              openSource={id => { source.set(id); nav.push("source"); }} />}>
              <PhoneSettings skin={props.skin} bottom={bottom()} choose={choose} />
            </If>
          </If>
        </If>
      </NavPage>;
    }}</NavStack>
    <TabBar testID="phone-tabs" class={floating ? "absolute left-0 right-0 bottom-0" : ""} items={items()}
      selectedIndex={Math.max(0, tabs.indexOf(home.tab()))} onChange={select} />
  </View>;
}
