import { effect, safeArea, signal, Text, token, View, type JSX } from "nsh";
import { BackHandler } from "nsh/mobile";
import { Glyph, icons } from "../../ui/Controls";
import { floating, NavigationRail, PaneSelection, type RailItem } from "../../ui/Material";
import { DetailRoot, Surface } from "../../ui/Mobile";
import { LiveGroupPage, LiveNodes } from "../home/LiveNodes";
import { MobileNodes, NodeGroupPage } from "../home/MobileNodes";
import type { HomeState } from "../state";
import { say } from "../strings/feedback";
import { zh } from "../zh";
import { detailWidth, listWidth, paneGap, panelGap, railWidth, type WindowLayout } from "./layout";
import type { Choice } from "../../ui/Mobile";

// Android's shell on a larger window (D186): the navigation rail instead of the bottom bar, and from an expanded
// width a tab's own page as a list beside the page it opens (list-detail), the home's node panel floating over the
// map (a supporting pane, as the iPad's floats, D185). The phone's pages and routes are the same ones (Shell.tsx).

const words = {
  navigation: ["主导航", "Navigation"],
  rules: ["选择一个分流方案查看它的规则", "Choose a routing plan to see its rules"],
  subscriptions: ["选择一个订阅或服务商查看详情", "Choose a subscription or provider to see its details"],
  settings: ["选择一项设置", "Choose a setting"],
} as const;

// The selected glyphs as the bottom bar draws them (Shell's `filled`): the shield and the gear filled (the gear's hub
// cut out), the branch's two ends filled, the link a line.
const gear = icons[5].replace(/^M12 15a3 3 0 1 0 0-6a3 3 0 1 0 0 6 /, "");
const selected: Record<number, RailItem["selected"]> = {
  0: { fill: icons[0] },
  1: { stroke: "M6 3v12 M18 9a9 9 0 0 1-9 9", fill: "M21 6a3 3 0 1 1-6 0a3 3 0 1 1 6 0z M9 18a3 3 0 1 1-6 0a3 3 0 1 1 6 0z" },
  4: { stroke: icons[4] },
  5: { fill: `${gear} M12 16.2a4.2 4.2 0 1 0 0-8.4a4.2 4.2 0 1 0 0 8.4`, evenodd: true },
};
/** The rail's destinations for the shell's tabs (indexes of zh.tabs), one tab model for every navigation surface. */
export const railItems = (tabs: number[]): RailItem[] => tabs.map(index => ({ title: zh.tabs[index], outline: icons[index], selected: selected[index] ?? { stroke: icons[index] } }));

/** How far the content starts from the window's left edge: the rail and the safe area under it. */
export const contentStart = (layout: WindowLayout) => layout.rail ? railWidth + safeArea().left : 0;

/** The window's frame around the shell's page stack: the rail, then, for 规则 / 订阅 / 设置 in two panes, the tab's
 * page as the list (360 dp, or to a fold) beside the stack, which shows the page opened from it. */
export function AdaptiveFrame(props: {
  /** None: the phone's shell as it is (iOS, the iPad's wide window), the stack alone. */ layout: WindowLayout | null; tab: number; tabs: number[]; select: (index: number) => void;
  /** The tab's own page, the list of the list-detail panes. */ list: () => JSX.Element;
  /** The list item whose page is open beside it, and telling it a row was pressed. */ picked: () => string | null; pick: (title: string) => void;
  children: JSX.Element;
}) {
  return <If when={props.layout} else={<View class="flex-1">{props.children}</View>}>
    <Frame {...props} layout={props.layout!} />
  </If>;
}

function Frame(props: Parameters<typeof AdaptiveFrame>[0] & { layout: WindowLayout }) {
  const split = () => props.layout.panes && props.tab !== 0;
  // A fold down the window divides the panes where it lies; else the list is 360 dp with the 24 dp gap after it.
  const listSize = () => props.layout.split !== null ? props.layout.split - contentStart(props.layout) : listWidth;
  return <View class="flex-1 flex-row bg-background">
    <If when={props.layout.rail}>
      <NavigationRail testID="phone-rail" label={say(words.navigation)} items={railItems(props.tabs)} selected={Math.max(0, props.tabs.indexOf(props.tab))}
        onChange={index => props.select(index)} top={safeArea().top} left={safeArea().left} />
    </If>
    <If when={split()}>
      <View class="h-full" style={{ width: listSize() }}>
        <PaneSelection.Provider value={{ chosen: props.picked, choose: props.pick }}>{props.list()}</PaneSelection.Provider>
      </View>
      <If when={props.layout.split === null}><View style={{ width: paneGap }} /></If>
    </If>
    {/* The home runs edge to edge; other pages keep clear of a system bar at the right (a phone turned with its
        buttons), and a detail pane stops at a readable width on a very wide window. */}
    <View class="flex-1 h-full" style={{ maxWidth: split() ? detailWidth : undefined, paddingRight: props.tab === 0 ? 0 : safeArea().right }}>
      {props.children}
    </View>
  </View>;
}

/** The detail pane before anything is opened from the list: what to open there. */
export function DetailPlaceholder(props: { tab: number }) {
  const text = () => say(props.tab === 1 ? words.rules : props.tab === 4 ? words.subscriptions : words.settings);
  return <View class="flex-1 items-center justify-center gap-4 px-8 bg-background">
    <View class="size-[72px] rounded-full bg-list items-center justify-center">
      <Glyph path={icons[props.tab] ?? icons[5]} size={32} weight={1.8} color={token("muted-foreground")} />
    </View>
    <Text class="text-muted-foreground text-[16px] leading-6 text-center max-w-[320px]">{text()}</Text>
  </View>;
}

/** The home's node panel (D186): 分流's page floating over the map at the leading edge, an M3 surface (radius 28, a
 * level-2 shadow) with its rows plain on it, as the iPad's floats (D185). Its title sits in the bar, without an arrow
 * (the panel is its root), so a short window keeps the rows; a group opens in place with its back arrow, and the
 * system back closes it too. `group` is the shell's, so a press on the map's region label resets it. */
export function NodePanel(props: {
  home: HomeState; width: number; top: number; bottom: number; group: () => number | string | null; open: (group: number | string | null) => void;
  choose: (request: Choice) => void; subscriptions: () => void;
}) {
  const home = props.home;
  const close = () => props.open(null);
  // While a group is open, the back gesture closes it; the listener goes with the effect when it closes.
  effect(() => { if (props.group() !== null) BackHandler.on("press", () => { close(); return true; }); });
  // The page's bar takes the safe area's top inset from the window: the panel starts under the status bar, so the
  // page moves up by it and its bar row sits at the panel's top edge.
  return <View testID="node-panel" class="absolute overflow-hidden" style={{ ...floating(28), left: panelGap, top: props.top, bottom: props.bottom, width: props.width }}>
    <View class="absolute left-0 right-0 bottom-0" style={{ top: -safeArea().top }}>
      <Surface.Provider value="glass">
        <If when={home.isLive()} else={
          <If when={typeof props.group() === "number"} else={
            <DetailRoot.Provider value={() => true}>
              <MobileNodes home={home} back={() => {}} bottom={16} choose={props.choose} subscriptions={props.subscriptions} openGroup={group => props.open(group)} />
            </DetailRoot.Provider>
          }>
            <NodeGroupPage home={home} group={props.group() as number} back={close} bottom={16} />
          </If>
        }>
          <If when={typeof props.group() === "string"} else={
            <DetailRoot.Provider value={() => true}><LiveNodes home={home} back={() => {}} bottom={16} openGroup={name => props.open(name)} /></DetailRoot.Provider>
          }>
            <LiveGroupPage home={home} name={props.group() as string} back={close} bottom={16} />
          </If>
        </If>
      </Surface.Provider>
    </View>
  </View>;
}

/** The panel's width and the room it takes from the map at the leading edge: 360 dp (320 in a short window) with 12 dp
 * either side, or up to 12 dp short of a fold down the window. */
export function panelRoom(layout: WindowLayout) {
  // A short window (a phone on its side) keeps more of its width for the map and the card: the panel is 320 dp there.
  const lead = layout.split !== null ? layout.split - contentStart(layout) : (layout.short ? 320 : listWidth) + 2 * panelGap;
  return { lead, width: lead - 2 * panelGap };
}
