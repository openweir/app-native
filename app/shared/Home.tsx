import { cleanup, effect, reservedRegions, safeArea, signal, token, View, windowSize, type JSX } from "nsh";
import { Button, Empty, FormDialog, glass, Icon, Label, Segmented, os } from "../ui/Desktop";
import { Status } from "../ui/Controls";
import type { Skin } from "../ui/skin";
import type { DesktopApp } from "./desktop/app";
import { home as words } from "./desktop/strings";
import { nodes, traffic } from "./fixtures/home";
import { hasProfile } from "./home/profiles";
import { ExitMap, type MapRoom } from "./Map";
import { besideFolds, contentEdges, firstRow } from "../ui/span";
import { Servers } from "./Servers";
import type { HomeState, Mode } from "./state";
import { spoken } from "./strings/feedback";
import { zh } from "./zh";

// The desktop home (D122): the node panel beside the map, as the boards draw it, with the decisions
// over them — the status names no single node in Smart mode (D20), no session or usage cards (D21,
// D22), the mode works before connecting (D25), the map centres the exit or the local IP's place (D81).
// The card holds the mode, what needs doing (a failure's way out, an authorization, the network) and
// one full-width button.

type Tone = "success" | "destructive" | "info" | "muted-foreground";

/** The connection's color (the status, the map's glow) and whether it waits for the system or the network. */
function statusOf(home: HomeState, app?: DesktopApp) {
  const phase = () => home.phase();
  const busy = () => phase() === "connecting" || phase() === "disconnecting";
  const authorizing = () => !!app?.authorizing();
  const offline = () => !!app?.offline() && phase() !== "off";
  const waiting = () => authorizing() || offline();
  const toneName = (): Tone => waiting() ? "muted-foreground" : phase() === "on" ? home.bypass() ? "info" : "success" : busy() ? "info" : "destructive";
  return { authorizing, offline, waiting, tone: () => token(toneName()).slice(0, 7) };
}

/** The room between the node panel and the window's edges (D170). */
const gapOf = (skin: Skin) => skin.glass ? 8 : 12;
/** The narrowest a tablet's floating node panel gets, beside a 420 pt card (D182). */
const PANEL_MIN = 320;
/** Whether the home is wide enough for the node panel beside the map (D122). */
const wideFor = (skin: Skin, width: number) => width >= skin.panel + 420;

/** What the home leaves of the map, in the window: beside the node panel, between the status and the card (D81,
 * D170). The home measures it from its own layout whenever that moves (a resize, the panel coming or going, the
 * card growing), so the exit centres in the map that shows. */
const mapRoom = signal<MapRoom | null>(null);
type Measurable = { measure(): Promise<{ bounds: { size: { width: number; height: number } }; pagePosition: { x: number; y: number } } | null> };

/** The home's map over the whole window (D170): the window draws it first, under its sidebar and title bar (`lead`,
 * `top`) and the home's panels, so they come first to screen readers and the keyboard; the exit centres in what
 * they leave of it. */
export function HomeMap(props: { app: DesktopApp; skin: Skin; lead: number; top?: number }) {
  const status = statusOf(props.app.home, props.app);
  const panel = () => wideFor(props.skin, windowSize().width - props.lead) && hasProfile() ? gapOf(props.skin) + props.skin.panel : 0;
  return <ExitMap home={props.app.home} tone={status.tone()} skin={props.skin} waiting={status.waiting()} top={props.top} inset={props.lead + panel()}
    room={mapRoom()} />;
}

export function Home(props: { home: HomeState; skin: Skin; change?: () => void; app?: DesktopApp;
  /** How far the card and the node panel stand from the bottom edge, over a tab bar floating there and the safe
   * area (a tablet's window, D182). */ bottom?: number;
  /** Told the part of the window the status and the card keep to (window points across, a tablet's home): the tab bar
   * floating at the bottom centres under the card there (D182). */ stage?: (span: { start: number; end: number } | null) => void;
  /** A tablet's top-right button for a window too narrow for the node panel (the phone's, D26, D182), given what
   * opens the panel over the window. */ nodesButton?: (open: () => void) => JSX.Element;
  /** How far the node panel floating beside the card stands from the bottom edge (a tablet's: down to the bottom
   * bar's line, the full height, D182); else as the card. */ panelBottom?: number }) {
  const { home, skin } = props;
  const app = props.app;
  const width = signal(960);
  const picker = signal(false);
  const guide = signal(false);
  const why = signal(false);
  // A tablet's panel narrows from 384 to 320 so the card keeps 420 beside it (D182); a desktop's keeps its width.
  const own = !!skin.mobile;
  const gap = gapOf(skin);
  const lead = () => own ? contentEdges().left : 0;
  const trail = () => own ? contentEdges().right : 0;
  const room = () => width() - lead() - trail() - 3 * gap - 420;
  const wide = () => own ? room() >= PANEL_MIN : wideFor(skin, width());
  const phase = () => home.phase();
  const on = () => phase() === "on";
  const busy = () => phase() === "connecting" || phase() === "disconnecting";
  const smart = () => home.mode() === "smart";
  const direct = () => home.bypass();
  const { authorizing, offline, waiting, tone } = statusOf(home, app);
  // Where the map shows between the panel, the status and the card, for the exit to centre in (HomeMap).
  let stage: Measurable | undefined, status: Measurable | undefined, below: Measurable | undefined;
  let turn = 0;
  cleanup(() => { turn++; });
  async function measureRoom() {
    const mine = ++turn;
    const [area, top, bottom] = await Promise.all([stage?.measure(), status?.measure(), below?.measure()]);
    if (mine !== turn || !area || !top || !bottom) return;
    const room = { left: area.pagePosition.x, right: area.pagePosition.x + area.bounds.size.width,
      top: top.pagePosition.y + top.bounds.size.height, bottom: bottom.pagePosition.y };
    const now = mapRoom();
    if (!now || now.left !== room.left || now.right !== room.right || now.top !== room.top || now.bottom !== room.bottom) mapRoom.set(room);
  }
  const place = () => `${home.node().region.name} · ${home.node().name}`;
  // Another node to use when this one failed: the fastest that answered (the kernel's, on the business layer).
  const fallback = () => (home.isLive() ? [...home.nodes()].filter(server => server.latency !== null).sort((a, b) => a.latency! - b.latency!) : nodes)
    .find(server => server.latency !== null && server !== home.node()) ?? (home.isLive() ? null : nodes[0]);
  function title() {
    if (authorizing()) return words.authorizing;
    if (offline()) return words.offlineTitle;
    if (on() && direct()) return zh.modes.direct;
    return zh.title[phase()];
  }
  // The status's two lines: where traffic goes (or why it does not), then since when and how fast.
  function first() {
    if (authorizing()) return words.authBody;
    if (offline()) return words.offlineBody;
    const node = home.node();
    // On the business layer the failure says itself: the refusal or the tunnel's error (D142).
    if (phase() === "failed" && home.isLive()) return home.problem() ?? zh.title.failed;
    if (phase() === "failed") return smart() ? `${zh.groups[0]} → ${zh.unreachableIn(node.name)} · ${zh.noReply}` : `${zh.unreachable(node.name)} · ${zh.noReply}`;
    if (phase() === "off") return zh.notProxied;
    if (phase() === "disconnecting") return zh.disconnecting;
    if (phase() === "connecting") return smart() ? `${zh.connecting} · ${zh.smart} · ${zh.policies}` : `${zh.connectingTo(place())} · ${node.protocol}`;
    if (direct()) return words.directLine;
    const exits = zh.list(home.exits().map(region => region.name).filter(Boolean));
    return smart() ? exits ? `${zh.byRules} · ${exits}` : zh.byRules : place();
  }
  function second() {
    if (phase() === "off" || phase() === "failed" || authorizing()) return zh.local;
    if (busy()) return zh.pendingProxy;
    const now = home.isLive() ? home.traffic() : traffic;
    if (offline()) return now.elapsed;
    return `${zh.connected} ${now.elapsed}   ↓ ${now.down}   ↑ ${now.up}`;
  }
  function connect() {
    if (app?.needsAuthorization() && phase() === "off") {
      if (os === "macos") guide.set(true);
      app.authorizing.set(true);
      return;
    }
    home.activate();
  }
  function cancelWaiting() {
    app?.authorizing.set(false);
    if (offline()) { app?.offline.set(false); home.phase.set("off"); }
  }
  function authorize() {
    guide.set(false);
    app?.authorizing.set(false);
    app?.needsAuthorization.set(false);
    home.activate();
  }
  const label = () => phase() === "connecting" ? `${zh.title.connecting} · ${zh.cancel}` : phase() === "failed" ? zh.action.failed : zh.action[phase()];
  const panel = () => (wide() && hasProfile()) || picker();
  // D170: on the desktops the window draws the map under everything (HomeMap); the node panel floats over it, in
  // each desktop's own material — macOS 26's Liquid Glass (as Maps' sidebar floats), Windows 11's Acrylic card,
  // libadwaita's card — and the rest of the home lets presses through to the map (it can be dragged).
  // D185, D182: an iPad (a tablet's window, the Mac's iPad app, an unfolded phone) lays its home out the same way,
  // drawing the map itself: it runs to every edge, under the tab bar floating at the bottom and the node panel floating
  // at the leading edge in Liquid Glass (as Maps' panel floats on iPadOS 26); the status and the card keep to the safe
  // area, each side its own (iPhone Duo's vertical bar on one, with the rail in it), and to one side of a fold. The cards are Liquid Glass.
  const floating = !skin.mobile || !!skin.glass;
  const through = floating ? { pointerEvents: "box-none" as const } : {};
  // A tablet's home (D182): the status and the panel from the first row (8 pt under the safe area, never above 24),
  // the card and the panel standing on the tab bar's room at the bottom.
  const top = () => firstRow();
  const bottom = () => props.bottom ?? safeArea().bottom + 20;
  // The panel's width, and where a fold across it (an iPhone Duo half open) makes it stop short.
  const fold = () => reservedRegions().find(region => region.kind === "division" && region.bounds.size.height > region.bounds.size.width);
  const panelWidth = () => {
    if (!own) return skin.panel;
    const start = lead() + gap;
    const across = fold();
    const before = across && across.bounds.origin.x > start ? across.bounds.origin.x - gap - start : Infinity;
    return Math.min(skin.panel, room(), before);
  };
  const card = skin.glass ? "overflow-hidden" : skin.fluent ? "overflow-hidden bg-card/90 border border-foreground/10 shadow-lg"
    : "overflow-hidden bg-card border border-foreground/10 shadow-sm";
  // A tablet's panel rounds as its card does; macOS's as its sidebar.
  const surface = skin.glass ? glass(own ? skin.radius : 18) : skin.fluent ? { borderRadius: 8, backdropFilter: "blur(22px)" } : { borderRadius: 12 };
  // Where the stage beside the panel starts, and the part of it the status, the card and the exit keep to: inside the
  // safe area, on the larger side of a fold across it (an iPhone Duo half open). The exit centres in it (D81).
  const stageStart = () => panel() && wide() ? lead() + gap + panelWidth() : 0;
  const region = () => own ? besideFolds(Math.max(stageStart(), lead()), width() - trail()) : { start: stageStart(), end: width() };
  if (props.stage) {
    effect(() => props.stage!(region()));
    cleanup(() => props.stage!(null));
  }
  const padStart = () => skin.insetX + region().start - stageStart();
  const padEnd = () => skin.insetX + width() - region().end;
  return <View class="flex-1 flex-row" classList={{ "bg-background": !floating }} style={through}
    onLayout={({ bounds }) => { width.set(bounds.size.width); void measureRoom(); }}>
    <If when={own && floating}>
      <ExitMap home={home} tone={tone()} skin={skin} waiting={waiting()} top={top()} inset={region().start} trailing={width() - region().end} />
    </If>
    {/* With no subscription the node panel has nothing to list: the map takes the width and the first-use
        card is the way in (D122). */}
    <If when={panel()}>
      <View class={`shrink-0 ${floating ? card : ""}`}
        style={floating ? { ...surface, width: wide() ? panelWidth() : undefined, flex: wide() ? undefined : 1,
          marginTop: own ? top() : gap, marginBottom: own ? (wide() ? props.panelBottom ?? bottom() : bottom()) : gap,
          marginLeft: lead() + gap, marginRight: wide() ? 0 : trail() + gap }
          : { width: wide() ? skin.panel : "100%" }}>
        <If when={!wide()}><View class="p-2 flex-row"><Button variant="ghost" icon="chevronLeft" label={zh.back} onPress={() => picker.set(false)} /></View></If>
        <Servers home={home} skin={skin} app={app} compact={!wide()} close={() => picker.set(false)} />
      </View>
    </If>
    <If when={wide() || !picker()}>
      <View class="flex-1 overflow-hidden" testID="home-stage" style={through} ref={(view: Measurable) => { stage = view; }} onLayout={() => void measureRoom()}>
        <If when={!floating}><ExitMap home={home} tone={tone()} skin={skin} waiting={waiting()} /></If>
        <If when={offline() && os === "linux"}>
          <View class="flex-row items-center justify-center gap-4 bg-primary/30" style={{ minHeight: 42 }}>
            <Label weight="medium">{words.offlineBanner}</Label>
            <Button size="small" label={words.networkSettings} onPress={() => app?.settings.system("systemSettings")} />
          </View>
        </If>
        <View class="gap-1" style={{ ...through, paddingLeft: padStart(), paddingRight: padEnd(),
          paddingTop: own ? top() : skin.insetY }} ref={(view: Measurable) => { status = view; }} onLayout={() => void measureRoom()}>
          <View class="flex-row items-center gap-2" style={own ? { minHeight: 44 } : {}}>
            <Status label={title()} tone={tone()} skin={skin} busy={busy() || waiting()} protected={on() && !direct() && !waiting()} failed={phase() === "failed"} />
            <If when={on() && home.mode() === "global" && !waiting()}><View class="rounded-full px-2 py-0.5 bg-info/15"><Label size="small" tone="info">{zh.modes.global}</Label></View></If>
            {/* A tablet's window too narrow for the node panel has the phone's one button at the top right instead,
                opening the panel over the window (D26, D182): the panel or the button, whatever the width. */}
            <If when={own && !wide() && hasProfile() && props.nodesButton}>
              <View class="flex-1" style={through} />
              {props.nodesButton!(() => picker.set(true))}
            </If>
          </View>
          <Label weight="bold">{first()}</Label>
          <Label size="small" tone="muted">{second()}</Label>
        </View>
        <View class="flex-1" style={through} />
        <View class="w-full items-center" style={{ ...through, paddingLeft: padStart(), paddingRight: padEnd(),
          paddingBottom: own ? bottom() : skin.insetY }} ref={(view: Measurable) => { below = view; }} onLayout={() => void measureRoom()}>
          <If when={!hasProfile()} else={
            <View testID="connection-card" class={`w-full gap-3 p-4 ${own && skin.glass ? "" : "bg-card/90 border border-foreground/10 shadow-lg"}`}
              style={own && skin.glass ? { ...glass(skin.radius), maxWidth: skin.card }
                : { maxWidth: skin.card, borderRadius: skin.radius, glassEffect: skin.glass ? "regular" : undefined, backdropFilter: skin.glass || skin.fluent ? "blur(22px)" : undefined }}>
              <If when={!wide() && !own}>
                <View class="flex-row items-center gap-2">
                  <View class="flex-1 gap-0.5">
                    <Label weight="bold">{smart() ? zh.smart : direct() ? zh.modes.direct : home.node().name}</Label>
                    <Label size="small" tone="muted">{smart() ? home.isLive() ? zh.groupCount(home.groups().length) : zh.policies : direct() ? zh.notThroughProxy : `${zh.modes.global} · ${home.node().protocol}`}</Label>
                  </View>
                  <Button label={zh.change} variant="ghost" onPress={props.change ?? (() => picker.set(true))} />
                </View>
              </If>
              <If when={phase() === "failed" && !waiting() && fallback()}>
                <Strip tone="warn" title={words.measured(fallback()!.name, fallback()!.latency ?? 0)}
                  action={words.useInstead(fallback()!.name)} onAction={() => home.select(fallback()!)} />
              </If>
              <If when={authorizing()}>
                <Strip tone="warn" title={words.authorizing} body={words.authHint}
                  action={os === "macos" ? words.guide : words.why} onAction={() => os === "macos" ? guide.set(true) : why.set(true)} />
              </If>
              <Segmented wide label={zh.mode} options={(Object.keys(zh.modes) as Mode[]).map(mode => ({ value: mode, label: zh.modes[mode] }))}
                value={home.mode()} onChange={mode => home.mode.set(mode)} />
              <If when={authorizing() && os !== "macos"} else={
                <If when={offline()} else={
                  <ConnectButton testID="connect" label={label()} status={title()} busy={busy()} danger={on()} primary={phase() === "off" || phase() === "failed"}
                    disabled={phase() === "disconnecting"} onPress={connect} />
                }>
                  <ConnectButton testID="connect" label={zh.cancel} status={title()} busy onPress={cancelWaiting} />
                </If>
              }>
                <View class="flex-row gap-2">
                  <View class="flex-1"><ConnectButton testID="connect" label={words.waitingAuth} status={title()} busy disabled onPress={() => {}} /></View>
                  <Button size="large" label={zh.cancel} onPress={cancelWaiting} />
                </View>
              </If>
            </View>
          }>
            <View testID="first-use" class={`w-full gap-3 p-5 ${own && skin.glass ? "" : "bg-card/90 border border-foreground/10 shadow-lg"}`}
              style={own && skin.glass ? { ...glass(skin.radius), maxWidth: skin.card } : { maxWidth: skin.card, borderRadius: skin.radius, glassEffect: skin.glass ? "regular" : undefined }}>
              <View class="gap-1">
                <Label size="heading" weight="bold" role="header">{zh.firstTitle}</Label>
                <Label tone="muted">{zh.firstBody}</Label>
              </View>
              <View class="flex-row gap-2">
                <Button wide size="large" variant="primary" icon="user" label={zh.signIn} id="sign-in"
                  onPress={() => { app?.pending.set({ kind: "provider", url: "" }); app?.go(4); }} />
                <Button wide size="large" icon="plus" label={zh.importSub} id="import"
                  onPress={() => { app?.pending.set({ kind: "import", url: "", name: "" }); app?.go(4); }} />
              </View>
            </View>
          </If>
        </View>
      </View>
    </If>
    <FormDialog id="extension-guide" title={words.guideTitle} open={guide()} onClose={() => { guide.set(false); }} cancel={zh.cancel}
      submit={{ label: words.continue, onPress: authorize }} width={440}>
      <Label tone="muted">{words.guideIntro}</Label>
      <Each of={words.steps}>{(step, index) => <View class="gap-1 p-3 rounded-lg bg-foreground/5">
        <Label weight="bold">{`${index() + 1}. ${step()[0]}`}</Label>
        <Label size="small" tone="muted">{step()[1]}</Label>
        <If when={index() === 0}><View class="flex-row mt-1"><Button size="small" label={words.openSystemSettings} onPress={() => app?.settings.system("systemSettings")} /></View></If>
      </View>}</Each>
    </FormDialog>
    <FormDialog id="authorization-why" title={words.whyTitle} open={why()} onClose={() => why.set(false)} cancel={words.close}>
      <Label>{words.whyBody}</Label>
    </FormDialog>
  </View>;
}

/** A line in the card about what needs doing, with its one action: Fluent's InfoBar, an AdwBanner's row, a macOS notice. */
function Strip(props: { tone: "warn" | "info"; title: string; body?: string; action: string; onAction: () => void }) {
  return <View class="flex-row items-center gap-2.5 px-3 py-2 rounded-lg" classList={{ "bg-warning/15": props.tone === "warn", "bg-info/15": props.tone === "info" }}>
    <Icon name="alert" size={15} tone={props.tone === "warn" ? "warning" : "info"} />
    <View class="flex-1 gap-0.5">
      <Label size={props.body ? "body" : "small"} weight={props.body ? "bold" : "regular"}>{props.title}</Label>
      <If when={props.body}><Label size="small" tone="muted">{props.body}</Label></If>
    </View>
    <Button size="small" variant={os === "windows" ? "ghost" : "secondary"} label={props.action} onPress={props.onAction} />
  </View>;
}

/** The card's one full-width button: the platform's large button, its label saying the state too for screen readers. */
function ConnectButton(props: { testID: string; label: string; status: string; busy?: boolean; disabled?: boolean; danger?: boolean; primary?: boolean; onPress: () => void }) {
  return <View accessibilityLiveRegion="polite">
    <Button id={props.testID} size="large" wide variant={props.primary ? "primary" : props.danger ? "stop" : "secondary"} icon={props.busy ? "refresh" : "power"}
      describe={spoken(props.status, props.label)} label={props.label} disabled={props.disabled} onPress={props.onPress}
      caption={props.label} />
  </View>;
}

