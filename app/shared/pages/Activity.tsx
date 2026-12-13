import { Scroll, signal, Text, View } from "nsh";
import { Action, Segments, Sparkline } from "../../ui/Controls";
import { Feedback } from "../../ui/Feedback";
import { Choice, Field, Panel, Selectable, skins, type Platform } from "../../ui/FormControls";
import type { Scenario } from "../fixtures/activity";
import { createActivity } from "../state/activity";
import { common, translate, type Language } from "../strings/feedback";

const amount = (kb: number) => kb >= 1000 ? `${(kb / 1000).toFixed(1)} MB` : `${kb} KB`;
const elapsed = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export function Activity(props: { platform: Platform; language?: Language; scenario?: Scenario }) {
  const skin = skins[props.platform];
  const language = () => props.language ?? "system";
  const state = createActivity(props.platform, language, props.scenario);
  const { text, detail } = state;
  const tab = signal<"connections" | "logs">("connections");
  const wide = signal(false);
  const dismiss = () => state.selected.set(null);
  const speed = () => text(skin.mobile ? "mobileSpeed" : "speed");
  const latest = () => state.connections().length ? state.samples().at(-1) : null;
  const info = () => [
    [text("protocol"), detail()?.protocol], [text("source"), detail()?.source], [text("target"), detail()?.target],
    [text("process"), detail()?.process], [text("rule"), detail()?.rule], [text("route"), detail()?.route],
    [text("down"), amount(detail()?.volume ?? 0)], [text("up"), amount(detail()?.up ?? 0)],
    [text("started"), detail()?.started], [text("duration"), elapsed(detail()?.duration ?? 0)],
  ];
  function Column(props: { name: ReturnType<typeof state.sort> }) {
    return <Action label={`${text(props.name)}${state.sort() === props.name ? state.descending() ? " ↓" : " ↑" : ""}`}
      onPress={() => {
        if (state.sort() === props.name) state.descending.set(!state.descending());
        else { state.sort.set(props.name); state.descending.set(props.name !== "host"); }
      }} />;
  }
  function Details() {
    return <View class="gap-3">
      <Text class="text-foreground font-semibold text-base">{detail()?.host}</Text>
      <Each of={info()}>{item => <View class="flex-row gap-2">
        <Text class="text-muted-foreground text-sm w-24">{item()[0]}</Text><Text class="text-foreground flex-1 text-sm">{item()[1]}</Text>
      </View>}</Each>
      <Action label={translate(language(), common.done)} onPress={dismiss} />
      <Action label={text("close")} onPress={() => { const row = detail(); if (row) void state.close(row); }} />
    </View>;
  }
  return <View class="flex-1 bg-background gap-3 p-4" onLayout={({ bounds }) => wide.set(!skin.mobile && bounds.size.width >= 940)}>
    <Text class="text-foreground font-semibold" style={{ fontSize: skin.mobile ? 24 : skin.title }}>{text("title")}</Text>
    <View class="w-full max-w-[380px] self-center">
      <Segments skin={skin} label={text("title")} options={{ connections: `${text("connections")} · ${state.connections().length}`, logs: text("logs") }}
        value={tab()} disabled={false} choose={value => { dismiss(); tab.set(value); }} />
    </View>
    <If when={state.phase() !== "ready"}>
      <Text class="text-muted-foreground self-center mt-8">{state.phase() === "error" ? text("error") : translate(language(), common.loading)}</Text>
      <If when={state.phase() === "error"}><Action label={translate(language(), common.retry)} onPress={state.load} /></If>
    </If>
    <If when={state.phase() === "ready" && tab() === "connections"}>
      <Field label={text("search")} value={state.query()} change={state.query.set} />
      <View class="flex-row items-center flex-wrap gap-2">
        <View class="flex-1 min-w-[190px] max-w-[300px]"><Segments skin={skin} label={text("protocol")} options={{ all: text("all"), TCP: "TCP", UDP: "UDP" }}
          value={state.protocol()} disabled={false} choose={state.protocol.set} /></View>
        <If when={!wide()}>
          <Choice label={text("sort")} value={state.sort()} options={{ rate: text("rate"), duration: text("duration"), volume: text("volume"), host: text("host") }} change={state.sort.set} />
          <Action label={`${text("sort")} ${state.descending() ? "↓" : "↑"}`} onPress={() => state.descending.set(!state.descending())} />
        </If>
        <Action label={text("closeAll")} disabled={!state.connections().length} onPress={() => state.close()} />
      </View>
      <View class="flex-row items-center gap-3 bg-card p-3" style={{ borderRadius: skin.radius }}>
        <View class="flex-1 gap-1"><Text class="text-muted-foreground text-xs">{speed()}</Text>
          <Text class="text-foreground font-semibold">{`↓ ${amount((latest()?.down ?? 0) * 1000)}/s   ↑ ${amount(Math.round((latest()?.up ?? 0) * 1000))}/s`}</Text>
        </View><Sparkline label={speed()} samples={state.samples()} />
      </View>
      <View class="flex-row flex-1 gap-3">
        <Scroll class="flex-1">
          <If when={wide()}><View class="flex-row items-center gap-2 border-b border-border px-3">
            <View class="flex-1 items-start"><Column name="host" /></View>
            <Text class="text-muted-foreground text-xs w-20">{text("process")}</Text>
            <View class="w-28 items-end"><Column name="rate" /></View>
            <View class="w-24 items-end"><Column name="volume" /></View>
            <View class="w-20 items-end"><Column name="duration" /></View>
          </View></If>
          <If when={!state.filtered().length}><Text class="text-muted-foreground p-5 self-center">{text(state.connections().length ? "noMatch" : "none")}</Text></If>
          <Each of={state.filtered()} key={row => row.id}>{row =>
            <Selectable label={row().host} selected={state.selected() === row().id} press={() => state.selected.set(row().id)}>
              <View class="flex-row items-center gap-2">
                <View class="flex-1 gap-1"><Text class="text-foreground text-sm font-medium">{row().host}</Text>
                  <Text class="text-muted-foreground text-xs">{`${row().rule} · ${row().route}`}</Text></View>
                <If when={wide()}><Text class="text-muted-foreground text-xs w-20">{row().process}</Text></If>
                <View class="items-end gap-1" classList={{ "w-28": wide() }}><Text class="text-foreground text-sm">{`↓ ${amount(row().rate)}/s`}</Text>
                  <Text class="text-muted-foreground text-xs">{wide() ? row().protocol : `${amount(row().volume)} · ${row().protocol}`}</Text></View>
                <If when={wide()}><Text class="text-muted-foreground text-sm w-24 text-right">{amount(row().volume)}</Text>
                  <Text class="text-muted-foreground text-sm w-20 text-right">{elapsed(row().duration)}</Text></If>
              </View>
            </Selectable>
          }</Each>
        </Scroll>
        <If when={detail() && wide()}><Scroll class="w-72 bg-card p-4" style={{ borderRadius: skin.radius }}><Details /></Scroll></If>
        <If when={detail() && !wide()}><Panel skin={skin} title={detail()?.host ?? ""} close={dismiss}><Details /></Panel></If>
      </View>
    </If>
    <If when={state.phase() === "ready" && tab() === "logs"}>
      <Field label={text("searchLogs")} value={state.logQuery()} change={state.logQuery.set} />
      <View class="flex-row flex-wrap items-center gap-1">
        <Choice label={text("level")} value={state.level()} options={{ debug: text("debug"), info: text("info"), warn: text("warn"), errorLevel: text("errorLevel") }} change={state.level.set} />
        <Action label={text(state.paused() ? "resume" : "pause")} onPress={state.togglePause} />
        <Action label={translate(language(), common.clear)} onPress={state.clear} disabled={!state.logs().length} />
        <Action label={text("copy")} onPress={() => state.output(true)} disabled={!state.logs().length} />
        <Action label={translate(language(), common.export)} onPress={() => state.output(false)} disabled={!state.logs().length} />
      </View>
      <If when={state.paused()}><Text accessibilityLiveRegion="polite" class="bg-accent text-accent-foreground rounded-lg p-3">{`${text("paused")} · ${state.pending().length}`}</Text></If>
      <Scroll class="flex-1">
        <If when={wide()}><View class="flex-row gap-3 py-2 border-b border-border">
          <Text class="text-muted-foreground text-xs w-16">{text("time")}</Text>
          <Text class="text-muted-foreground text-xs w-14">{text("severity")}</Text>
          <Text class="text-muted-foreground text-xs">{text("message")}</Text>
        </View></If>
        <If when={!state.logs().length}><Text class="text-muted-foreground p-5 self-center">{text(state.logQuery() ? "noMatch" : "empty")}</Text></If>
        <Each of={state.logs()} key={entry => entry.id}>{entry => <View class="flex-row gap-3 py-2 items-start">
          <Text class="text-xs text-muted-foreground font-mono w-16">{entry().time}</Text>
          <Text class={`text-xs font-semibold w-14 ${entry().level === "warn" ? "text-warning" : entry().level === "errorLevel" ? "text-destructive" : "text-info"}`}>{text(entry().level)}</Text>
          <Text class="flex-1 text-sm text-foreground">{entry().message}</Text>
        </View>}</Each>
      </Scroll>
      <Text class="text-xs text-muted-foreground">{text("redact")}</Text>
    </If>
    <Feedback skin={skin} state={state.feedback} language={language()} />
  </View>;
}
