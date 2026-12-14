import { AnimatedValue, cleanup, effect, platform, reduceMotion, safeArea, signal, Text, token, untracked, View } from "nsh";
import { feel } from "../../ui/feel";
import type { JSX } from "nsh/types";
import { Button } from "nsh/base";
import { Glyph } from "../../ui/Controls";
import { Flag } from "../../ui/Flag";
import { CardAction, Cell, type Choice, GlassButton, glyphs, liquid, ModeSwitch } from "../../ui/Mobile";
import { hasProfile, profiles } from "./profiles";
import { shown } from "../strings/feedback";
import { subscriptionStrings } from "../strings/subscriptions";
import type { Skin } from "../../ui/skin";
import type { Node, Region } from "../fixtures/home";
import { knownPoint, localPoint } from "../state/place";
import type { HomeState, Mode } from "../state";
import { zh } from "../zh";
import { mapFocus, standing } from "../geo";
import { project, StripMap, tile, wrap } from "./StripMap";
import { contentEdges, firstRow } from "../../ui/span";

// The phone home (iOS and Android home boards): edge to edge, the status glow and the map under
// the system bars. The header, the status and the map hang from the top inset; the connection
// card stands on the tab bar (traffic lives in Activity, usage in Account). Smart mode shows no
// single node (D20).

export interface MobileHomeProps {
  home: HomeState;
  skin: Skin;
  /** Room the tab bar takes from the bottom edge, its gap included. */
  bottom: number;
  /** Open the node page, optionally filtered to one region. */
  nodes: (region?: number) => void;
  subscriptions: () => void;
  /** Start signing in to a provider. */
  addProvider: () => void; /** 添加订阅; without it, the 订阅 tab. */ addSubscription?: () => void;
  /** Open a list page to choose from. */
  choose: (request: Choice) => void;
  /** A tablet's node panel floats over the map at the leading edge, this wide with the room around it (D186): the
   * status, the card and the exit keep to the map it leaves, and the panel stands for the top-right button. */
  lead?: number;
  /** Where the screen folds across, half open (tabletop, D186): the status and the map's exit above it, the card
   * and what routes the traffic below it, where a finger reaches. */
  fold?: number | null;
}

const tones = { on: "success", connecting: "info", disconnecting: "info", off: "destructive", failed: "destructive" } as const;
/** Android sets the status in M3's headline large (32, medium) rather than iOS's 34 pt bold (D104). */
const android = platform.os === "android";

function Line(props: { children: JSX.Element | string; class: string }) {
  return <Text class={`${props.class} line-clamp-1`}>{props.children}</Text>;
}


/** The home's one button at the top right, level with the status (D26, D33, D42): what routes the traffic, opening the
 * nodes. In global mode it names the node in use; in smart mode the globe leads to the policy groups. A phone's home
 * has it, and so has a tablet's whenever its window leaves no room for the node panel (D182). */
export function RoutingButton(props: { home: HomeState; onPress: () => void }) {
  return <If when={props.home.mode() === "global" && props.home.node().name} else={
    <GlassButton testID="nodes" label={zh.routing} round onPress={props.onPress}>
      <Glyph path={glyphs.globe} size={22} weight={2} color={token("foreground")} />
    </GlassButton>
  }>
    <GlassButton testID="nodes" label={`${zh.routing}, ${props.home.node().name}`} class="pl-2 pr-3 gap-2 max-w-[180px]" onPress={props.onPress}>
      <Flag code={props.home.node().region.code} size={28} ring={token("flag-ring")} />
      <Text class="text-foreground text-[15px] font-semibold line-clamp-1 shrink">{props.home.node().name}</Text>
      <Glyph path={glyphs.forward} size={12} weight={2.6} color={token("muted-foreground")} />
    </GlassButton>
  </If>;
}

export function MobileHome(props: MobileHomeProps) {
  const home = props.home;
  // The map pans without edges under a finger and zooms under two (0.6× to 4×, D37), and eases
  // back to the exit, from the nearest copy of the world, five seconds after it is let go. The
  // region labels step aside meanwhile.
  const pan = { x: new AnimatedValue(0), y: new AnimatedValue(0) };
  // A pinch drives `pinch` from 1; when it ends, its factor folds into `zoom`, so the next one goes on.
  const zoom = new AnimatedValue(1);
  const pinch = new AnimatedValue(1);
  const scale = zoom.mul(pinch);
  const moved = signal(false);
  let recentre: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(recentre));
  const hold = () => {
    clearTimeout(recentre);
    moved.set(true);
  };
  const settle = () => {
    clearTimeout(recentre);
    recentre = setTimeout(async () => {
      const duration = reduceMotion() ? 0 : 450;
      await Promise.all([pan.x.timing(0, { duration }), pan.y.timing(0, { duration }), zoom.timing(1, { duration })]);
      moved.set(false);
    }, 5000);
  };
  const release = async () => {
    const [x, y, kept] = await Promise.all([pan.x.getValue(), pan.y.getValue(), zoom.getValue()]);
    // On screen the world repeats every tile times the zoom.
    pan.x.set(wrap(x, tile.width * kept));
    pan.y.set(wrap(y, tile.height * kept));
    settle();
  };
  const releasePinch = async () => {
    const [kept, factor] = await Promise.all([zoom.getValue(), pinch.getValue()]);
    const now = kept * factor;
    zoom.set(now);
    pinch.set(1);
    const bounded = Math.min(4, Math.max(0.6, now));
    if (bounded !== now) void zoom.timing(bounded, { duration: reduceMotion() ? 0 : 200 });
    settle();
  };
  const width = signal(390);
  // The map runs to every edge; the status and the card keep to the safe area, each side its own (a notch
  // turned sideways, iPhone Duo's vertical bar on one side, with the rail in it), and the map centres in what they leave (D185). On iOS
  // the status is the first row: 8 pt under the safe area, never above 24, clear of the display's corners (D182).
  const top = () => android ? safeArea().top : firstRow();
  const left = () => contentEdges().left;
  const right = () => contentEdges().right;
  // Where the map's strip starts: under the status, which sits in the top row (D42).
  const mapTop = () => top() + 82;
  // The map centres the node in use (D81): its exit in the middle of what the status above and the
  // card below leave visible.
  const height = signal(0);
  const statusBottom = signal(0);
  const cardTop = signal(0);
  // Connected, the node's exit is the middle; otherwise the local IP's place, where traffic leaves now. A node whose
  // region has no place on the map (the kernel's 其他地区) leaves another exit in use there, else the local IP's place,
  // else where the map was (geo.ts's mapFocus): never a sample place on the business layer.
  let rested: readonly number[] | null = null;
  const anchor = () => {
    const carrying = on() || busy(), exits = lit().map(region => region.point), local = localPoint().point;
    const point = mapFocus(carrying, home.node().region.point, local, { exits, last: rested, regions: home.regions().map(region => region.point) });
    rested = standing(carrying, home.node().region.point, local, exits) ?? rested;
    return { point: [...point] };
  };
  // A tablet's or an unfolded screen's rail and floating node panel lead the map (D186); a fold half open keeps the
  // map to the top half.
  const lead = () => props.lead ?? 0;
  const fold = () => props.fold ?? null;
  const focus = () => {
    const above = statusBottom() || mapTop() + 60;
    const below = fold() ?? (cardTop() || (height() ? height() - props.bottom - 180 : above + 400));
    const start = left() + lead();
    return { x: start + (width() - start - right()) / 2, y: Math.round((above + below) / 2) };
  };
  // On Android, a window under 480 tall (a phone on its side, half a split screen) lays the card's two controls in one
  // row, leaving the height to the map (D186); short of 460 across, the button keeps its icon and says its label to
  // screen readers only.
  const cardWidth = () => Math.min(props.skin.card, width() - lead() - 24);
  const row = () => android && height() > 0 && height() < 480 && cardWidth() >= 340;
  const phase = () => home.phase();
  const mode = () => home.mode();
  const on = () => phase() === "on";
  const busy = () => phase() === "connecting" || phase() === "disconnecting";
  const direct = () => home.bypass();
  const smart = () => mode() === "smart";
  const toneName = () => on() && direct() ? "info" : tones[phase()];
  const tone = () => token(toneName()).slice(0, 7);
  const fallback = () => home.nodes().find(server => server.latency !== null && server.name !== home.node().name) ?? home.nodes()[0];
  // The map lights what carries traffic: every exit in Smart mode, the one node in Global mode.
  const lit = (): Region[] => {
    if (direct() || phase() === "off" || phase() === "failed") return [];
    if (smart() && on()) return home.exits();
    return [home.node().region];
  };
  // The map names the fastest region besides the current one, as the boards do.
  const labelled = () => [...home.nodes()].filter(server => server.latency !== null && server.region !== home.node().region)
    .sort((a, b) => a.latency! - b.latency!)[0]?.region ?? home.nodes()[0]?.region;
  // The map names what it lights, each exit with its node count (D36); with nothing lit, the fastest region.
  const named = (): Region[] => (lit().length ? lit() : [labelled()]).filter(region => region?.point.length);
  // A lit exit used as a region reads with its node count; one used through a fixed node names that
  // node (D40). The suggestion shown while off keeps the count.
  const viaRegion = (region: Region) => home.isLive() ? home.regionsChosen().includes(region)
    : mode() === "global" ? home.chosenRegion() === region.index : [0, 1, 2, 3].some(group => home.chosenRegion(group) === region.index);
  const fixedNode = (region: Region) => !lit().includes(region) || viaRegion(region) ? null
    : (smart() ? home.groupNodes() : [home.node()]).find(server => server.region === region) ?? null;
  const regionCount = (region: Region) => home.nodes().filter(server => server.region === region).length;

  function title() {
    if (on() && direct()) return zh.modes.direct;
    if (phase() === "failed") return zh.title.off;
    return zh.title[phase()];
  }
  function titleIcon() {
    if (busy()) return glyphs.spinner;
    if (on() && !direct()) return glyphs.shieldOn;
    if (on()) return glyphs.shield;
    return glyphs.shieldOff;
  }
  const place = (server: Node) => `${server.region.name} · ${server.name}`;
  function first() {
    const node = home.node();
    // On the business layer the failure says itself: the refusal, the tunnel's error (D142).
    if (phase() === "failed" && home.problem()) return home.problem()!;
    if (home.notice()) return home.notice()!;
    if (phase() === "failed") return smart()
      ? `${zh.groups[0]} → ${zh.unreachableIn(node.name)} · ${zh.noReply}`
      : `${zh.unreachable(node.name)} · ${zh.noReply}`;
    if (phase() === "off") return zh.local;
    if (phase() === "disconnecting") return zh.disconnecting;
    // On the business layer (D157) only what is known: no sample counts or exit IP, no count of
    // exits while their regions are unknown, no node until the kernel names one.
    if (home.isLive()) {
      const named = !!node.name;
      if (phase() === "connecting") return smart() || !named ? `${zh.connecting} · ${smart() ? zh.smart : zh.modes.global}`
        : `${zh.connectingTo(place(node))} · ${node.protocol}`;
      if (direct()) return zh.local;
      if (smart()) return home.exits().length ? `${zh.byRules} · ${zh.exits(home.exits().length)}` : zh.byRules;
      return named ? place(node) : zh.modes.global;
    }
    if (phase() === "connecting") return smart()
      ? `${zh.connecting} · ${zh.smart} · ${zh.policies}`
      : `${zh.connectingTo(place(node))} · ${node.protocol}`;
    if (direct()) return zh.local;
    return smart() ? `${zh.byRules} · ${zh.exits(home.exits().length)}` : `${place(node)} · ${zh.exit}`;
  }
  function second() {
    if (phase() === "failed") return zh.notProxied;
    if (phase() === "off") return zh.notProxied;
    if (busy()) return zh.pendingProxy;
    if (direct()) return zh.direct;
    const traffic = home.traffic();
    return `${zh.connected} ${traffic.elapsed} · ↓ ${traffic.down} · ↑ ${traffic.up}`;
  }

  return <View class="flex-1 bg-background overflow-hidden" onLayout={({ bounds }) => { width.set(bounds.size.width); height.set(bounds.size.height); }}>
    <StripMap regions={home.regions()} focus={focus()} anchor={anchor()} here={on() || busy() ? null : knownPoint()} lit={lit()} tone={tone()} pan={pan} onPanStart={hold} onPanEnd={release}
      pinch={pinch} scale={scale} onPinchStart={hold} onPinchEnd={releasePinch} />
    <View class="absolute left-0 right-0 top-0 transition-colors duration-300 motion-reduce:transition-none"
      style={{ height: top() + 206, backgroundImage: `linear-gradient(${tone()}47, ${tone()}00)` }} />

    {/* The exits' labels show while connected (D81); not connected, the local IP's dot alone. */}
    <If when={hasProfile() && phase() === "on"}>
      <Each of={named()} key={region => region.index}>{region => {
        const size = signal(0);
        const point = () => project(region(), anchor(), focus());
        const gap = () => lit().includes(region()) ? 18 : 11.5;
        // Near the right edge the label sits left of its dot, so it stays on screen.
        const flip = () => point().x + gap() + size() > width() - right() - 12;
        return <Button accessibilityLabel={fixedNode(region()) ? fixedNode(region())!.name : zh.mapRegion(region().name, regionCount(region()))}
          onPress={() => props.nodes(region().index)} onLayout={({ bounds }) => size.set(bounds.size.width)}
          class="absolute h-[30px] flex-row items-center gap-1.5 pl-[9px] pr-3 active:opacity-75 transition-opacity duration-200 motion-reduce:transition-none"
          disabled={moved()}
          style={{ ...liquid(15), left: flip() ? point().x - gap() - size() : point().x + gap(), top: point().y - 15,
            translate: [pan.x, pan.y], opacity: moved() || !size() ? 0 : 1 }}>
          <Flag code={region().code} size={18} ring={token("flag-ring")} />
          <If when={fixedNode(region())} else={<>
            <Text class="text-foreground text-[13px] font-semibold">{region().name}</Text>
            <Text class="text-muted-foreground text-[13px]">{zh.count(regionCount(region()))}</Text>
          </>}>
            <Text class="text-foreground text-[13px] font-semibold">{fixedNode(region())!.name}</Text>
          </If>
        </Button>;
      }}</Each>
    </If>

    {/* The status leads the top row, level with the one button on the right (D42: 分流 holds the
        subscription, the plan and the nodes); a long title shortens rather than run under it. */}
    <View class="absolute" style={{ top: top(), left: 20 + left() + lead(), right: 16 + right() }}
      onLayout={({ bounds }) => statusBottom.set(bounds.origin.y + bounds.size.height)}>
      <View class="flex-row items-center gap-3 min-h-11">
        <View class="flex-1 flex-row items-center gap-2.5">
          <View class={busy() ? "animate-spin" : ""}><Glyph path={titleIcon()} size={32} weight={2.1} color={tone()} /></View>
          <Text class={`${android ? "text-[32px] font-medium" : "text-[34px] font-bold"} line-clamp-1 shrink`} style={{ color: tone() }} role="header" accessibilityLiveRegion="polite">{title()}</Text>
        </View>
        <If when={hasProfile() && !props.lead}><RoutingButton home={props.home} onPress={() => props.nodes()} /></If>
      </View>
      <View class="mt-1.5 gap-0.5 pr-1">
        <Line class="text-foreground text-[15px] leading-5">{first()}</Line>
        <Line class="text-subtle text-[13px] leading-[18px]">{second()}</Line>
      </View>
    </View>

    {/* Half open across the fold, the bottom half is the controls' surface; the map keeps to the top half. */}
    <If when={fold() !== null}><View class="absolute left-0 right-0 bottom-0 bg-background" style={{ top: fold()! }} /></If>
    <View class="absolute items-center" style={{ left: 12 + left() + lead(), right: 12 + right(), ...(fold() !== null ? { top: fold()! + 24 } : { bottom: props.bottom }) }}
      onLayout={({ bounds }) => cardTop.set(bounds.origin.y)}>
      {/* As wide as the phone's card at most: a tablet, a phone turned sideways or an unfolded screen keeps it in the middle. */}
      <View class="w-full gap-3" style={{ maxWidth: props.skin.card }}>
      {/* With no subscription yet, the card is the way in: sign in to a provider or import one. */}
      <If when={hasProfile()} else={
        <View class="p-[17px] gap-3.5" style={liquid(22)}>
          <View class="gap-1 px-1">
            <Text class="text-foreground text-[17px] font-semibold" role="header">{zh.firstTitle}</Text>
            <Text class="text-muted-foreground text-[15px]">{zh.firstBody}</Text>
          </View>
          <CardAction testID="sign-in" variant="primary" icon={glyphs.person} label={zh.signIn} onPress={() => props.addProvider()} />
          <CardAction testID="import" variant="tinted" icon={glyphs.plus} label={zh.importSub} onPress={() => (props.addSubscription ?? props.subscriptions)()} />
        </View>
      }>
        <ConnectionCard {...props} fallback={fallback()} row={row()} iconOnly={row() && cardWidth() < 460} />
        {/* Half open across the fold, what routes the traffic is under the card too, in reach (D186). */}
        <If when={fold() !== null}>
          <View class="rounded-[20px] overflow-hidden bg-list">
            <Cell testID="routing" title={smart() || !home.node().name ? zh.routing : home.node().name}
              note={smart() ? zh.smart : direct() ? zh.modes.direct : `${zh.modes.global} · ${home.node().protocol}`}
              tile={smart() || !home.node().name ? <View class="size-7 items-center justify-center"><Glyph path={glyphs.globe} size={22} weight={2} color={token("muted-foreground")} /></View>
                : <Flag code={home.node().region.code} size={28} ring={token("flag-ring")} />}
              chevron onPress={() => props.nodes()} />
          </View>
        </If>
      </If>
      </View>
    </View>
  </View>;
}

function ConnectionCard(props: MobileHomeProps & { fallback: Node | undefined; row?: boolean; iconOnly?: boolean }) {
  const home = props.home;
  const phase = () => home.phase();
  const on = () => phase() === "on";
  const busy = () => phase() === "connecting" || phase() === "disconnecting";
  const failed = () => phase() === "failed";
  // The switch is felt (D67): a press, then how it ended: connected, failed, or off again.
  let last = untracked(phase);
  effect(() => {
    const now = phase();
    if (now === last) return;
    if (now === "on") feel.done("success");
    else if (now === "failed") feel.done("error");
    else if (now === "off" && last === "disconnecting") feel.tap("light");
    last = now;
  });
  const activate = () => { feel.tap("medium"); home.activate(); };

  // What routes the traffic (智能分流 and its groups, or the global node) is the globe's page, and the
  // status above already names the exits: the card holds only the mode and the switch (D33).
  // In a row (a short window), the switch takes what the button leaves; a failure's two ways out keep the column.
  const across = () => !!props.row && !failed();
  return <View class="p-[17px] gap-3.5" classList={{ "flex-row items-center": across() }} style={liquid(22)}>
    {/* The mode is a preference: it can be chosen before connecting and applies from the next connection. */}
    <View classList={{ "flex-1": across() }}>
      <ModeSwitch label={zh.mode} options={zh.modes} value={home.mode()} disabled={false} choose={(mode: Mode) => home.mode.set(mode)} />
    </View>
    <If when={failed()} else={
      <CardAction testID="connect" variant={on() ? "danger" : phase() === "off" ? "primary" : "tinted"}
        icon={glyphs.power} busy={busy()} disabled={phase() === "disconnecting"} onPress={activate} class={across() && props.iconOnly ? "w-14 px-0" : ""}
        accessibilityLabel={phase() === "connecting" ? `${zh.title.connecting} · ${zh.cancel}` : zh.action[phase()]}
        label={across() && props.iconOnly ? "" : phase() === "connecting" ? `${zh.title.connecting} · ${zh.cancel}` : zh.action[phase()]} />
    }>
      {/* With another node to use, it is offered beside 重试; with none (nothing listed yet), 重试 alone. */}
      <If when={props.fallback} else={
        <CardAction testID="connect" variant="primary" icon={glyphs.retry} label={zh.action.failed} onPress={activate} />
      }>
        <View class="flex-row gap-2.5">
          <CardAction class="w-28" variant="tinted" icon={glyphs.retry} label={zh.action.failed} onPress={activate} />
          <CardAction class="flex-1" testID="connect" variant="primary" label={`${zh.useInstead} ${props.fallback!.name}`}
            trailing={props.fallback!.latency === null ? undefined : `${props.fallback!.latency} ms`}
            onPress={() => home.select(props.fallback!)} />
        </View>
      </If>
    </If>
  </View>;
}
