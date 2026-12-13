import { AnimatedValue, cleanup, reduceMotion, safeArea, signal, Text, token, View } from "nsh";
import type { JSX } from "nsh/types";
import { Button } from "nsh/base";
import { Glyph } from "../../ui/Controls";
import { Flag } from "../../ui/Flag";
import { CardAction, type Choice, GlassButton, glyphs, liquid, ModeSwitch } from "../../ui/Mobile";
import { hasProfile, profiles } from "./profiles";
import { shown } from "../strings/feedback";
import { subscriptionStrings } from "../strings/subscriptions";
import type { Skin } from "../../ui/skin";
import { nodes, traffic, type Node, type Region } from "../fixtures/home";
import type { HomeState, Mode } from "../state";
import { zh } from "../zh";
import { project, StripMap, tile, wrap } from "./StripMap";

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
  addProvider: () => void;
  /** Open a list page to choose from. */
  choose: (request: Choice) => void;
}

const tones = { on: "success", connecting: "info", disconnecting: "info", off: "destructive", failed: "destructive" } as const;

function latencyClass(latency: number | null) {
  return latency === null || latency > 300 ? "text-destructive" : latency >= 100 ? "text-warning" : "text-success";
}

function Line(props: { children: JSX.Element | string; class: string }) {
  return <Text class={`${props.class} line-clamp-1`}>{props.children}</Text>;
}

export function MobileHome(props: MobileHomeProps) {
  const home = props.home;
  const profile = signal(0);
  const chosen = () => profiles()[Math.min(profile(), profiles().length - 1)];
  // The map pans without edges under a finger and eases back to the exit, from the nearest copy
  // of the world, five seconds after it lets go. The region label steps aside meanwhile.
  const pan = { x: new AnimatedValue(0), y: new AnimatedValue(0) };
  const moved = signal(false);
  let recentre: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(recentre));
  const hold = () => {
    clearTimeout(recentre);
    moved.set(true);
  };
  const release = async () => {
    const [x, y] = await Promise.all([pan.x.getValue(), pan.y.getValue()]);
    pan.x.set(wrap(x, tile.width));
    pan.y.set(wrap(y, tile.height));
    recentre = setTimeout(async () => {
      const duration = reduceMotion() ? 0 : 450;
      await Promise.all([pan.x.timing(0, { duration }), pan.y.timing(0, { duration })]);
      moved.set(false);
    }, 5000);
  };
  const width = signal(390);
  const top = () => safeArea().top;
  const phase = () => home.phase();
  const mode = () => home.mode();
  const on = () => phase() === "on";
  const busy = () => phase() === "connecting" || phase() === "disconnecting";
  const direct = () => home.bypass();
  const smart = () => mode() === "smart";
  const toneName = () => on() && direct() ? "info" : tones[phase()];
  const tone = () => token(toneName()).slice(0, 7);
  const fallback = () => nodes.find(server => server.latency !== null && server !== home.node()) ?? nodes[0];
  // The map lights what carries traffic: every exit in Smart mode, the one node in Global mode.
  const lit = (): Region[] => {
    if (direct() || phase() === "off" || phase() === "failed") return [];
    if (smart() && on()) return home.exits();
    return [home.node().region];
  };
  // The map names the fastest region besides the current one, as the boards do.
  const labelled = () => [...nodes].filter(server => server.latency !== null && server.region !== home.node().region)
    .sort((a, b) => a.latency! - b.latency!)[0]?.region ?? nodes[0].region;
  const labelPoint = () => project(labelled(), home.node().region, width());
  const regionCount = (region: Region) => nodes.filter(server => server.region === region).length;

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
    if (phase() === "failed") return smart()
      ? `${zh.groups[0]} → ${zh.unreachableIn(node.name)} · ${zh.notProxied}`
      : `${zh.unreachable(node.name)} · ${zh.notProxied}`;
    if (phase() === "off") return zh.local;
    if (phase() === "disconnecting") return zh.disconnecting;
    if (phase() === "connecting") return smart()
      ? `${zh.connecting} · ${zh.smart} · ${zh.policies}`
      : `${zh.connectingTo(place(node))} · ${node.protocol}`;
    if (direct()) return zh.local;
    return smart() ? `${zh.byRules} · ${zh.exits(home.exits().length)}` : `${place(node)} · ${zh.exit}`;
  }
  function second() {
    if (phase() === "failed") return zh.local;
    if (phase() === "off") return zh.notProxied;
    if (busy()) return zh.pendingProxy;
    if (direct()) return zh.direct;
    return `${zh.connected} ${traffic.elapsed} · ↓ ${traffic.down} · ↑ ${traffic.up}`;
  }

  return <View class="flex-1 bg-background overflow-hidden" onLayout={({ bounds }) => width.set(bounds.size.width)}>
    <StripMap origin={top() + 136} anchor={home.node().region} lit={lit()} tone={tone()} pan={pan} onPanStart={hold} onPanEnd={release} />
    <View class="absolute left-0 right-0 top-0 transition-colors duration-300 motion-reduce:transition-none"
      style={{ height: top() + 206, backgroundImage: `linear-gradient(${tone()}47, ${tone()}00)` }} />

    <If when={hasProfile() && (phase() === "on" || phase() === "off")}>
      <Button accessibilityLabel={zh.mapRegion(labelled().name, regionCount(labelled()))}
        onPress={() => props.nodes(labelled().index)}
        class="absolute h-[30px] flex-row items-center gap-1.5 pl-[9px] pr-3 active:opacity-75 transition-opacity duration-200 motion-reduce:transition-none"
        disabled={moved()}
        style={{ ...liquid(15), left: labelPoint().x + (lit().includes(labelled()) ? 18 : 11.5), top: top() + 136 + labelPoint().y - 15,
          translate: [pan.x, pan.y], opacity: moved() ? 0 : 1 }}>
        <Flag code={labelled().code} size={18} ring={token("flag-ring")} />
        <Text class="text-foreground text-[13px] font-semibold">{labelled().name}</Text>
        <Text class="text-muted-foreground text-[13px]">{zh.count(regionCount(labelled()))}</Text>
      </Button>
    </If>

    <View class="absolute left-4 right-4 flex-row items-center justify-between" style={{ top: top() }}>
      <If when={hasProfile()}>
      {/* The subscription in use is chosen on a list page, with 管理订阅 below the choices. */}
      <GlassButton label={zh.switchProfile(chosen().title)} class="pl-[7px] pr-[15px] gap-[7px]" onPress={() => props.choose({
        title: zh.subscriptionTitle, value: () => String(profile()),
        options: () => profiles().map((item, index) => ({ id: String(index), label: item.title, note: item.detail })),
        choose: id => profile.set(Number(id)),
        actions: [{ label: zh.manage, onPress: props.subscriptions }],
      })}>
        <Glyph path={glyphs.cloud} box={100} fill size={32} color={token("foreground")} />
        <Text class="text-foreground text-[15px] font-semibold">{chosen().title}</Text>
        <Glyph path={glyphs.forward} size={12} weight={2.6} color={token("muted-foreground")} />
      </GlassButton>
      <GlassButton label={zh.nodes} round onPress={() => props.nodes()}>
        <Glyph path={glyphs.globe} size={22} weight={2} color={token("foreground")} />
      </GlassButton>
      </If>
    </View>

    <View class="absolute left-5 right-5" style={{ top: top() + 54 }}>
      <View class="flex-row items-center gap-2.5 h-[41px]">
        <View class={busy() ? "animate-spin" : ""}><Glyph path={titleIcon()} size={32} weight={2.1} color={tone()} /></View>
        <Text class="text-[34px] font-bold" style={{ color: tone() }} role="header" accessibilityLiveRegion="polite">{title()}</Text>
      </View>
      <View class="mt-1.5 gap-0.5">
        <Line class="text-foreground text-[15px] leading-5">{first()}</Line>
        <Line class="text-subtle text-[13px] leading-[18px]">{second()}</Line>
      </View>
    </View>

    <View class="absolute left-3 right-3" style={{ bottom: props.bottom }}>
      {/* With no subscription yet, the card is the way in: sign in to a provider or import one. */}
      <If when={hasProfile()} else={
        <View class="p-[17px] gap-3.5" style={liquid(22)}>
          <View class="gap-1 px-1">
            <Text class="text-foreground text-[17px] font-semibold" role="header">{zh.firstTitle}</Text>
            <Text class="text-muted-foreground text-[15px]">{zh.firstBody}</Text>
          </View>
          <CardAction testID="sign-in" variant="primary" icon={glyphs.person} label={zh.signIn} onPress={() => props.addProvider()} />
          <CardAction testID="import" variant="tinted" icon={glyphs.plus} label={zh.importSub} onPress={() => props.subscriptions()} />
        </View>
      }>
        <ConnectionCard {...props} fallback={fallback()} />
      </If>
    </View>
  </View>;
}

function ConnectionCard(props: MobileHomeProps & { fallback: Node }) {
  const home = props.home;
  const phase = () => home.phase();
  const on = () => phase() === "on";
  const busy = () => phase() === "connecting" || phase() === "disconnecting";
  const failed = () => phase() === "failed";
  const smart = () => home.mode() === "smart";
  const direct = () => home.bypass();
  const node = () => home.node();
  function detail() {
    if (direct()) return zh.notThroughProxy;
    if (smart()) return failed() ? `${zh.groups[0]} → ${node().name} ·` : on() ? `${zh.policies} ·` : zh.policies;
    const latency = node().latency;
    const prefix = `${home.mode() === "global" ? zh.modes.global : zh.groups[0]} · ${node().protocol} ·`;
    return phase() === "off" && latency !== null ? `${prefix} ${zh.last} ${latency} ms` : prefix;
  }
  const delay = () => failed() ? zh.noReply : phase() === "off" || node().latency === null ? "" : `${node().latency} ms`;

  return <View class="p-[17px] gap-3.5" style={liquid(22)}>
    <View class="flex-row items-center gap-3 min-h-[39px]">
      <If when={!smart() && !direct()} else={
        <View class="size-[39px] rounded-full items-center justify-center bg-accent">
          <Glyph path={direct() ? glyphs.direct : glyphs.branch} size={20} weight={2} color={token("accent-foreground")} />
        </View>
      }>
        <Flag code={node().region.code} size={39} ring={token("flag-ring")} />
      </If>
      <View class="flex-1 gap-0.5">
        <Text class="text-foreground text-[17px] font-semibold line-clamp-1">{direct() ? zh.modes.direct : smart() ? zh.smart : node().name}</Text>
        <View class="flex-row items-center">
          <Text class="text-muted-foreground text-[13px] line-clamp-1">{detail()}</Text>
          <If when={smart() && on()}>
            <View class="flex-row items-center ml-1 mr-1">
              <Each of={home.exits()}>{(region, index) =>
                <View class="rounded-full p-[1.5px] bg-card" style={{ marginLeft: index() === 0 ? 0 : -6 }}>
                  <Flag code={region().code} size={16} ring={token("flag-ring")} />
                </View>
              }</Each>
            </View>
            <Text class="text-muted-foreground text-[13px]">{zh.exits(home.exits().length)}</Text>
          </If>
          <If when={!direct() && (!smart() || failed()) && !!delay()}>
            <Text class={`ml-1 text-[13px] ${failed() ? "text-destructive" : latencyClass(node().latency)}`}>{delay()}</Text>
          </If>
        </View>
      </View>
      <If when={!direct()}>
        <Button accessibilityLabel={smart() ? zh.view : zh.change} disabled={phase() === "disconnecting"}
          onPress={() => props.nodes()} class="flex-row items-center gap-0.5 min-h-11 pl-2 active:opacity-60">
          <Text class="text-accent-foreground text-[15px] font-medium">{smart() ? zh.view : zh.change}</Text>
          <Glyph path={glyphs.forward} size={14} weight={2.4} color={token("accent-foreground")} />
        </Button>
      </If>
    </View>
    {/* The mode is a preference: it can be chosen before connecting and applies from the next connection. */}
    <ModeSwitch label={zh.mode} options={zh.modes} value={home.mode()} disabled={false} choose={(mode: Mode) => home.mode.set(mode)} />
    <If when={failed()} else={
      <CardAction testID="connect" variant={on() ? "danger" : phase() === "off" ? "primary" : "tinted"}
        icon={glyphs.power} busy={busy()} disabled={phase() === "disconnecting"} onPress={home.activate}
        label={phase() === "connecting" ? `${zh.title.connecting} · ${zh.cancel}` : zh.action[phase()]} />
    }>
      <View class="flex-row gap-2.5">
        <CardAction class="w-28" variant="tinted" icon={glyphs.retry} label={zh.action.failed} onPress={home.activate} />
        <CardAction class="flex-1" testID="connect" variant="primary" label={`${zh.useInstead} ${props.fallback.name}`}
          trailing={props.fallback.latency === null ? undefined : `${props.fallback.latency} ms`}
          onPress={() => home.select(props.fallback)} />
      </View>
    </If>
  </View>;
}
