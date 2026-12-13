import { cleanup, signal, Text, token, View } from "nsh";
import { Progress } from "nsh/base";
import { Action, ConnectButton, Segments, Sparkline, Status } from "../ui/Controls";
import type { Skin } from "../ui/skin";
import { nodes, usage } from "./fixtures/home";
import { ExitMap } from "./Map";
import { Servers } from "./Servers";
import type { HomeState, Mode } from "./state";
import { zh } from "./zh";

function Quota(props: { mobile: boolean }) {
  return <View class="gap-1.5" classList={{ "rounded-xl p-3 bg-card/90": !props.mobile }}>
    <Text class="text-xs text-muted-foreground">{props.mobile ? `${zh.usage} · ${zh.profile}` : zh.usage}</Text>
    <Text class="text-foreground font-semibold">{`${usage.used} / ${usage.total} GB`}</Text>
    <Progress value={usage.used / usage.total * 100} accessibilityLabel={zh.usage}
      trackClass="h-1 rounded-full bg-foreground/10" indicatorClass="h-1 rounded-full bg-primary" />
    <If when={props.mobile}><Text class="text-xs text-muted-foreground">{zh.reset}</Text></If>
  </View>;
}

function Session(props: { home: HomeState; mobile?: boolean }) {
  const current = props.home.current;
  return <View class={props.mobile ? "flex-1 gap-1" : "flex-row items-center gap-2"}>
    <View class="gap-1 flex-1">
      <Text class="text-foreground font-semibold">{`${zh.session} ${current()?.total ?? "—"}`}</Text>
      <Text class="text-xs text-muted-foreground">{current() ? `↓ ${current()!.received} · ↑ ${current()!.sent}` : zh.pending}</Text>
    </View>
    <If when={current()}><Sparkline label={zh.traffic} samples={current()?.samples ?? []} /></If>
  </View>;
}

export function Home(props: { home: HomeState; skin: Skin; change?: () => void }) {
  const { home, skin } = props;
  const width = signal(960);
  const height = signal(0);
  const picker = signal(false);
  const feedback = signal("");
  let timer: ReturnType<typeof setTimeout>;
  cleanup(() => clearTimeout(timer));
  function switchMode(mode: Mode) {
    home.mode.set(mode);
    feedback.set(zh.switched(zh.modes[mode]));
    clearTimeout(timer);
    timer = setTimeout(() => feedback.set(""), 1000);
  }
  const wide = () => !skin.mobile && width() >= skin.panel + 420;
  const direct = () => home.mode() === "direct";
  const connected = () => home.phase() === "on";
  const busy = () => home.phase() === "connecting" || home.phase() === "disconnecting";
  const status = () => connected() && direct() ? zh.modes.direct : zh.title[home.phase()];
  const tone = () => token(connected() ? direct() ? "info" : "success" : busy() ? "info" : "destructive").slice(0, 7);
  const location = () => `${home.node().region.name} · ${home.node().name}`;
  function subtitle() {
    if (home.phase() === "failed") return zh.failure;
    if (direct() || home.phase() === "off") return zh.local;
    if (home.phase() === "connecting") return `${zh.connecting} ${location()} · ${home.node().protocol}`;
    return skin.mobile ? `${location()} · ${zh.exit}` : location();
  }
  function detail() {
    const current = home.current();
    if (home.phase() === "failed") return `${home.node().name} ${zh.reason}`;
    if (direct()) return zh.direct;
    return current ? `${zh.connected} ${current.elapsed}   ↓ ${current.down}   ↑ ${current.up}` : zh.unprotected;
  }
  return <View class="flex-1 flex-row bg-background" onLayout={({ bounds }) => {
    width.set(bounds.size.width);
    height.set(bounds.size.height);
  }}>
    <If when={home.tab() === 0} else={<Text class="text-foreground text-xl p-6">{zh.tabs[home.tab()]}</Text>}>
      <If when={wide() || picker()}>
        <View class="shrink-0" style={{ width: wide() ? skin.panel : "100%" }}>
          <If when={!wide()}><Action label={zh.back} onPress={() => picker.set(false)} /></If>
          <Servers home={home} skin={skin} compact={!wide()} close={() => picker.set(false)} />
        </View>
      </If>
      <If when={wide() || !picker()}>
        <View class="flex-1 overflow-hidden items-center" style={{ paddingHorizontal: skin.insetX, paddingTop: skin.insetY,
          paddingBottom: skin.mobile ? Math.max(12, Math.min(57, height() - 730)) : skin.insetY }}>
          <ExitMap home={home} tone={tone()} skin={skin} />
          <View class="w-full flex-row justify-between items-start gap-2">
            <View class="flex-1" style={{ gap: skin.rail ? 6 : 4 }}>
              <View class="flex-row items-center gap-2">
                <Status label={status()} tone={tone()} skin={skin} busy={busy()} protected={connected() && !direct()} failed={home.phase() === "failed"} />
                <If when={connected() && home.mode() === "global"}><Text class="text-info bg-info/10 rounded-full px-2 py-1 text-xs">{zh.modes.global}</Text></If>
              </View>
              <Text class="font-semibold text-foreground">{subtitle()}</Text>
              <Text class="text-muted-foreground text-xs">{detail()}</Text>
            </View>
            <If when={!skin.mobile && width() - (wide() ? skin.panel : 0) >= 500}><Quota mobile={false} /></If>
          </View>
          <If when={home.phase() === "failed"}><Action label={zh.action.failed} onPress={home.activate} /></If>
          <View class="mt-auto w-full gap-3 p-4 bg-card/90 border border-border" android={{ elevation: 3 }}
            style={{ maxWidth: skin.card, borderRadius: skin.radius, glassEffect: skin.glass ? "regular" : undefined,
              backdropFilter: skin.glass || skin.fluent ? "blur(22px)" : undefined }}>
            <If when={!wide() && !direct()}>
              <View class="flex-row items-center">
                <View class="flex-1 gap-1">
                  <Text class="text-foreground font-bold">{home.node().name}</Text>
                  <Text class="text-xs text-muted-foreground">{`${home.mode() === "global" ? zh.modes.global : zh.groups[0]} · ${home.node().protocol} · ${home.node().latency === null ? zh.timeout : `${home.node().latency} ms`}`}</Text>
                </View>
                <Action label={zh.change} disabled={busy()} onPress={props.change ?? (() => picker.set(true))} />
              </View>
            </If>
            <If when={!skin.mobile}><Session home={home} /></If>
            <Segments skin={skin} label={zh.mode} options={zh.modes} value={home.mode()} choose={switchMode} disabled={!connected()} />
            <If when={connected() && !!feedback()}><Text class="text-muted-foreground text-xs text-center" accessibilityLiveRegion="polite">{feedback()}</Text></If>
            <ConnectButton skin={skin} label={home.phase() === "failed" ? zh.fallback : zh.action[home.phase()]} status={status()} busy={busy()}
              disabled={home.phase() === "disconnecting"} connected={connected()} onPress={() => home.phase() === "failed" ? home.select(nodes[0]) : home.activate()} />
          </View>
          <If when={skin.mobile}>
            <View class="mt-2 w-full flex-row gap-2" style={{ maxWidth: skin.card }}>
              <View class="flex-1 min-h-[104px] rounded-[20px] bg-card px-4 py-3"><Session home={home} mobile /></View>
              <View class="flex-1 min-h-[104px] rounded-[20px] bg-card px-4 py-3"><Quota mobile /></View>
            </View>
          </If>
        </View>
      </If>
    </If>
  </View>;
}
