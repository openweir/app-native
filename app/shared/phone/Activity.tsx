import { signal, Text, token, View } from "nsh";
import { Button, Dialog, Input } from "nsh/base";
import { Area, Plot } from "nsh/base/plot";
import { Glyph } from "../../ui/Controls";
import { Feedback } from "../../ui/Feedback";
import { CardAction, Cell, Chip, type ChipTone, type Choice, CollapsingPage, GlassButton, glyphs, Group, ModeSwitch } from "../../ui/Mobile";
import type { Skin } from "../../ui/skin";
import { levels, type Connection, type LogEntry } from "../fixtures/activity";
import type { HomeState } from "../state";
import { createActivity } from "../state/activity";
import { phoneActivityStrings } from "../strings/activity";
import { zh } from "../zh";
import { planStore } from "../state/plans";
import { GroupsSection, PlanRow, routingText, RulesSection } from "./Rules";
import { bilingual, common, say, shown } from "../strings/feedback";

// The phone 活动 tab (iOS 活动与日志 board): live rates, connections to filter, sort, inspect and
// close, and the log with its level, pause, export and clear. Smart mode names no single node (D20).
// Every text is read in a binding (`state.text`, `say`, the bilingual table), so it follows the
// app's language.

const t = bilingual(phoneActivityStrings);

const rate = (kb: number) => kb >= 1000 ? `${(kb / 1000).toFixed(1)} MB/s` : `${kb} KB/s`;
const size = (kb: number) => kb >= 1000000 ? `${(kb / 1000000).toFixed(1)} GB` : kb >= 1000 ? `${(kb / 1000).toFixed(1)} MB` : `${kb} KB`;
const clock = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
const toneOf: Record<LogEntry["level"], ChipTone> = { debug: "plain", info: "plain", warn: "warn", errorLevel: "bad" };

// 路由 (D29, flattened): what routes the traffic (方案) on top, then 连接 · 规则 · 策略组 · 日志 in one
// segmented control, so rules and groups sit in the tab and their editors are one level below it.
export function PhoneActivity(props: {
  home: HomeState; skin: Skin; bottom: number; choose: (request: Choice) => void;
  openRule: (index: number | null) => void; openGroup: (name: string | null) => void;
}) {
  const state = createActivity("macos", shown);
  const tab = signal<"connections" | "rules" | "groups" | "logs">("connections");
  const editable = () => !planStore.usingSubscription();
  const open = signal<Connection | null>(null);
  const route = () => props.home.mode() === "global" ? props.home.node().name : props.home.mode() === "smart" ? t.smart : t.direct;
  // Connections exist only while connected: otherwise the tab says so instead of showing zeros.
  const live = () => props.home.phase() === "on";
  const latest = () => state.samples()[state.samples().length - 1] ?? { down: 0, up: 0 };

  return <View class="flex-1 bg-background">
    <CollapsingPage title={zh.tabs[2]} bottom={props.bottom} actions={<View class="flex-row gap-2">
      {/* The bar's button follows the segment: + adds a rule or a group; 连接 closes; 日志 pauses, exports, clears. */}
      <If when={tab() === "rules" || tab() === "groups"}>
        <If when={editable()}>
          <GlassButton label={tab() === "rules" ? routingText.newRule : routingText.newGroup} round
            onPress={() => tab() === "rules" ? props.openRule(null) : props.openGroup(null)}>
            <Glyph path={glyphs.plus} size={22} weight={2.2} color={token("foreground")} />
          </GlassButton>
        </If>
      </If>
      <If when={tab() === "logs"}>
        <>
          <GlassButton label={state.paused() ? state.text("resume") : state.text("pause")} round onPress={state.togglePause}>
            <Glyph path={state.paused() ? glyphs.play : glyphs.pause} size={18} weight={2.4} color={token("foreground")} />
          </GlassButton>
          <GlassButton label={say(common.export)} round onPress={() => void state.output(false)}>
            <Glyph path={glyphs.upload} size={19} weight={2.2} color={token("foreground")} />
          </GlassButton>
          <GlassButton label={say(common.clear)} round onPress={state.clear}>
            <Glyph path={glyphs.trash} size={19} weight={2.2} color={token("foreground")} />
          </GlassButton>
        </>
      </If>
      <If when={tab() === "connections" && live() && state.connections().length > 0}>
        <GlassButton label={t.closeAll} onPress={() => void state.close()} class="px-4">
          <Text class="text-destructive-label text-[15px] font-semibold">{t.closeAll}</Text>
        </GlassButton>
      </If>
    </View>}>
      <PlanRow choose={props.choose} />
      <View class="mx-4 mb-4"><ModeSwitch label={zh.tabs[2]} value={tab()} disabled={false} choose={value => tab.set(value)}
        options={{ connections: t.connectionsTab, rules: routingText.rules, groups: routingText.groups, logs: state.text("logs") }} /></View>
      <If when={tab() === "rules"}><RulesSection openRule={index => props.openRule(index)} /></If>
      <If when={tab() === "groups"}><GroupsSection openGroup={name => props.openGroup(name)} /></If>
      <If when={tab() === "logs"}><Logs state={state} choose={props.choose} /></If>
      <If when={tab() === "connections"}>
       <If when={live()} else={
        <View class="items-center px-10 pt-24 gap-2">
          <View class="size-14 rounded-full bg-field items-center justify-center mb-2">
            <Glyph path={glyphs.power} size={28} weight={2} color={token("muted-foreground")} />
          </View>
          <Text class="text-foreground text-[17px] font-semibold text-center" role="header">{t.offlineTitle}</Text>
          <Text class="text-muted-foreground text-[15px] text-center">{t.offlineBody}</Text>
        </View>
       }>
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
          <Input class="flex-1 h-9 text-foreground text-[17px]" accessibilityLabel={state.text("search")} placeholder={t.filter}
            value={state.query()} onChange={({ value }) => state.query.set(value)} />
        </View>
        <View class="mx-4 mb-3 flex-row items-center gap-2">
          <View class="flex-1"><ModeSwitch label={state.text("protocol")} options={{ all: state.text("all"), TCP: "TCP", UDP: "UDP" }}
            value={state.protocol()} disabled={false} choose={value => state.protocol.set(value)} /></View>
          {/* The order is chosen on a list page, with a row that turns it the other way. */}
          <Button accessibilityLabel={t.sort} onPress={() => props.choose({
            title: t.sort, value: () => state.sort(),
            options: (["rate", "volume", "duration", "host"] as const).map(key => ({ id: key, label: state.text(key) })),
            choose: id => state.sort.set(id as "rate" | "volume" | "duration" | "host"),
            actions: () => [{ label: state.descending() ? t.toAscending : t.toDescending, onPress: () => state.descending.update(value => !value) }],
          })} class="h-9 px-3 rounded-full bg-field flex-row items-center gap-1 active:opacity-70">
            <Text class="text-foreground text-[14px] font-medium">{state.text(state.sort())}</Text>
            <Glyph path={glyphs.sort} size={13} weight={2.4} color={token("muted-foreground")} />
          </Button>
        </View>
        <Group>
          <If when={state.filtered().length > 0} else={<Cell title={state.phase() === "loading" ? say(common.loading) : t.none} />}>
            <Each of={state.filtered()}>{(row, index) =>
                <Button accessibilityLabel={t.pair(row().host, row().rule)} onPress={() => open.set(row())}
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
            }</Each>
          </If>
        </Group>
       </If>
      </If>
    </CollapsingPage>
    <Dialog open={!!open()} presentation="pageSheet" detents={["medium", "large"]} grabber
      onOpenChange={({ open: shown }) => { if (!shown) open.set(null); }} class="flex-1 bg-background" accessibilityLabel={open()?.host ?? ""}>
      <If when={open()}>
        <View class="flex-row items-center px-4 pt-5 pb-3 gap-3">
          <GlassButton label={t.dismiss} round onPress={() => open.set(null)}><Glyph path={glyphs.close} size={18} weight={2.4} color={token("foreground")} /></GlassButton>
          <View class="flex-1 items-center pr-14">
            <Text class="text-foreground text-[16px] font-semibold font-mono line-clamp-1">{open()!.host}</Text>
            <Text class="text-muted-foreground text-[12px]">{t.connected(open()!.protocol)}</Text>
          </View>
        </View>
        <Group>
          <Cell title={state.text("rule")} value={open()!.rule} />
          <Cell title={state.text("route")} value={open()!.route} divider />
          <Cell title={state.text("source")} value={open()!.source} divider />
          <Cell title={state.text("target")} value={open()!.target} divider />
          <Cell title={`${state.text("up")} / ${state.text("down")}`} value={`${size(open()!.up)} / ${size(open()!.volume)}`} divider />
          <Cell title={state.text("rate")} value={`↓ ${rate(open()!.rate)}`} divider />
          <Cell title={state.text("started")} value={t.lasted(open()!.started, clock(open()!.duration))} divider />
        </Group>
        <View class="mx-4"><CardAction variant="danger" label={t.close} onPress={() => { const row = open()!; open.set(null); void state.close(row); }} /></View>
      </If>
    </Dialog>
    <View class="absolute left-0 right-0" style={{ bottom: props.bottom }}>
      <Feedback skin={props.skin} state={state.feedback} language={shown()} />
    </View>
  </View>;
}

function Logs(props: { state: ReturnType<typeof createActivity>; choose: (request: Choice) => void }) {
  const state = props.state;
  return <View>
    <View class="mx-4 mb-2.5 flex-row items-center gap-2">
      <Button accessibilityLabel={t.level} onPress={() => props.choose({
        title: t.level, value: () => state.level(),
        options: levels.map(level => ({ id: level, label: t.atLeast(state.text(level)) })),
        choose: id => state.level.set(id as LogEntry["level"]),
      })} class="h-8 px-3 rounded-full bg-chip-on flex-row items-center gap-1 active:opacity-70">
        <Text class="text-accent-foreground text-[14px] font-semibold">{t.atLeast(state.text(state.level()))}</Text>
        <Glyph path={glyphs.forward} size={11} weight={2.6} color={token("accent-foreground")} />
      </Button>
      <View class="flex-1 h-8 rounded-full bg-field flex-row items-center pl-3 gap-2">
        <Glyph path={glyphs.search} size={15} weight={2.2} color={token("muted-foreground")} />
        <Input class="flex-1 h-8 text-foreground text-[15px]" accessibilityLabel={state.text("searchLogs")} placeholder={state.text("searchLogs")}
          value={state.logQuery()} onChange={({ value }) => state.logQuery.set(value)} />
      </View>
    </View>
    <If when={state.paused() && state.pending().length > 0}>
      <Text class="text-warning text-[13px] mx-5 mb-2">{t.pending(state.pending().length)}</Text>
    </If>
    <Group note={state.text("redact")}>
        <If when={state.logs().length > 0} else={<Cell title={t.noLogs} />}>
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
