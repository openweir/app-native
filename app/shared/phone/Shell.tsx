import { cleanup, effect, host, platform, safeArea, signal, UrlScheme, View, type JSX } from "nsh";
import { tunnelStore } from "../state/tunnel";
import { diagnosticsStore } from "../state/diagnostics";
import { chosenProfile, profiles, useProfile } from "../home/profiles";
import { readLink } from "../links";
import { createNavStack, NavPage, NavStack } from "nsh/base";
import { Icon, TabBar } from "nsh/mobile";
import { icons } from "../../ui/Controls";
import { ChoicePage, type Choice } from "../../ui/Mobile";
import type { Skin } from "../../ui/skin";
import { MobileHome } from "../home/MobileHome";
import { MobileNodes, NodePage, NodeGroupPage } from "../home/MobileNodes";
import { LiveGroupPage, LiveNodes } from "../home/LiveNodes";
import type { Node } from "../fixtures/home";
import type { Rule } from "../state/plans";
import type { HomeState } from "../state";
import { zh } from "../zh";
import { Choose, Directory, ProviderPage, SignIn, TwoFactor, type AccountRoute } from "./Account";
import { ConnectionPage, type ConnectionDetail, PhoneActivity } from "./Activity";
import { PlanPage, RoutingTab } from "./Routing";
import { GroupPage, RulePage } from "./PlanEditor";
import { PlanNamePage, type PlanNaming } from "./Rules";
import { AboutPage, SchemesPage, BackupPage, LatencyPage, LicencesPage, LookPage, ResetPage, NotificationsPage, PhoneSettings, ReleaseNotesPage, UpdatesPage } from "./Settings";
import { DnsEntryPage, DnsPage } from "./Dns";
import { DiagnosticsPage } from "./Diagnostics";
import { FakeIpPage, FrontProxyPage, OnDemandPage, OnDemandRulePage, ProxyPage, ProxySharePage, TcpPage, TunnelOptionsPage, UdpPage } from "./Tunnel";
import { ExitsPage, GatePage, NetworkPage, NetworksPage, WarpPage } from "./Networks";
import { networkStore } from "../state/networks";
import { createSettings } from "../state/settings";
import type { DnsList } from "../state/dns";
import { AddPage, AddTypePage, NodesImportPage, PhoneSubscriptions, SourceEditPage, SourcePage } from "./Subscriptions";
import { PerAppPage } from "./PerApp";

// The phone app, the same on iOS and Android (D22, D23, D47): 首页 / 规则 / 订阅 / 设置 in the system's
// tab bar; everything else is a page pushed over them (nodes, editors, forms, sign-in, choices,
// 连接与日志 from 设置), not a sheet (D32). iOS floats its tab bar over the content (Liquid Glass); Android's bottom
// navigation sits below it.

// The tabs, as indexes of zh.tabs (账号 lives inside 订阅, D23; 规则 is part of 分流, behind the home's
// top-right button, D34), with SF Symbols for iOS and the app's vector icons for Android.
const tabs = [0, 1, 4, 5];
// Both platforms alike (D83): outlined, and filled while selected. 规则 is a signpost on iOS (which way
// traffic goes); 订阅's link has no filled form, so only the tint marks it.
const symbols = ["shield", "signpost.right.and.left", "waveform.path.ecg", "person.crop.circle", "link", "gearshape"];
const filledSymbols = ["shield.fill", "signpost.right.and.left.fill", "waveform.path.ecg", "person.crop.circle.fill", "link", "gearshape.fill"];
const vectors = [icons[0], icons[1], icons[2], icons[3], icons[4], icons[5]];
const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>`;
const line = `fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
const solid = `fill="black" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
// Android's own vectors, filled the same way. The gear keeps its hub open (even-odd).
const gear = icons[5].replace(/^M12 15a3 3 0 1 0 0-6a3 3 0 1 0 0 6 /, "");
const filled = [
  svg(`<path ${solid} d="${icons[0]}"/>`),
  svg(`<path ${line} d="M6 3v12 M18 9a9 9 0 0 1-9 9"/><circle ${solid} cx="18" cy="6" r="3"/><circle ${solid} cx="6" cy="18" r="3"/>`),
  svg(`<path ${line} d="${icons[2]}"/>`),
  svg(`<path ${solid} d="${icons[3]}"/>`),
  svg(`<path ${line} d="${icons[4]}"/>`),
  svg(`<path ${solid} fill-rule="evenodd" d="${gear} M12 16.2a4.2 4.2 0 1 0 0-8.4a4.2 4.2 0 1 0 0 8.4"/>`),
];
// Given both, NSH draws the vector: so iOS gets only its symbol, Android only the vector.
const tabIcons = symbols.map((symbol, index) => platform.os === "ios" ? <Icon symbol={symbol} />
  : <Icon svg={svg(`<path ${line} d="${vectors[index]}"/>`)} />);
const selectedIcons = filled.map((markup, index) => platform.os === "ios" ? <Icon symbol={filledSymbols[index]} /> : <Icon svg={markup} />);
// Read in a binding, so the titles follow a change of language.
const items = () => tabs.map(index => ({ title: zh.tabs[index], icon: tabIcons[index], selectedIcon: selectedIcons[index] }));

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
  /** The policy group whose page is open (0–3, or 9 for GLOBAL); on the business layer, its name. */
  const nodeGroup = signal(0);
  const liveGroup = signal("");
  const onDemandRule = signal<number | null>(null);
  /** The network whose form is open (组网), null for a new one. */
  const network = signal<string | null>(null);
  // One settings state for 设置 and the pages it opens (D70).
  const settingsState = createSettings("macos");
  const dnsEntry = signal<{ list: DnsList; index: number | null }>({ list: "overseas", index: null });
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
  // Links that open the app (D75): a subscription to import, a provider to sign in to, the switch.
  function follow(text: string) {
    const link = readLink(text);
    if (!link) return;
    if (link.kind === "install") { home.tab.set(4); nav.popToRoot(); openAdd(link.url); }
    else if (link.kind === "provider") { home.tab.set(4); nav.popToRoot(); nav.push("providers"); }
    else {
      const on = home.phase() === "on" || home.phase() === "connecting";
      if (link.kind === "toggle" || (link.kind === "connect") !== on) home.activate();
    }
  }
  cleanup(UrlScheme.on("open", ({ url }) => follow(url)));
  // The host's side of the app (D79): what it applies to the system, and what its widgets, Live
  // Activity and Shortcuts show and do. It hears the settings as they change and the state as it
  // moves; Shortcuts and widget buttons come back as events.
  if (host.available()) {
    // Tailscale left the tunnel settings for 组网 (D105); a host that still reads it there gets the first
    // Tailscale network in D68's shape until it reads network-settings.
    effect(() => host.post("tunnel-settings", { ...tunnelStore.value(), tailscale: networkStore.legacyTailscale() }));
    effect(() => host.post("network-settings", { networks: networkStore.networks(), warp: networkStore.warp(), gate: networkStore.gate() }));
    effect(() => host.post("diagnostics-settings", { guard: diagnosticsStore.guard(), level: diagnosticsStore.level() }));
    let since: number | null = null;
    effect(() => {
      const phase = home.phase();
      if (phase === "on" && since === null) since = Date.now();
      if (phase !== "on") since = null;
      const node = home.mode() === "direct" ? null : home.node();
      host.post("status", { phase, mode: home.mode(), region: node?.region.name ?? "", node: node?.name ?? "", since,
        subscription: chosenProfile()?.title ?? "", live: settingsState.prefs().notifications });
    });
    cleanup(host.on<{ action: "connect" | "disconnect" | "toggle" }>("tunnel-action", data => follow(`openweir://${data.action}`)));
    cleanup(host.on<{ mode: "smart" | "global" | "direct" }>("set-mode", data => home.mode.set(data.mode)));
    cleanup(host.on<{ title: string }>("use-subscription", data => {
      const found = profiles().find(item => item.title === data.title);
      if (found) useProfile(found.key);
    }));
  }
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
      // On the business layer 分流 lists the running kernel's groups (D143).
      if (route === "nodes" && home.isLive()) return <NavPage headerVisible={false} title={zh.routing}>
        <LiveNodes home={home} back={() => nav.pop()} bottom={bottom()} openGroup={name => { liveGroup.set(name); nav.push("node-group"); }} />
      </NavPage>;
      if (route === "node-group" && home.isLive()) return <NavPage headerVisible={false}><LiveGroupPage home={home} name={liveGroup()} back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "nodes") return <NavPage headerVisible={false} title={zh.routing}>
        <MobileNodes home={home} back={() => nav.pop()} bottom={bottom()} choose={choose} subscriptions={() => select({ index: tabs.indexOf(4) })}
          openGroup={group => { nodeGroup.set(group); nav.push("node-group"); }} />
      </NavPage>;
      if (route === "node-group") return <NavPage headerVisible={false}><NodeGroupPage home={home} group={nodeGroup()} back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "tunnel-options") return <NavPage headerVisible={false}><TunnelOptionsPage back={() => nav.pop()} bottom={bottom()} editFakeIp={() => nav.push("fake-ip")} /></NavPage>;
      if (route === "per-app") return <NavPage headerVisible={false}><PerAppPage back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "fake-ip") return <NavPage headerVisible={false}><FakeIpPage back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "tunnel-proxy") return <NavPage headerVisible={false}><ProxyPage back={() => nav.pop()} bottom={bottom()} choose={choose} open={next => nav.push(next)} /></NavPage>;
      if (route === "proxy-share") return <NavPage headerVisible={false}><ProxySharePage back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "proxy-front") return <NavPage headerVisible={false}><FrontProxyPage back={() => nav.pop()} bottom={bottom()} choose={choose} /></NavPage>;
      if (route === "tunnel-tcp") return <NavPage headerVisible={false}><TcpPage back={() => nav.pop()} bottom={bottom()} choose={choose} /></NavPage>;
      if (route === "tunnel-udp") return <NavPage headerVisible={false}><UdpPage back={() => nav.pop()} bottom={bottom()} choose={choose} /></NavPage>;
      if (route === "tunnel-networks") return <NavPage headerVisible={false}><NetworksPage back={() => nav.pop()} bottom={bottom()}
        edit={id => { network.set(id); nav.push("network"); }} /></NavPage>;
      if (route === "network") return <NavPage headerVisible={false}><NetworkPage id={network()} back={() => nav.pop()} bottom={bottom()} choose={choose} /></NavPage>;
      if (route === "tunnel-exits") return <NavPage headerVisible={false}><ExitsPage back={() => nav.pop()} bottom={bottom()} open={next => nav.push(next)} /></NavPage>;
      if (route === "exit-warp") return <NavPage headerVisible={false}><WarpPage back={() => nav.pop()} bottom={bottom()} choose={choose} /></NavPage>;
      if (route === "exit-gate") return <NavPage headerVisible={false}><GatePage back={() => nav.pop()} bottom={bottom()} choose={choose} /></NavPage>;
      if (route === "settings-reset") return <NavPage headerVisible={false}><ResetPage state={settingsState} back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "settings-latency") return <NavPage headerVisible={false}><LatencyPage back={() => nav.pop()} bottom={bottom()} choose={choose} /></NavPage>;
      if (route === "settings-general") return <NavPage headerVisible={false}><LookPage state={settingsState} back={() => nav.pop()} bottom={bottom()} choose={choose} /></NavPage>;
      if (route === "settings-notifications") return <NavPage headerVisible={false}><NotificationsPage state={settingsState} back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "settings-updates") return <NavPage headerVisible={false}><UpdatesPage back={() => nav.pop()} bottom={bottom()} choose={choose} /></NavPage>;
      if (route === "settings-backup") return <NavPage headerVisible={false}><BackupPage state={settingsState} skin={props.skin} back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "settings-about") return <NavPage headerVisible={false}><AboutPage state={settingsState} skin={props.skin} back={() => nav.pop()} bottom={bottom()} open={next => nav.push(next)} /></NavPage>;
      if (route === "settings-schemes") return <NavPage headerVisible={false}><SchemesPage back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "settings-notes") return <NavPage headerVisible={false}><ReleaseNotesPage state={settingsState} back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "settings-licences") return <NavPage headerVisible={false}><LicencesPage state={settingsState} back={() => nav.pop()} bottom={bottom()} /></NavPage>;
      if (route === "on-demand") return <NavPage headerVisible={false}><OnDemandPage back={() => nav.pop()} bottom={bottom()}
        editRule={index => { onDemandRule.set(index); nav.push("on-demand-rule"); }} /></NavPage>;
      if (route === "on-demand-rule") return <NavPage headerVisible={false}><OnDemandRulePage index={onDemandRule()} back={() => nav.pop()} bottom={bottom()} choose={choose} /></NavPage>;
      if (route === "diagnostics") return <NavPage headerVisible={false}><DiagnosticsPage back={() => nav.pop()} bottom={bottom()} choose={choose} state={settingsState} openActivity={() => nav.push("activity")} /></NavPage>;
      if (route === "dns") return <NavPage headerVisible={false}><DnsPage back={() => nav.pop()} bottom={bottom()} choose={choose}
        edit={(list, index) => { dnsEntry.set({ list, index }); nav.push("dns-entry"); }} /></NavPage>;
      if (route === "dns-entry") return <NavPage headerVisible={false}><DnsEntryPage list={dnsEntry().list} index={dnsEntry().index} back={() => nav.pop()} bottom={bottom()} /></NavPage>;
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
      if (route === "provider") return <NavPage headerVisible={false}><ProviderPage host={provider()} back={() => nav.pop()} bottom={bottom()} push={push} /></NavPage>;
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
              openProvider={host => { provider.set(host); nav.push("provider"); }} inspect={server => { node.set(server); nav.push("node"); }}
              editSource={id => { source.set(id); nav.push("source-edit"); }} />}>
              <PhoneSettings skin={props.skin} state={settingsState} bottom={bottom()} choose={choose} open={next => nav.push(next)} />
            </If>
          </If>
        </If>
      </NavPage>;
    }}</NavStack>
    </View>
    }>{props.wideHome!()}</If>
    {/* Android's navigation bar sits on surface container, below the page (D100). */}
    <If when={!props.wide}>{tabBar("phone-tabs", floating() ? "absolute left-0 right-0 bottom-0" : platform.os === "android" ? "bg-muted" : "")}</If>
  </View>;
}
