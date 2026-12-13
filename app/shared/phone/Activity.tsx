import { signal, Text, token, View } from "nsh";
import { Button, ContextMenu, Dialog, Input, MenuButton } from "nsh/base";
import { Area, Plot } from "nsh/base/plot";
import { Glyph } from "../../ui/Controls";
import { Feedback } from "../../ui/Feedback";
import { CardAction, Cell, Chip, type ChipTone, CollapsingPage, GlassButton, GlassMenu, glyphs, Group, ModeSwitch } from "../../ui/Mobile";
import type { Skin } from "../../ui/skin";
import { levels, type Connection, type LogEntry } from "../fixtures/activity";
import type { HomeState } from "../state";
import { createActivity } from "../state/activity";
import { zh } from "../zh";

// The phone 活动 tab (iOS 活动与日志 board): live rates, connections to filter, sort, inspect and
// close, and the log with its level, pause, export and clear. Smart mode names no single node (D20).

const rate = (kb: number) => kb >= 1000 ? `${(kb / 1000).toFixed(1)} MB/s` : `${kb} KB/s`;
const size = (kb: number) => kb >= 1000000 ? `${(kb / 1000000).toFixed(1)} GB` : kb >= 1000 ? `${(kb / 1000).toFixed(1)} MB` : `${kb} KB`;
const clock = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
const toneOf: Record<LogEntry["level"], ChipTone> = { debug: "plain", info: "plain", warn: "warn", errorLevel: "bad" };

export function PhoneActivity(props: { home: HomeState; skin: Skin; bottom: number }) {
  const state = createActivity("macos", () => "zh");
  const tab = signal<"connections" | "logs">("connections");
  const open = signal<Connection | null>(null);
  const route = () => props.home.mode() === "global" ? props.home.node().name : zh.modes[props.home.mode()] === zh.modes.smart ? zh.smart : zh.modes.direct;
  const subtitle = () => tab() === "logs"
    ? (state.paused() ? state.text("paused") : "实时滚动")
    : `${state.connections().length} 个连接 · ${route()}`;
  const latest = () => state.samples()[state.samples().length - 1] ?? { down: 0, up: 0 };

  return <View class="flex-1 bg-background">
    <CollapsingPage title={state.text("title")} subtitle={subtitle()} bottom={props.bottom} actions={<View class="flex-row gap-2">
      <If when={tab() === "connections"} else={
        <>
          <GlassButton label={state.paused() ? state.text("resume") : state.text("pause")} round onPress={state.togglePause}>
            <Glyph path={state.paused() ? glyphs.play : glyphs.pause} size={18} weight={2.4} color={token("foreground")} />
          </GlassButton>
          <GlassMenu label={zh.view} round onSelect={id => id === "clear" ? state.clear() : void state.output(id === "copy")} items={[
            { id: "export", label: `导出…`, icon: "square.and.arrow.up" },
            { id: "copy", label: state.text("copy"), icon: "doc.on.doc" },
            { id: "danger", label: "", inline: true, items: [{ id: "clear", label: "清空", icon: "trash", destructive: true }] },
          ]}>
            <Glyph path={glyphs.more} size={20} weight={3} color={token("foreground")} />
          </GlassMenu>
        </>
      }>
        <GlassButton label={state.text("closeAll")} onPress={() => void state.close()} class="px-4">
          <Text class="text-destructive-label text-[15px] font-semibold">{state.text("closeAll")}</Text>
        </GlassButton>
      </If>
    </View>}>
      <View class="mx-4 mb-3"><ModeSwitch label={state.text("title")} options={{ connections: state.text("connections"), logs: state.text("logs") }}
        value={tab()} disabled={false} choose={value => tab.set(value)} /></View>
      <If when={tab() === "connections"} else={<Logs state={state} />}>
        <View class="mx-4 mb-3 rounded-2xl bg-list px-4 pt-3 pb-2">
          <View class="flex-row items-baseline gap-3">
            <Text class="text-accent-foreground text-[17px] font-semibold">{`↓ ${rate(Math.round(latest().down * 1000))}`}</Text>
            <Text class="text-warning text-[15px] font-semibold">{`↑ ${rate(Math.round(latest().up * 1000))}`}</Text>
            <Text class="text-muted-foreground text-[12px] ml-auto">{state.text("mobileSpeed")}</Text>
          </View>
          <Plot class="h-16 mt-2" data={state.samples().map((sample, index) => ({ index, ...sample }))} interactive={false}
            accessibilityLabel={state.text("speed")} yScale={{ type: "linear", domain: [0, 16] }}>
            <Area x="index" y1="down" y0={0} class="fill-accent-foreground/30 stroke-accent-foreground stroke-[1.5]" />
            <Area x="index" y1="up" y0={0} class="fill-warning/30 stroke-warning stroke-[1.5]" />
          </Plot>
        </View>
        <View class="mx-4 mb-2.5 h-9 rounded-full bg-field flex-row items-center pl-3 gap-2">
          <Glyph path={glyphs.search} size={17} weight={2.2} color={token("muted-foreground")} />
          <Input class="flex-1 h-9 text-foreground text-[17px]" accessibilityLabel={state.text("search")} placeholder="筛选主机或规则"
            value={state.query()} onChange={({ value }) => state.query.set(value)} />
        </View>
        <View class="mx-4 mb-3 flex-row items-center gap-2">
          <View class="flex-1"><ModeSwitch label={state.text("protocol")} options={{ all: state.text("all"), TCP: "TCP", UDP: "UDP" }}
            value={state.protocol()} disabled={false} choose={value => state.protocol.set(value)} /></View>
          <MenuButton accessibilityLabel={state.text("sort")} title={state.text("sort")} onSelect={({ id }) => {
            if (id === "order") state.descending.update(value => !value);
            else state.sort.set(id as "rate" | "volume" | "duration" | "host");
          }} items={[
            { id: "keys", label: "", inline: true, singleSelection: true, items: (["rate", "volume", "duration", "host"] as const)
              .map(key => ({ id: key, label: state.text(key), checked: state.sort() === key })) },
            { id: "order", label: state.descending() ? "从高到低" : "从低到高", icon: "arrow.up.arrow.down" },
          ]} class="h-9 px-3 rounded-full bg-field flex-row items-center gap-1">
            <Text class="text-foreground text-[14px] font-medium">{state.text(state.sort())}</Text>
            <Glyph path={glyphs.sort} size={13} weight={2.4} color={token("muted-foreground")} />
          </MenuButton>
        </View>
        <Group>
          <If when={state.filtered().length > 0} else={<Cell title={state.phase() === "loading" ? "正在加载…" : "没有匹配的连接"} />}>
            <Each of={state.filtered()}>{(row, index) =>
              <ContextMenu trigger={
                <Button accessibilityLabel={`${row().host}，${row().rule}`} onPress={() => open.set(row())}
                  class="flex-row items-center gap-3 px-4 py-2.5 bg-list active:bg-foreground/5">
                  <If when={index() > 0}><View class="absolute top-0 right-0 left-4 h-[0.5px] bg-separator" /></If>
                  <View class="flex-1 gap-0.5">
                    <Text class="text-foreground text-[14px] font-medium font-mono line-clamp-1">{row().host}</Text>
                    <Text class="text-muted-foreground text-[12px] line-clamp-1">{`${row().rule} · ${row().route}`}</Text>
                  </View>
                  <View class="items-end gap-0.5">
                    <Text class="text-foreground text-[14px]">{row().rate ? `↓ ${rate(row().rate)}` : "—"}</Text>
                    <Text class="text-muted-foreground text-[12px]">{`${size(row().volume)} · ${row().protocol}`}</Text>
                  </View>
                </Button>
              } items={[
                { id: "copy", label: "复制主机", icon: "doc.on.doc" },
                { id: "danger", label: "", inline: true, items: [{ id: "close", label: state.text("close"), icon: "xmark.circle", destructive: true }] },
              ]} onSelect={({ id }) => id === "close" ? void state.close(row()) : void state.output(true)} />
            }</Each>
          </If>
        </Group>
      </If>
    </CollapsingPage>
    <Dialog open={!!open()} presentation="pageSheet" detents={["medium", "large"]} grabber
      onOpenChange={({ open: shown }) => { if (!shown) open.set(null); }} class="flex-1 bg-background" accessibilityLabel={open()?.host ?? ""}>
      <If when={open()}>
        <View class="flex-row items-center px-4 pt-5 pb-3 gap-3">
          <GlassButton label="关闭" round onPress={() => open.set(null)}><Glyph path={glyphs.close} size={18} weight={2.4} color={token("foreground")} /></GlassButton>
          <View class="flex-1 items-center pr-14">
            <Text class="text-foreground text-[16px] font-semibold font-mono line-clamp-1">{open()!.host}</Text>
            <Text class="text-muted-foreground text-[12px]">{`${open()!.protocol} · 已连接`}</Text>
          </View>
        </View>
        <Group>
          <Cell title={state.text("rule")} value={open()!.rule} />
          <Cell title={state.text("route")} value={open()!.route} divider />
          <Cell title={state.text("source")} value={open()!.source} divider />
          <Cell title={state.text("target")} value={open()!.target} divider />
          <Cell title={`${state.text("up")} / ${state.text("down")}`} value={`${size(open()!.up)} / ${size(open()!.volume)}`} divider />
          <Cell title={state.text("rate")} value={`↓ ${rate(open()!.rate)}`} divider />
          <Cell title={state.text("started")} value={`${open()!.started} · 已持续 ${clock(open()!.duration)}`} divider />
        </Group>
        <View class="mx-4"><CardAction variant="danger" label={state.text("close")} onPress={() => { const row = open()!; open.set(null); void state.close(row); }} /></View>
      </If>
    </Dialog>
    <View class="absolute left-0 right-0" style={{ bottom: props.bottom }}>
      <Feedback skin={props.skin} state={state.feedback} language="zh" />
    </View>
  </View>;
}

function Logs(props: { state: ReturnType<typeof createActivity> }) {
  const state = props.state;
  return <View>
    <View class="mx-4 mb-2.5 flex-row items-center gap-2">
      <MenuButton accessibilityLabel={state.text("level")} title={state.text("level")} onSelect={({ id }) => state.level.set(id as LogEntry["level"])}
        items={[{ id: "levels", label: "", inline: true, singleSelection: true,
          items: levels.map(level => ({ id: level, label: `${state.text(level)}及以上`, checked: state.level() === level })) }]}
        class="h-8 px-3 rounded-full bg-chip-on flex-row items-center gap-1">
        <Text class="text-accent-foreground text-[14px] font-semibold">{`${state.text(state.level())}及以上`}</Text>
        <Glyph path={glyphs.down} size={12} weight={2.6} color={token("accent-foreground")} />
      </MenuButton>
      <View class="flex-1 h-8 rounded-full bg-field flex-row items-center pl-3 gap-2">
        <Glyph path={glyphs.search} size={15} weight={2.2} color={token("muted-foreground")} />
        <Input class="flex-1 h-8 text-foreground text-[15px]" accessibilityLabel="搜索日志" placeholder="搜索日志"
          value={state.logQuery()} onChange={({ value }) => state.logQuery.set(value)} />
      </View>
    </View>
    <If when={state.paused() && state.pending().length > 0}>
      <Text class="text-warning text-[13px] mx-5 mb-2">{`${state.text("paused")} ${state.pending().length}`}</Text>
    </If>
    <Group note={state.text("redact")}>
        <If when={state.logs().length > 0} else={<Cell title="没有日志" />}>
          <Each of={state.logs()}>{(entry, index) =>
            <View class="px-4 py-2.5 gap-1">
              <If when={index() > 0}><View class="absolute top-0 right-0 left-4 h-[0.5px] bg-separator" /></If>
              <View class="flex-row items-center gap-2">
                <Text class="text-muted-foreground text-[12px] font-mono">{entry().time}</Text>
                <Chip label={state.text(entry().level)} tone={toneOf[entry().level]} />
              </View>
              <Text class="text-foreground text-[14px]">{entry().message}</Text>
            </View>
          }</Each>
        </If>
    </Group>
  </View>;
}
