import { signal, token, View } from "nsh";
import { Button, Empty, FormDialog, Icon, Label, Segmented, os } from "../ui/Desktop";
import { Status } from "../ui/Controls";
import type { Skin } from "../ui/skin";
import type { DesktopApp } from "./desktop/app";
import { home as words } from "./desktop/strings";
import { nodes, traffic } from "./fixtures/home";
import { hasProfile } from "./home/profiles";
import { ExitMap } from "./Map";
import { Servers } from "./Servers";
import type { HomeState, Mode } from "./state";
import { zh } from "./zh";

// The desktop home (D122): the node panel beside the map, as the boards draw it, with the decisions
// over them — the status names no single node in Smart mode (D20), no session or usage cards (D21,
// D22), the mode works before connecting (D25), the map centres the exit or the local IP's place (D81).
// The card holds the mode, what needs doing (a failure's way out, an authorization, the network) and
// one full-width button.

type Tone = "success" | "destructive" | "info" | "muted-foreground";

export function Home(props: { home: HomeState; skin: Skin; change?: () => void; app?: DesktopApp }) {
  const { home, skin } = props;
  const app = props.app;
  const width = signal(960);
  const picker = signal(false);
  const guide = signal(false);
  const why = signal(false);
  const wide = () => width() >= skin.panel + 420;
  const phase = () => home.phase();
  const on = () => phase() === "on";
  const busy = () => phase() === "connecting" || phase() === "disconnecting";
  const smart = () => home.mode() === "smart";
  const direct = () => home.bypass();
  const authorizing = () => !!app?.authorizing();
  const offline = () => !!app?.offline() && phase() !== "off";
  const waiting = () => authorizing() || offline();
  const toneName = (): Tone => waiting() ? "muted-foreground" : on() ? direct() ? "info" : "success" : busy() ? "info" : "destructive";
  const tone = () => token(toneName()).slice(0, 7);
  const place = () => `${home.node().region.name} · ${home.node().name}`;
  const fallback = () => nodes.find(server => server.latency !== null && server !== home.node()) ?? nodes[0];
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
    if (phase() === "failed") return smart() ? `${zh.groups[0]} → ${zh.unreachableIn(node.name)} · ${zh.noReply}` : `${zh.unreachable(node.name)} · ${zh.noReply}`;
    if (phase() === "off") return zh.notProxied;
    if (phase() === "disconnecting") return zh.disconnecting;
    if (phase() === "connecting") return smart() ? `${zh.connecting} · ${zh.smart} · ${zh.policies}` : `${zh.connectingTo(place())} · ${node.protocol}`;
    if (direct()) return words.directLine;
    return smart() ? `${zh.byRules} · ${home.exits().map(region => region.name).join("、")}` : place();
  }
  function second() {
    if (phase() === "off" || phase() === "failed" || authorizing()) return zh.local;
    if (busy()) return zh.pendingProxy;
    if (offline()) return traffic.elapsed;
    return `${zh.connected} ${traffic.elapsed}   ↓ ${traffic.down}   ↑ ${traffic.up}`;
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
  return <View class="flex-1 flex-row bg-background" onLayout={({ bounds }) => width.set(bounds.size.width)}>
    <If when={wide() || picker()}>
      <View class="shrink-0" style={{ width: wide() ? skin.panel : "100%" }}>
        <If when={!wide()}><View class="p-2"><Button variant="ghost" icon="chevronLeft" label={zh.back} onPress={() => picker.set(false)} /></View></If>
        <Servers home={home} skin={skin} app={app} compact={!wide()} close={() => picker.set(false)} />
      </View>
    </If>
    <If when={wide() || !picker()}>
      <View class="flex-1 overflow-hidden" testID="home-stage">
        <ExitMap home={home} tone={tone()} skin={skin} waiting={waiting()} />
        <If when={offline() && os === "linux"}>
          <View class="flex-row items-center justify-center gap-4 bg-primary/30" style={{ minHeight: 42 }}>
            <Label weight="medium">{words.offlineBanner}</Label>
            <Button size="small" label={words.networkSettings} onPress={() => app?.settings.system("systemSettings")} />
          </View>
        </If>
        <View class="gap-1" style={{ paddingHorizontal: skin.insetX, paddingTop: skin.insetY }}>
          <View class="flex-row items-center gap-2">
            <Status label={title()} tone={tone()} skin={skin} busy={busy() || waiting()} protected={on() && !direct() && !waiting()} failed={phase() === "failed"} />
            <If when={on() && home.mode() === "global" && !waiting()}><View class="rounded-full px-2 py-0.5 bg-info/15"><Label size="small" tone="info">{zh.modes.global}</Label></View></If>
          </View>
          <Label weight="bold">{first()}</Label>
          <Label size="small" tone="muted">{second()}</Label>
        </View>
        <View class="flex-1" />
        <View class="w-full items-center" style={{ paddingHorizontal: skin.insetX, paddingBottom: skin.insetY }}>
          <If when={!hasProfile()} else={
            <View testID="connection-card" class="w-full gap-3 p-4 bg-card/90 border border-foreground/10 shadow-lg"
              style={{ maxWidth: skin.card, borderRadius: skin.radius, glassEffect: skin.glass ? "regular" : undefined, backdropFilter: skin.glass || skin.fluent ? "blur(22px)" : undefined }}>
              <If when={!wide()}>
                <View class="flex-row items-center gap-2">
                  <View class="flex-1 gap-0.5">
                    <Label weight="bold">{smart() ? zh.smart : direct() ? zh.modes.direct : home.node().name}</Label>
                    <Label size="small" tone="muted">{smart() ? zh.policies : direct() ? zh.notThroughProxy : `${zh.modes.global} · ${home.node().protocol}`}</Label>
                  </View>
                  <Button label={zh.change} variant="ghost" onPress={props.change ?? (() => picker.set(true))} />
                </View>
              </If>
              <If when={phase() === "failed" && !waiting()}>
                <Strip tone="warn" title={words.measured(fallback().name, fallback().latency ?? 0)}
                  action={words.useInstead(fallback().name)} onAction={() => home.select(fallback())} />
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
            <View testID="first-use" class="w-full gap-3 p-5 bg-card/90 border border-foreground/10 shadow-lg"
              style={{ maxWidth: skin.card, borderRadius: skin.radius, glassEffect: skin.glass ? "regular" : undefined }}>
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
      describe={`${props.status}，${props.label}`} label={props.label} disabled={props.disabled} onPress={props.onPress}
      caption={props.label} />
  </View>;
}

