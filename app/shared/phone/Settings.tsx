import { signal, Text, token, View } from "nsh";
import { Glyph } from "../../ui/Controls";
import { Feedback } from "../../ui/Feedback";
import { Cell, type Choice, CollapsingPage, ConfirmSheet, glyphs, Group, IconTile, Toggle, RadioMark } from "../../ui/Mobile";
import type { Skin } from "../../ui/skin";
import { createSettings } from "../state/settings";
import { activityLogging } from "../state/activity";
import { bilingual, chooseLanguage, language, type Language, say } from "../strings/feedback";
import { settings } from "../strings/settings";

// Strings of the shared settings table ([Chinese, English]) in the language the app shows.
const text = (key: keyof typeof settings) => say(settings[key]);

// The phone 设置 tab (iOS 设置与系统集成 board; a tab of its own, D23): appearance and language, the VPN
// and how it takes over, latency tests, the Live Activity, updates, backups (file and iCloud on
// Apple, Google Drive elsewhere: D18) and about. Appearance follows the system by default.

const t = bilingual({
  zh: {
    general: "通用", vpn: "接管方式 · VPN", profile: "VPN 配置", allowed: "已允许",
    onDemand: "按需连接", includeAll: "包含所有网络", vpnNote: "按需连接：网络变化时自动连接。包含所有网络：断开时阻止联网。",
    lan: "局域网直连", tests: "测速", activity: "活动", logging: "记录连接与日志", activityOpen: "查看连接与日志", activityNote: "默认关闭。开启后记录每个连接和运行日志，可从这里查看；关闭时不记录。", latency: "延迟测试方式", tcp: "TCP 握手", latencyNote: "HTTP 测完整的请求往返；TCP 握手只测连上服务器的时间。",
    live: "实时活动", liveTitle: "在锁屏和灵动岛显示", liveNote: "连接后显示状态和「断开」",
    updates: "更新", syncNote: "每 6 小时 · 只在有网络时", version: "版本",
    backups: "备份与同步", exportFile: "导出到文件…", fromFile: "从文件恢复…", cloud: "iCloud 备份", cloudNote: "上次备份：2 小时前 · 成功",
    backupNow: "立即备份", restoreCloud: "从 iCloud 恢复…", about: "关于", aboutNote: "诊断信息含内核日志，其中有访问过的网站。",
    exportDiagnostics: "导出诊断信息…", exportCrashes: "导出崩溃报告…", none: "无",
    fileNote: "备份文件含订阅、方案和设置，不含登录信息。",
    restoreTitle: "从备份恢复", merge: "合并到本机", replace: "替换本机", restore: "恢复", replaceAction: "替换", cancel: "取消",
    mergeNote: "保留本机的订阅和方案；同一项保留较新的那份。", replaceNote: "本机的订阅、方案和设置会换成备份里的，本机独有的会删除。",
    restoreNote: (name: string, records: number) => `${name}\n${records} 份订阅、方案和设置`,
  },
  en: {
    general: "General", vpn: "Traffic Capture · VPN", profile: "VPN Configuration", allowed: "Allowed",
    onDemand: "Connect On Demand", includeAll: "Include All Networks",
    vpnNote: "Connect On Demand connects again when the network changes. Include All Networks blocks traffic while disconnected.",
    lan: "Direct Local Network", tests: "Latency", activity: "Activity", logging: "Record Connections & Logs", activityOpen: "View Connections & Logs", activityNote: "Off by default. When on, each connection and the log are recorded and can be read here; when off, nothing is.", latency: "Latency Test", tcp: "TCP Handshake",
    latencyNote: "HTTP measures a whole request; TCP Handshake measures only reaching the server.",
    live: "Live Activity", liveTitle: "Show on Lock Screen and Dynamic Island", liveNote: "Shows the status and Disconnect while connected.",
    updates: "Updates", syncNote: "Every 6 hours, only when online.", version: "Version",
    backups: "Backup and Sync", exportFile: "Export to File…", fromFile: "Restore from File…", cloud: "iCloud Backup", cloudNote: "Last backup: 2 hours ago. Succeeded.",
    backupNow: "Back Up Now", restoreCloud: "Restore from iCloud…", about: "About", aboutNote: "Diagnostics include the core's logs, which list the websites visited.",
    exportDiagnostics: "Export Diagnostics…", exportCrashes: "Export Crash Reports…", none: "None",
    fileNote: "A backup file holds your subscriptions, plans and settings, not your sign-ins.",
    restoreTitle: "Restore from Backup", merge: "Merge into This Device", replace: "Replace This Device", restore: "Restore", replaceAction: "Replace", cancel: "Cancel",
    mergeNote: "Keeps this device's subscriptions and plans; where both have one, the newer wins.",
    replaceNote: "This device's subscriptions, plans and settings become the backup's; anything only here is deleted.",
    restoreNote: (name: string, records: number) => `${name}\n${records} subscriptions, plans and settings`,
  },
});

export function PhoneSettings(props: { skin: Skin; back?: () => void; bottom: number; choose: (request: Choice) => void; /** 连接与日志. */ openActivity?: () => void }) {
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
  // Read in bindings, so they follow a change of language. Each language is named in itself.
  const appearance = () => ({ system: text("system"), light: text("light"), dark: text("dark") });
  const languages = (): Record<string, string> => ({ system: text("system"), zh: "简体中文", en: "English" });
  return <View class="flex-1 bg-background">
    <CollapsingPage title={text("title")} back={props.back} bottom={props.bottom}>
      <Group title={t.general}>
        <Cell title={text("appearance")} tile={<IconTile path={glyphs.moon} tint={token("tile-blue")} />} value={appearance()[prefs().appearance]} chevron
          onPress={() => props.choose({ title: text("appearance"), value: () => prefs().appearance,
            options: (["system", "light", "dark"] as const).map(id => ({ id, label: appearance()[id] })),
            choose: id => state.save({ appearance: id as "system" | "light" | "dark" }) })} />
        <Cell title={text("language")} value={languages()[language()]} chevron divider tile={<IconTile path={glyphs.globe} tint={token("tile-gray")} />}
          onPress={() => props.choose({ title: text("language"), value: () => language(),
            options: Object.entries(languages()).map(([id, label]) => ({ id, label })),
            choose: id => { state.save({ language: id as Language }); chooseLanguage(id as Language); } })} />
      </Group>
      <Group title={t.vpn} note={t.vpnNote}>
        <Cell title={t.profile} tile={<IconTile path={glyphs.shieldOn} tint={token("tile-blue")} />} value={t.allowed} />
        <Cell title={t.onDemand} divider tile={<IconTile path={glyphs.bolt} tint={token("tile-orange")} />}
          trailing={<Toggle checked={prefs().tun} label={t.onDemand} onChange={value => state.save({ tun: value })} />} />
        <Cell title={t.includeAll} divider tile={<IconTile path={glyphs.lock} tint={token("tile-gray")} />}
          trailing={<Toggle checked={prefs().networks} label={t.includeAll} onChange={value => state.save({ networks: value })} />} />
        <Cell title={t.lan} divider tile={<IconTile path={glyphs.wifi} tint={token("tile-cyan")} />}
          trailing={<Toggle checked={prefs().lan} label={t.lan} onChange={value => state.save({ lan: value })} />} />
      </Group>
      <Group title={t.tests}>
        <Cell title={t.latency} tile={<IconTile path={glyphs.gauge} tint={token("tile-red")} />} value={prefs().latency === "http" ? "HTTP" : t.tcp} chevron
          onPress={() => props.choose({ title: t.latency, value: () => prefs().latency, note: t.latencyNote,
            options: [{ id: "http", label: "HTTP" }, { id: "tcp", label: t.tcp }],
            choose: id => state.save({ latency: id as "http" | "tcp" }) })} />
      </Group>
      {/* Connections and logs are recorded only once this is on (D47), and read from here. */}
      <Group title={t.activity} note={t.activityNote}>
        <Cell title={t.logging} tile={<IconTile path={glyphs.pulse} tint={token("tile-orange")} />}
          trailing={<Toggle checked={activityLogging()} label={t.logging} onChange={value => activityLogging.set(value)} />} />
        <If when={activityLogging() && props.openActivity}>
          <Cell title={t.activityOpen} chevron divider onPress={() => props.openActivity?.()} />
        </If>
      </Group>
      <Group title={t.live} note={t.liveNote}>
        <Cell title={t.liveTitle} tile={<IconTile path={glyphs.phone} tint={token("tile-indigo")} />}
          trailing={<Toggle checked={prefs().notifications} label={t.liveTitle} onChange={value => state.save({ notifications: value })} />} />
      </Group>
      <Group title={t.updates} note={t.syncNote}>
        <Cell title={text("sync")} tile={<IconTile path={glyphs.refresh} tint={token("tile-green")} />}
          trailing={<Toggle checked={prefs().refresh === "six"} label={text("sync")} onChange={value => state.save({ refresh: value ? "six" : "daily" })} />} />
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
      <Group title={t.about} note={t.aboutNote}>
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
        <Cell title={t.merge} onPress={() => mode.set("merge")} selected={mode() === "merge"} inset={48}
          tile={<RadioMark checked={mode() === "merge"} />} />
        <Cell title={t.replace} divider onPress={() => mode.set("replace")} selected={mode() === "replace"} inset={48}
          tile={<RadioMark checked={mode() === "replace"} />} />
      </Group>
    </ConfirmSheet>
    <View class="absolute left-0 right-0" style={{ bottom: props.bottom }}>
      <Feedback skin={props.skin} state={state.feedback} language="zh" />
    </View>
  </View>;
}
