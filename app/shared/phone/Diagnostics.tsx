import { platform, Text, token, View } from "nsh";
import { Feedback } from "../../ui/Feedback";
import { Cell, type Choice, CollapsingPage, glyphs, Group, IconTile, PageFoot, Toggle, UsageBar } from "../../ui/Mobile";
import { android as phone } from "../../ui/skins/android";
import { diagnosticsStore, type LogLevel } from "../state/diagnostics";
import type { SettingsState } from "./Settings";
import { activityLogging } from "../state/activity";
import { bilingual, shown } from "../strings/feedback";

const t = bilingual({
  zh: {
    title: "诊断", guard: "内存压力监测",
    memory: "隧道内存", usage: (used: number, limit: number, peak: number) => `${used} MB / ${limit} MB · 峰值 ${peak} MB`,
    last: "最近一次回收", lastValue: (at: string, closed: number, freed: number) => `${at} · 关闭 ${closed} 个连接 · 释放 ${freed} MB`,
    never: "还没有", levels: { warning: "警告", critical: "严重" } as Record<string, string>,
    logs: "连接与日志", level: "日志级别", logging: "记录连接与日志", view: "查看连接与日志",
    loggingNote: "默认关闭。开启后记录每个连接和运行日志，只保存在内存里。",
    levelNames: { debug: "调试", info: "信息", warning: "警告", error: "错误" } as Record<string, string>,
    levelDetails: { debug: "记录全部细节，占用更多内存与电量", info: "连接、规则与状态变化", warning: "只记录警告与错误", error: "只记录错误" } as Record<string, string>,
    exports: "导出", exportDiagnostics: "导出诊断信息…", exportCrashes: "导出崩溃报告…", none: "无",
    exportNote: "诊断信息含内核日志，其中有访问过的网站。",
  },
  en: {
    title: "Diagnostics", guard: "Memory Pressure Guard",
    memory: "Tunnel Memory", usage: (used: number, limit: number, peak: number) => `${used} MB / ${limit} MB · peak ${peak} MB`,
    last: "Last Reclaim", lastValue: (at: string, closed: number, freed: number) => `${at} · ${closed} connections closed · ${freed} MB freed`,
    never: "Not yet", levels: { warning: "Warning", critical: "Critical" },
    logs: "Connections and Logs", level: "Log Level", logging: "Record Connections & Logs", view: "View Connections & Logs",
    loggingNote: "Off by default. When on, each connection and the log are kept in memory.",
    levelNames: { debug: "Debug", info: "Info", warning: "Warning", error: "Error" },
    levelDetails: { debug: "Every detail, at more memory and battery", info: "Connections, rules and state changes", warning: "Warnings and errors only", error: "Errors only" },
    exports: "Export", exportDiagnostics: "Export Diagnostics…", exportCrashes: "Export Crash Reports…", none: "None",
    exportNote: "Diagnostics include the core's logs, which list the websites visited.",
  },
});

export function DiagnosticsPage(props: { back: () => void; bottom: number; choose: (request: Choice) => void;
  state: SettingsState; openActivity: () => void }) {
  const store = diagnosticsStore;
  const reports = props.state;
  const memory = () => store.memory();
  reports.readReports();
  return <View class="flex-1 bg-background">
    <CollapsingPage title={t.title} back={props.back} bottom={props.bottom}>
      <Group>
        <Cell title={t.guard} tile={<IconTile path={glyphs.memory} tint={token("tile-green")} />}
          trailing={<Toggle checked={store.guard()} label={t.guard} onChange={on => store.setGuard(on)} />} />
      </Group>
      <Group title={t.memory}>
        <If when={memory()}>
          <View class="px-4 py-3 gap-2">
            <UsageBar value={memory()!.used / memory()!.limit * 100} label={t.memory} class="w-full" />
            <Text class="text-muted-foreground text-[13px]">{t.usage(memory()!.used, memory()!.limit, memory()!.peak)}</Text>
          </View>
        </If>
        <Cell title={t.last} divider={!!memory()} value={store.last() ? t.levels[store.last()!.level] : t.never}
          note={store.last() ? t.lastValue(store.last()!.at, store.last()!.closed, store.last()!.freed) : undefined} />
      </Group>
      <Group title={t.logs}>
        <Cell title={t.logging} tile={<IconTile path={glyphs.pulse} tint={token("tile-orange")} />}
          trailing={<Toggle checked={activityLogging()} label={t.logging} onChange={value => activityLogging.set(value)} />} />
        <If when={activityLogging()}>
          <Cell title={t.view} chevron divider onPress={props.openActivity} />
        </If>
        <Cell title={t.level} divider value={t.levelNames[store.level()]} chevron field onPress={() => props.choose({
          title: t.level, value: () => store.level(),
          options: (["debug", "info", "warning", "error"] as const).map(id => ({ id, label: t.levelNames[id], detail: t.levelDetails[id] })),
          choose: id => store.setLevel(id as LogLevel),
        })} />
      </Group>
      <Group title={t.exports} note={t.exportNote}>
        <Cell title={t.exportDiagnostics} accent onPress={() => void reports.report("diagnostics")} />
        <If when={platform.os !== "ios"}>
          <Cell title={t.exportCrashes} accent divider value={reports.snapshot().reports ? undefined : t.none}
            disabled={!reports.snapshot().reports} onPress={() => void reports.report("crashes")} />
        </If>
      </Group>
    </CollapsingPage>
    <PageFoot bottom={props.bottom}>
      <Feedback skin={phone} state={reports.feedback} language={shown()} />
    </PageFoot>
  </View>;
}
