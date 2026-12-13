import { host, platform, safeArea, signal, View, type JSX } from "nsh";
import { createNavStack, NavPage, NavStack } from "nsh/base";
import { Icon, TabBar } from "nsh/mobile";
import { icons } from "../../ui/Controls";
import { ChoicePage, type Choice } from "../../ui/Mobile";
import type { Skin } from "../../ui/skin";
import { MobileHome } from "../home/MobileHome";
import { MobileNodes, NodePage } from "../home/MobileNodes";
import type { Node } from "../fixtures/home";
import type { Rule } from "../state/plans";
import type { HomeState } from "../state";
import { zh } from "../zh";
import { Choose, Directory, ProviderPage, SignIn, TwoFactor, type AccountRoute } from "./Account";
import { ConnectionPage, type ConnectionDetail, PhoneActivity } from "./Activity";
import { PlanPage, RoutingTab } from "./Routing";
import { GroupPage, RulePage } from "./PlanEditor";
import { PlanNamePage, type PlanNaming } from "./Rules";
import { PhoneSettings } from "./Settings";
import { AddPage, AddTypePage, NodesImportPage, PhoneSubscriptions, SourceEditPage, SourcePage } from "./Subscriptions";

// The phone app, the same on iOS and Android (D22, D23, D47): 首页 / 规则 / 订阅 / 设置 in the system's
// tab bar; everything else is a page pushed over them (nodes, editors, forms, sign-in, choices,
// 连接与日志 from 设置), not a sheet (D32). iOS floats its tab bar over the content (Liquid Glass); Android's bottom
// navigation sits below it.

// The tabs, as indexes of zh.tabs (账号 lives inside 订阅, D23; 规则 is part of 分流, behind the home's
// top-right button, D34), with SF Symbols for iOS and the app's vector icons for Android.
const tabs = [0, 1, 4, 5];
const symbols = ["shield", "arrow.triangle.branch", "arrow.triangle.branch", "person.crop.circle", "link", "gearshape"];
const vectors = [icons[0], icons[1], icons[1], icons[3], icons[4], icons[5]];
// Given both, NSH draws the vector: so iOS gets only its symbol, Android only the vector.
const tabIcons = symbols.map((symbol, index) => platform.os === "ios" ? <Icon symbol={symbol} />
  : <Icon svg={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="${vectors[index]}"/></svg>`} />);
// Read in a binding, so the titles follow a change of language.
const items = () => tabs.map(index => ({ title: zh.tabs[index], icon: tabIcons[index] }));

export function PhoneShell(props: {
  home: HomeState; skin: Skin;
  /** A tablet's regular width (D62): the tabs along the top, the pages in a readable column. */ wide?: boolean;
  /** The home a wide window shows instead of the phone's (a split view of its own). */ wideHome?: () => JSX.Element;
}) {
  const home = props.home;
  const nav = createNavStack(["root"]);
  const choice = signal<Choice | null>(null);
  // What the plan editors open: a rule's index or a group's name, null for a new one.
  const rule = signal<number | null>(null);
  const group = signal<string | null>(null);
  const source = signal("");
  const provider = signal("");
  const node = signal<Node | null>(null);
  const newProtocol = signal("ss");
  const naming = signal<PlanNaming>("new");
  const planId = signal("default");
  const connection = signal<ConnectionDetail | null>(null);
  // A new rule's condition, when it comes from a connection (cleared for every other way in).
  const rulePrefill = signal<Partial<Rule> | null>(null);
  const openRule = (index: number | null) => { rulePrefill.set(null); rule.set(index); nav.push("rule"); };
  const ruleFor = (prefill: Partial<Rule>) => { rulePrefill.set(prefill); rule.set(null); nav.push("rule"); };
  const openGroup = (name: string | null) => { group.set(name); nav.push("group"); };
  const namePlan = (mode: PlanNaming) => { naming.set(mode); nav.push("plan-name"); };
  // What a scanned code filled in for 添加订阅 or 导入节点.
  const prefill = signal("");
  const openAdd = (value?: string) => { prefill.set(value ?? ""); nav.push("add"); };
  const openNodes = (value?: string) => { prefill.set(value ?? ""); nav.push("nodes-import"); };
  const choose = (request: Choice) => { choice.set(request); nav.push("choice"); };
  // iOS's tab bar floats over the pages at the bottom; a wide window has it along the top instead.
  const floating = () => platform.os === "ios" && !props.wide;
  // A test (or a debug launch) can open on a tab: the runner cannot press the system tab bar.
  if (typeof host.params.tab === "number") home.tab.set(host.params.tab as number);
  // Room the pages leave at the bottom: over iOS's floating tab bar, or above Android's.
  const bottom = () => floating() ? safeArea().bottom + 84 : props.wide ? safeArea().bottom + 16 : 16;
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
  // A wide window keeps the phone's pages and routes in a 720 pt column under its tabs; its home is its own.
  const tabBar = (id: string, at: string) => <TabBar testID={id} class={at} items={items()}
    selectedIndex={Math.max(0, tabs.indexOf(home.tab()))} onChange={select} />;
  return <View class="flex-1 bg-background">
    <If when={props.wide}>
      <View style={{ paddingTop: safeArea().top }}>{tabBar("pad-tabs", "h-12 w-full max-w-[720px] self-center my-3")}</View>
    </If>
    <If when={props.wide && home.tab() === 0 && props.wideHome} else={
    <View class="flex-1 w-full" classList={{ "max-w-[720px] self-center": !!props.wide }}>
    <NavStack class="flex-1" state={nav}>{route => {
      if (route === "nodes") return <NavPage headerVisible={false} title={zh.routing}>
        <MobileNodes home={home} back={() => nav.pop()} bottom={bottom()} choose={choose} subscriptions={() => select({ index: tabs.indexOf(4) })} />
      </NavPage>;
      if (route === "activity") return <NavPage headerVisible={false}><PhoneActivity home={home} skin={props.skin} bottom={bottom()} choose={choose}
        back={() => nav.pop()} openConnection={detail => { connection.set(detail); nav.push("connection"); }} /></NavPage>;
      if (route === "plan") return <NavPage headerVisible={false}><PlanPage id={planId()} back={() => nav.pop()} bottom={bottom()} choose={choose}
        openRule={openRule} openGroup={openGroup} namePlan={namePlan} /></NavPage>;
      if (route === "plan-name") return <NavPage headerVisible={false}><PlanNamePage mode={naming()} back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "connection") return <NavPage headerVisible={false}><ConnectionPage detail={connection()!} back={() => nav.pop()} bottom={bottom()} addRule={ruleFor} /></NavPage>;
      if (route === "node") return <NavPage headerVisible={false}><NodePage server={node()} protocol={newProtocol()} back={() => nav.pop()} bottom={bottom()} choose={choose} done={() => nav.popToRoot()} /></NavPage>;
      if (route === "choice") return <NavPage headerVisible={false}><ChoicePage request={choice()!} back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "rule") return <NavPage headerVisible={false}><RulePage index={rule()} prefill={rulePrefill()} back={() => nav.pop()} bottom={bottom()} choose={choose} /></NavPage>;
      if (route === "source") return <NavPage headerVisible={false}><SourcePage id={source()} back={() => nav.pop()} bottom={bottom()} openEdit={() => nav.push("source-edit")} /></NavPage>;
      if (route === "provider") return <NavPage headerVisible={false}><ProviderPage host={provider()} back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "source-edit") return <NavPage headerVisible={false}><SourceEditPage id={source()} back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "add-type") return <NavPage headerVisible={false}><AddTypePage back={() => nav.pop()} bottom={bottom()}
        addProvider={() => nav.push("providers")} openLink={() => openAdd()} openNodes={() => openNodes()} newNode={protocol => { node.set(null); newProtocol.set(protocol); nav.push("node"); }} /></NavPage>;
      if (route === "add") return <NavPage headerVisible={false}><AddPage prefill={prefill()} back={() => nav.pop()} done={() => nav.popToRoot()} bottom={bottom()} choose={choose}
        addProvider={() => nav.push("providers")} openNodes={() => openNodes()} /></NavPage>;
      if (route === "nodes-import") return <NavPage headerVisible={false}><NodesImportPage prefill={prefill()} back={() => nav.pop()} done={() => nav.popToRoot()} bottom={bottom()} /></NavPage>;
      if (route === "group") return <NavPage headerVisible={false}><GroupPage name={group()} back={() => nav.pop()} bottom={bottom()} choose={choose} /></NavPage>;
      if (route === "providers") return <NavPage headerVisible={false}><Directory bottom={bottom()} push={push} back={() => nav.pop()} /></NavPage>;
      if (route === "signin") return <NavPage headerVisible={false}><SignIn bottom={bottom()} push={push} back={() => nav.pop()} done={done} /></NavPage>;
      if (route === "twofactor") return <NavPage headerVisible={false}><TwoFactor bottom={bottom()} push={push} back={() => nav.pop()} done={done} /></NavPage>;
      if (route === "choose") return <NavPage headerVisible={false}><Choose bottom={bottom()} back={() => nav.pop()} done={done} /></NavPage>;
      return <NavPage headerVisible={false} headerBackTitle={zh.back}>
        <If when={home.tab() !== 0} else={
          <MobileHome home={home} skin={props.skin} bottom={floating() ? safeArea().bottom + 66 : 16} nodes={nodes}
            subscriptions={() => select({ index: tabs.indexOf(4) })} addProvider={() => nav.push("providers")} choose={choose}
            addSubscription={() => nav.push("add-type")} />
        }>
          <If when={home.tab() !== 1} else={<RoutingTab bottom={bottom()} namePlan={namePlan} openPlan={id => { planId.set(id); nav.push("plan"); }} />}>
            <If when={home.tab() !== 4} else={<PhoneSubscriptions bottom={bottom()} addProvider={() => nav.push("providers")}
              openSource={id => { source.set(id); nav.push("source"); }} openAdd={openAdd} openNodes={openNodes} openAddType={() => nav.push("add-type")}
              openProvider={host => { provider.set(host); nav.push("provider"); }} inspect={server => { node.set(server); nav.push("node"); }} />}>
              <PhoneSettings skin={props.skin} bottom={bottom()} choose={choose} openActivity={() => nav.push("activity")} />
            </If>
          </If>
        </If>
      </NavPage>;
    }}</NavStack>
    </View>
    }>{props.wideHome!()}</If>
    <If when={!props.wide}>{tabBar("phone-tabs", floating() ? "absolute left-0 right-0 bottom-0" : "")}</If>
  </View>;
}
