import { signal, Text, token, View } from "nsh";
import { Glyph } from "../../ui/Controls";
import { Feedback } from "../../ui/Feedback";
import { Cell, type Choice, CollapsingPage, ConfirmSheet, glyphs, Group, IconTile, Toggle } from "../../ui/Mobile";
import type { Skin } from "../../ui/skin";
import { createSettings } from "../state/settings";
import type { Language } from "../strings/feedback";
import { settings } from "../strings/settings";

// Chinese until the app takes its language from the i18n module (D24).
const say = (key: keyof typeof settings) => settings[key][0];

// The phone 设置 tab (iOS 设置与系统集成 board; a tab of its own, D23): appearance and language, the VPN
// and how it takes over, latency tests, the Live Activity, updates, backups (file and iCloud on
// Apple, Google Drive elsewhere: D18) and about. Appearance follows the system by default.

const t = {
  general: "通用", vpn: "接管方式 · VPN", profile: "VPN 配置", allowed: "已允许",
  onDemand: "按需连接", onDemandNote: "网络变化时自动连接", includeAll: "包含所有网络", includeAllNote: "断开时阻止联网",
  lan: "局域网直连", tests: "测速", latency: "延迟测试方式", live: "实时活动", liveTitle: "在锁屏和灵动岛显示", liveNote: "连接后显示状态和「断开」",
  updates: "更新", syncNote: "每 6 小时 · 只在有网络时", version: "版本", store: "App Store",
  backups: "备份与同步", exportFile: "导出到文件…", fromFile: "从文件恢复…", cloud: "iCloud 备份", cloudNote: "上次备份：2 小时前 · 成功",
  backupNow: "立即备份", restoreCloud: "从 iCloud 恢复…", about: "关于", diagnostics: "诊断信息", export: "导出…",
  crashes: "崩溃报告", noCrashes: "暂无可导出的崩溃报告", exportDiagnostics: "导出诊断信息…", exportCrashes: "导出崩溃报告…", none: "无",
  fileNote: "备份文件含订阅、方案和设置，不含登录信息。", 
  restoreTitle: "从备份恢复", merge: "合并到本机", replace: "替换本机", restore: "恢复", replaceAction: "替换",
  mergeNote: "保留本机的订阅和方案；同一项保留较新的那份。", replaceNote: "本机的订阅、方案和设置会换成备份里的，本机独有的会删除。",
  restoreNote: (name: string, records: number) => `${name}\n${records} 份订阅、方案和设置`,
};

export function PhoneSettings(props: { skin: Skin; back?: () => void; bottom: number; choose: (request: Choice) => void }) {
  const state = createSettings("macos");
  const prefs = () => state.prefs();
  // The backup chosen to restore, asked about in a bottom sheet: merge into this phone or replace it.
  const pending = signal<{ name: string; records: number; cloud: boolean } | null>(null);
  const mode = signal<"merge" | "replace">("merge");
  async function restore(source: "fromFile" | "cloud") {
    await state.select(source);
    const backup = state.backups()[0];
    if (!backup) return;
    mode.set("merge");
    pending.set({ name: backup.name, records: backup.records.length, cloud: source === "cloud" });
  }
  async function confirmRestore() {
    state.mode.set(mode());
    pending.set(null);
    await state.restore();
  }
  function cancelRestore() {
    pending.set(null);
    state.backups.set([]);
  }
  const appearance = { system: say("system"), light: say("light"), dark: say("dark") };
  const languages: Record<string, string> = { system: say("system"), zh: "简体中文", en: "English" };
  return <View class="flex-1 bg-background">
    <CollapsingPage title={say("title")} back={props.back} bottom={props.bottom}>
      <Group title={t.general}>
        <Cell title={say("appearance")} tile={<IconTile path={glyphs.moon} tint={token("tile-blue")} />} value={appearance[prefs().appearance]} chevron
          onPress={() => props.choose({ title: say("appearance"), value: () => prefs().appearance,
            options: (["system", "light", "dark"] as const).map(id => ({ id, label: appearance[id] })),
            choose: id => state.save({ appearance: id as "system" | "light" | "dark" }) })} />
        <Cell title={say("language")} value={languages[prefs().language] ?? say("system")} chevron divider tile={<IconTile path={glyphs.globe} tint={token("tile-gray")} />}
          onPress={() => props.choose({ title: say("language"), value: () => prefs().language,
            options: Object.entries(languages).map(([id, label]) => ({ id, label })),
            choose: id => state.save({ language: id as Language }) })} />
      </Group>
      <Group title={t.vpn} note={`${t.onDemand}：${t.onDemandNote}。${t.includeAll}：${t.includeAllNote}。`}>
        <Cell title={t.profile} tile={<IconTile path={glyphs.shieldOn} tint={token("tile-blue")} />} value={t.allowed} />
        <Cell title={t.onDemand} divider tile={<IconTile path={glyphs.bolt} tint={token("tile-orange")} />}
          trailing={<Toggle checked={prefs().tun} label={t.onDemand} onChange={value => state.save({ tun: value })} />} />
        <Cell title={t.includeAll} divider tile={<IconTile path={glyphs.lock} tint={token("tile-gray")} />}
          trailing={<Toggle checked={prefs().networks} label={t.includeAll} onChange={value => state.save({ networks: value })} />} />
        <Cell title={t.lan} divider tile={<IconTile path={glyphs.wifi} tint={token("tile-cyan")} />}
          trailing={<Toggle checked={prefs().lan} label={t.lan} onChange={value => state.save({ lan: value })} />} />
      </Group>
      <Group title={t.tests}>
        <Cell title={t.latency} tile={<IconTile path={glyphs.gauge} tint={token("tile-red")} />} value={prefs().latency === "http" ? "HTTP" : "TCP 握手"} chevron
          onPress={() => props.choose({ title: t.latency, value: () => prefs().latency, note: "HTTP 测完整的请求往返；TCP 握手只测连上服务器的时间",
            options: [{ id: "http", label: "HTTP" }, { id: "tcp", label: "TCP 握手" }],
            choose: id => state.save({ latency: id as "http" | "tcp" }) })} />
      </Group>
      <Group title={t.live} note={t.liveNote}>
        <Cell title={t.liveTitle} tile={<IconTile path={glyphs.phone} tint={token("tile-indigo")} />}
          trailing={<Toggle checked={prefs().notifications} label={t.liveTitle} onChange={value => state.save({ notifications: value })} />} />
      </Group>
      <Group title={t.updates} note={t.syncNote}>
        <Cell title={say("sync")} tile={<IconTile path={glyphs.refresh} tint={token("tile-green")} />}
          trailing={<Toggle checked={prefs().refresh === "six"} label={say("sync")} onChange={value => state.save({ refresh: value ? "six" : "daily" })} />} />
      </Group>
      <Group title={t.backups} note={state.snapshot().signedIn ? t.cloudNote : undefined}>
        <Cell title={t.cloud} tile={<IconTile path={glyphs.cloud24} tint={token("tile-cyan")} />}
          trailing={<Toggle checked={state.snapshot().signedIn} label={t.cloud} onChange={value => void state.session(value)} />} />
        <If when={state.snapshot().signedIn}>
          <Cell title={t.backupNow} accent divider onPress={() => void state.backup("cloud")} />
          <Cell title={t.restoreCloud} accent divider onPress={() => void restore("cloud")} />
        </If>
      </Group>
      <Group note={t.fileNote}>
        <Cell title={t.exportFile} accent onPress={() => void state.backup("file")} />
        <Cell title={t.fromFile} accent divider onPress={() => void restore("fromFile")} />
      </Group>
      <Group title={t.about} note={`${t.diagnostics}${say("privacy")}。`}>
        <Cell title={t.version} value={state.snapshot().version} external tile={<IconTile path={glyphs.info} tint={token("tile-gray")} />} onPress={() => void state.update()} />
        <Cell title={t.exportDiagnostics} accent divider onPress={() => void state.report("diagnostics")} />
        <Cell title={t.exportCrashes} accent divider value={state.snapshot().reports ? undefined : t.none}
          disabled={!state.snapshot().reports} onPress={() => void state.report("crashes")} />
      </Group>
    </CollapsingPage>
    <ConfirmSheet open={!!pending()} title={t.restoreTitle} icon={pending()?.cloud ? glyphs.cloud24 : glyphs.download}
      message={pending() ? t.restoreNote(pending()!.name, pending()!.records) : undefined}
      confirm={mode() === "replace" ? t.replaceAction : t.restore} destructive={mode() === "replace"}
      onClose={cancelRestore} onConfirm={() => void confirmRestore()}>
      <Group class="mx-0 mb-0" note={mode() === "replace" ? t.replaceNote : t.mergeNote}>
        <Cell title={t.merge} onPress={() => mode.set("merge")}
          trailing={<If when={mode() === "merge"}><Glyph path={glyphs.check} size={18} weight={2.6} color={token("primary")} /></If>} />
        <Cell title={t.replace} divider onPress={() => mode.set("replace")}
          trailing={<If when={mode() === "replace"}><Glyph path={glyphs.check} size={18} weight={2.6} color={token("primary")} /></If>} />
      </Group>
    </ConfirmSheet>
    <View class="absolute left-0 right-0" style={{ bottom: props.bottom }}>
      <Feedback skin={props.skin} state={state.feedback} language="zh" />
    </View>
  </View>;
}
