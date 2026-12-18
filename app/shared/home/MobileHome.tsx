import { type AnimatedNode, AnimatedValue, cleanup, computed, effect, platform, reduceMotion, safeArea, signal, Text, token, untracked, View } from "nsh";
import { feel, unfold } from "../../ui/feel";
import type { JSX } from "nsh/types";
import { Button } from "nsh/base";
import { Glyph } from "../../ui/Controls";
import { Flag } from "../../ui/Flag";
import { CardAction, Cell, type Choice, GlassButton, glyphs, liquid, ModeSwitch } from "../../ui/Mobile";
import { hasProfile } from "./profiles";
import type { Skin } from "../../ui/skin";
import type { Node, Region } from "../fixtures/home";
import { knownPoint, localPoint } from "../state/place";
import type { HomeState, Mode } from "../state";
import { zh } from "../zh";
import { fitExits, mapFocus, placed, placeTags, standing, type Fit } from "../geo";
import { currentFirst, exitTag, FIT_FLOOR, FRAMING_MS, latencyText, latencyTone, PINCH, sameFit } from "../Map";
import { strip, StripMap, tile, world, wrap } from "./StripMap";
import { contentEdges, firstRow } from "../../ui/span";
import { nodeLabel } from "./label";

export interface MobileHomeProps {
  home: HomeState;
  skin: Skin;
  bottom: number;
  nodes: (region?: number) => void;
  subscriptions: () => void;
  addProvider: () => void; addSubscription?: () => void;
  choose: (request: Choice) => void;
  lead?: number;
  fold?: number | null;
}

const tones = { on: "success", connecting: "info", disconnecting: "info", off: "destructive", failed: "destructive" } as const;
const android = platform.os === "android";

function Line(props: { children: JSX.Element | string; class: string }) {
  return <Text class={`${props.class} line-clamp-1`}>{props.children}</Text>;
}

export function RoutingButton(props: { home: HomeState; onPress: () => void }) {
  return <If when={props.home.mode() === "global" && props.home.node().name} else={
    <GlassButton testID="nodes" label={zh.routing} round onPress={props.onPress}>
      <Glyph path={glyphs.globe} size={22} weight={2} color={token("foreground")} />
    </GlassButton>
  }>
    <GlassButton testID="nodes" label={`${zh.routing}, ${nodeLabel(props.home.node().name)}`} class="pl-2 pr-3 gap-2 max-w-[180px]" onPress={props.onPress}>
      <Flag code={props.home.node().region.code} size={28} ring={token("flag-ring")} />
      <Text class="text-foreground text-[15px] font-semibold line-clamp-1 shrink">{nodeLabel(props.home.node().name)}</Text>
      <Glyph path={glyphs.forward} size={12} weight={2.6} color={token("muted-foreground")} />
    </GlassButton>
  </If>;
}

export function MobileHome(props: MobileHomeProps) {
  const home = props.home;
  const pan = { x: new AnimatedValue(0), y: new AnimatedValue(0) };
  const fit = new AnimatedValue(1);
  const pinch = new AnimatedValue(1);
  const scale = fit.mul(pinch.interpolate(PINCH));
  const centre = { x: new AnimatedValue(0), y: new AnimatedValue(0) };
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
      await Promise.all([pan.x.timing(0, { duration }), pan.y.timing(0, { duration })]);
      moved.set(false);
    }, 5000);
  };
  const release = async () => {
    const [x, y, kept] = await Promise.all([pan.x.getValue(), pan.y.getValue(), fit.getValue()]);
    pan.x.set(wrap(x, tile.width * kept));
    pan.y.set(wrap(y, tile.height * kept));
    settle();
  };
  const releasePinch = async () => {
    const factor = await pinch.getValue();
    pinch.set(Math.min(PINCH.inputRange[1], Math.max(PINCH.inputRange[0], factor)));
    if (reduceMotion()) pinch.set(1);
    else await pinch.spring(1);
    const [x, y] = await Promise.all([pan.x.getValue(), pan.y.getValue()]);
    if (Math.abs(x) >= 0.5 || Math.abs(y) >= 0.5) return settle();
    clearTimeout(recentre);
    moved.set(false);
  };
  const width = signal(390);
  const top = () => android ? safeArea().top : firstRow();
  const left = () => contentEdges().left;
  const right = () => contentEdges().right;
  const mapTop = () => top() + 82;
  const height = signal(0);
  const statusBottom = signal(0);
  const cardTop = signal(0);
  let rested: readonly number[] | null = null;
  const lead = () => props.lead ?? 0;
  const fold = () => props.fold ?? null;
  const area = () => {
    const above = statusBottom() || mapTop() + 60;
    return { left: left() + lead(), right: width() - right(), top: above,
      bottom: fold() ?? (cardTop() || (height() ? height() - props.bottom - 180 : above + 400)) };
  };
  const focus = () => {
    const free = area();
    return { x: (free.left + free.right) / 2, y: Math.round((free.top + free.bottom) / 2) };
  };
  const phase = () => home.phase();
  const mode = () => home.mode();
  const on = () => phase() === "on";
  const busy = () => phase() === "connecting" || phase() === "disconnecting";
  const direct = () => home.bypass();
  const smart = () => mode() === "smart";
  const lit = (): Region[] => {
    if (direct() || phase() === "off" || phase() === "failed") return [];
    if (smart() && on()) return currentFirst(home.exits(), home.node().region);
    return [home.node().region];
  };
  const view = computed<Fit>(() => {
    const carrying = on() || busy(), exits = lit().map(region => region.point), local = localPoint().point;
    const point = mapFocus(carrying, home.node().region.point, local, { exits, last: rested, regions: home.regions().map(region => region.point) });
    rested = standing(carrying, home.node().region.point, local, exits) ?? rested;
    const shown = exits.filter(placed);
    if (shown.length < 2) return { center: point, scale: 1 };
    const free = area();
    return fitExits(shown, { width: free.right - free.left, height: free.bottom - free.top },
      { zoom: strip.zoom, floor: FIT_FLOOR, pad: { x: 72, y: 40 }, wrap: world.width });
  }, { equals: sameFit });
  const aim = { x: new AnimatedValue(0), y: new AnimatedValue(0) };
  let framed = false;
  effect(() => {
    const target = view(), middle = focus();
    const glide = framed && !reduceMotion();
    framed = true;
    const moves: [AnimatedValue, number][] = [[centre.x, target.center[0]], [centre.y, target.center[1]], [fit, target.scale], [aim.x, middle.x], [aim.y, middle.y]];
    for (const [value, to] of moves) {
      if (glide) void value.timing(to, { duration: FRAMING_MS, easing: "easeInOut" });
      else value.set(to);
    }
  });
  const cardWidth = () => Math.min(props.skin.card, width() - lead() - 24);
  const row = () => android && height() > 0 && height() < 480 && cardWidth() >= 340;
  const toneName = () => on() && direct() ? "info" : tones[phase()];
  const tone = () => token(toneName()).slice(0, 7);
  const fallback = () => home.nodes().find(server => server.latency !== null && server.name !== home.node().name) ?? home.nodes()[0];
  const labelled = () => [...home.nodes()].filter(server => server.latency !== null && server.region !== home.node().region)
    .sort((a, b) => a.latency! - b.latency!)[0]?.region ?? home.nodes()[0]?.region;
  const named = (): Region[] => (lit().length ? lit() : [labelled()]).filter(region => region?.point.length);
  const widths = signal<Record<number, number>>({});
  const nearest = (point: readonly number[], target: Fit) => [target.center[0] + wrap(point[0] - target.center[0], world.width), point[1]];
  const tagged = computed(() => {
    const shown = named(), exits = lit(), target = view(), middle = focus(), free = area();
    const resting = strip.zoom * target.scale;
    const drawn = [...shown, ...home.regions().filter(region => !shown.includes(region) && placed(region.point))];
    const dots = drawn.map(region => {
      const point = nearest(region.point, target);
      return { x: middle.x + (point[0] - target.center[0]) * resting, y: middle.y + (point[1] - target.center[1]) * resting, radius: exits.includes(region) ? 8 : 5 };
    });
    const room = { left: free.left + 8, top: free.top, right: free.right - 8, bottom: free.bottom };
    const boxes = placeTags(shown.map((region, index) => ({ dot: index, width: widths()[region.index] ?? 0, height: 24 })), dots, room, 16);
    return new Map(shown.map((region, index) => [region.index, { box: boxes[index], dot: dots[index] }]));
  });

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
    if (phase() === "failed" && home.problem()) return home.problem()!;
    if (home.notice()) return home.notice()!;
    if (phase() === "failed") return smart()
      ? `${zh.groups[0]} → ${zh.unreachableIn(nodeLabel(node.name))} · ${zh.noReply}`
      : `${zh.unreachable(nodeLabel(node.name))} · ${zh.noReply}`;
    if (phase() === "off") return zh.local;
    if (phase() === "disconnecting") return zh.disconnecting;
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
    <StripMap regions={home.regions()} focus={aim} anchor={centre} here={on() || busy() ? null : knownPoint()} lit={lit()} tone={tone()} pan={pan} onPanStart={hold} onPanEnd={release}
      pinch={pinch} scale={scale} onPinchStart={hold} onPinchEnd={releasePinch} />
    <View class="absolute left-0 right-0 top-0 transition-colors duration-300 motion-reduce:transition-none"
      style={{ height: top() + 206, backgroundImage: `linear-gradient(${tone()}47, ${tone()}00)` }} />

    <If when={hasProfile() && phase() === "on"}>
      <Each of={named()} key={region => region.index}>{region => {
        const tag = () => exitTag(home, region());
        const spot = () => tagged().get(region().index);
        const box = () => spot()?.box ?? null;
        const follow = (): [AnimatedNode, AnimatedNode] => {
          const at = spot()?.dot, point = nearest(region().point, view());
          if (!at) return [pan.x, pan.y];
          return [centre.x.mul(-1).add(point[0]).mul(scale).mul(strip.zoom).add(aim.x).add(pan.x).sub(at.x),
            centre.y.mul(-1).add(point[1]).mul(scale).mul(strip.zoom).add(aim.y).add(pan.y).sub(at.y)];
        };
        const delay = () => latencyText(tag().latency);
        const shown = () => !moved() && !!box() && !!widths()[region().index];
        const measure = (size: number) => { if (widths()[region().index] !== size) widths.update(all => ({ ...all, [region().index]: size })); };
        return <Button accessibilityLabel={zh.mapRegion(tag().name, delay())}
          onPress={() => props.nodes(region().index)} onLayout={({ bounds }) => measure(bounds.size.width)}
          class="absolute h-6 flex-row items-center gap-1 pl-1.5 pr-2.5 active:opacity-75 transition-opacity duration-200 motion-reduce:transition-none"
          disabled={!shown()} hitSlop={3}
          style={{ ...liquid(12), left: box()?.left ?? 0, top: box()?.top ?? 0, translate: follow(), opacity: shown() ? 1 : 0 }}>
          <Flag code={region().code} size={14} ring={token("flag-ring")} />
          <Text class="text-foreground text-[12px] font-semibold">{tag().name}</Text>
          <If when={delay()}>
            <Text class="text-muted-foreground text-[12px]">·</Text>
            <Text class="text-[12px] font-medium" style={{ color: token(latencyTone(tag().latency ?? null)) }}>{delay()}</Text>
          </If>
        </Button>;
      }}</Each>
    </If>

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

    <If when={fold() !== null}><View class="absolute left-0 right-0 bottom-0 bg-background" style={{ top: fold()! }} /></If>
    <View class="absolute items-center" style={{ left: 12 + left() + lead(), right: 12 + right(), ...(fold() !== null ? { top: fold()! + 24 } : { bottom: props.bottom }) }}
      onLayout={({ bounds }) => cardTop.set(bounds.origin.y)}>
      <View class="w-full gap-3" style={{ maxWidth: props.skin.card }}>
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
        <If when={fold() !== null}>
          <View class="rounded-[20px] overflow-hidden bg-list">
            <Cell testID="routing" title={smart() || !home.node().name ? zh.routing : nodeLabel(home.node().name)}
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

  const across = () => !!props.row && !failed();
  return <View class="p-[17px] gap-3.5" classList={{ "flex-row items-center": across() }} style={liquid(22)}>
    <View classList={{ "flex-1": across() }}>
      <ModeSwitch label={zh.mode} options={zh.modes} value={home.mode()} disabled={false} choose={(mode: Mode) => { unfold(); home.mode.set(mode); }} />
    </View>
    <If when={failed()} else={
      <CardAction testID="connect" variant={on() ? "danger" : phase() === "off" ? "primary" : "tinted"}
        icon={glyphs.power} busy={busy()} disabled={phase() === "disconnecting"} onPress={activate} class={across() && props.iconOnly ? "w-14 px-0" : ""}
        accessibilityLabel={phase() === "connecting" ? `${zh.title.connecting} · ${zh.cancel}` : zh.action[phase()]}
        label={across() && props.iconOnly ? "" : phase() === "connecting" ? `${zh.title.connecting} · ${zh.cancel}` : zh.action[phase()]} />
    }>
      <If when={props.fallback} else={
        <CardAction testID="connect" variant="primary" icon={glyphs.retry} label={zh.action.failed} onPress={activate} />
      }>
        <View class="flex-row gap-2.5">
          <CardAction class="w-28" variant="tinted" icon={glyphs.retry} label={zh.action.failed} onPress={activate} />
          <CardAction class="flex-1" testID="connect" variant="primary" label={`${zh.useInstead} ${nodeLabel(props.fallback!.name)}`}
            trailing={props.fallback!.latency === null ? undefined : `${props.fallback!.latency} ms`}
            onPress={() => home.select(props.fallback!)} />
        </View>
      </If>
    </If>
  </View>;
}
