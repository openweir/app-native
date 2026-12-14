import { feel } from "../../ui/feel";
import { Clipboard, host, platform, signal, Text, token, View } from "nsh";
import { Glyph, Mark } from "../../ui/Controls";
import { Feedback } from "../../ui/Feedback";
import { Cell, type Choice, CollapsingPage, ConfirmSheet, FieldCell, glyphs, Group, IconTile, Toggle, RadioMark } from "../../ui/Mobile";
import type { Skin } from "../../ui/skin";
import { createSettings } from "../state/settings";
import { dnsStore } from "../state/dns";
import { tunnelStore } from "../state/tunnel";
import { type TunnelRoute, tunnelSummary } from "./Tunnel";
import { type NetworkRoute, networkSummary } from "./Networks";
import { perAppSummary } from "./PerApp";
import { perAppStore } from "../state/apps";
import { activityLogging } from "../state/activity";
import { accountStore } from "../state/account";
import { diagnosticsStore } from "../state/diagnostics";
import { planStore } from "../state/plans";
import { networkStore } from "../state/networks";
import { subscriptionStore } from "../state/subscriptions";
import { type LatencyMethod, latencyStore } from "../state/latency";
import { ruleIntervals, subscriptionIntervals, type UpdateSchedule, updateStore } from "../state/updates";
import { bilingual, chooseLanguage, language, type Language, say } from "../strings/feedback";
import { settings } from "../strings/settings";

// Strings of the shared settings table ([Chinese, English]) in the language the app shows.
const text = (key: keyof typeof settings) => say(settings[key]);

// The phone 设置 tab (D23, D70): a menu of entries, each opening its page: 隧道, DNS and 测速; appearance
// and language, notifications; subscription updates, backups (file and iCloud on Apple, Google Drive
// elsewhere: D18); 诊断 and 关于.

const t = bilingual({
  zh: {
    general: "通用", vpn: "隧道与 DNS", tunnel: "隧道", diagnostics: "诊断", profile: "VPN 配置", allowed: "已允许",
    onDemand: "按需连接：", includeAll: "包含所有网络", vpnNote: "按需连接：网络变化时自动连接。包含所有网络：断开时阻止联网。",
    lan: "局域网直连", realIp: "真实 IP", tests: "测速", activity: "活动", logging: "记录连接与日志", activityOpen: "查看连接与日志", activityNote: "默认关闭。开启后记录每个连接和运行日志，可从这里查看；关闭时不记录。", latency: "延迟测试方式", tcp: "TCP 握手", latencyNote: "HTTP 测完整的请求往返；TCP 握手只测连上服务器的时间。",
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
    general: "General", vpn: "Tunnel and DNS", tunnel: "Tunnel", diagnostics: "Diagnostics", profile: "VPN Configuration", allowed: "Allowed",
    onDemand: "On Demand: ", includeAll: "Include All Networks",
    vpnNote: "Connect On Demand connects again when the network changes. Include All Networks blocks traffic while disconnected.",
    lan: "Direct Local Network", realIp: "Real IP", tests: "Latency", activity: "Activity", logging: "Record Connections & Logs", activityOpen: "View Connections & Logs", activityNote: "Off by default. When on, each connection and the log are recorded and can be read here; when off, nothing is.", latency: "Latency Test", tcp: "TCP Handshake",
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

/** The phone's settings state, one for the settings pages together (the shell makes it). */
export type SettingsState = ReturnType<typeof createSettings>;

/** Where a settings entry leads (D70): a page of its own, or 隧道, DNS and 诊断 (their own files). */
export type SettingsRoute = TunnelRoute | NetworkRoute | "per-app" | "settings-reset" | "settings-latency" | "settings-general" | "settings-notifications" | "settings-updates" | "settings-backup" | "settings-about"
  | "tunnel" | "dns" | "diagnostics";

const more = bilingual({
  zh: {
    method: "方式", urlTest: "测试地址", url: "地址", timeout: "超时", concurrency: "同时测试",
    seconds: (value: number) => `${value} 秒`,
    methods: { url: "URL 测试", connect: "Connect", tcp: "TCP", icmp: "ICMP" } as Record<string, string>,
    methodDetails: {
      url: "经过节点请求测试地址，最接近实际使用",
      connect: "经过节点连上测试地址，不发请求",
      tcp: "只测到节点服务器的 TCP 握手",
      icmp: "向节点服务器发送 ping，部分服务器不响应",
    } as Record<string, string>,
    urlNote: "URL 测试与 Connect 都经过节点访问这个地址；它应快速返回、不跳转，例如 204。",
    concurrencyNote: "数量越多测得越快，但同时占用更多连接。",
    schemes: "URL Scheme", schemesNote: "这些链接可以从网页、其他应用、快捷指令里打开本应用。点一条复制。",
    importLinks: "导入订阅", importNote: "打开「添加订阅」并填好链接；clash://、mihomo://、clashmeta:// 开头的同样可用。",
    providerLinks: "登录服务商", providerNote: "打开这个服务商的登录。",
    tunnelLinks: "连接", tunnelNote: "连接、断开，或在两者之间切换。", copied: "已复制",
    reset: "还原", resetSettings: "还原所有设置", eraseAll: "抹掉所有内容和设置",
    resetSettingsNote: "设置回到默认：隧道、DNS、测速、自动更新、通知、诊断、外观与语言；订阅、方案和账号保留。",
    eraseAllNote: "删除全部订阅、方案和登录的账号，设置也回到默认，如同刚安装。",
    resetSettingsTitle: "还原所有设置？", eraseAllTitle: "抹掉所有内容和设置？", eraseConfirm: "抹掉", resetConfirm: "还原",
    versionLine: (version: string) => `版本 ${version}`, checkUpdate: "检查更新", copyright: "© 2026 OpenWeir",
    profile: "VPN 配置", profiles: { installed: "已安装", installing: "安装中…", missing: "未安装" } as Record<string, string>,
    profileNote: "系统设置 › VPN 里的配置。点一下可以重新安装。",
    reinstallTitle: "重新安装 VPN 配置？", reinstallNote: "删除系统里的 VPN 配置并重新添加，系统会再次询问是否允许。", reinstall: "重新安装",
    network: "网络", protocols: "协议", onDemand: "按需连接", proxy: "代理", general: "通用", data: "数据", look: "外观与语言", notifications: "通知与实时活动", updates: "自动更新",
    auto: "自动更新", interval: "更新间隔", subscriptions: "订阅", rules: "规则",
    every: (hours: number) => hours % 24 ? `每 ${hours} 小时` : hours === 24 ? "每天" : hours === 168 ? "每周" : hours === 720 ? "每月" : `每 ${hours / 24} 天`,
    subscriptionsNote: "链接订阅与服务商账号。订阅自己要求的间隔更短时，按订阅的来。",
    rulesNote: "分流模板、规则集与 GeoIP / GeoSite 数据。",
    wifiOnly: "只在 Wi-Fi 下更新", wifiOnlyNote: "用蜂窝网络时不自动更新；手动更新不受影响。",
    tunnel: "隧道", diagnostics: "诊断", on: "开启", off: "关闭", latencyTitle: "延迟测试方式",
    notify: "断开时通知", notifyNote: "隧道自己断开时（网络中断、节点无响应），发通知说明原因。",
  },
  en: {
    method: "Method", urlTest: "Test URL", url: "URL", timeout: "Timeout", concurrency: "Concurrent Tests",
    seconds: (value: number) => `${value} s`,
    methods: { url: "URL Test", connect: "Connect", tcp: "TCP", icmp: "ICMP" },
    methodDetails: {
      url: "Requests the test URL through the node; closest to real use",
      connect: "Connects to the test URL through the node, without a request",
      tcp: "Only the TCP handshake to the node's server",
      icmp: "Pings the node's server; some don't answer",
    },
    urlNote: "The URL test and Connect reach this address through the node; it should answer quickly without a redirect, as a 204 does.",
    concurrencyNote: "More is faster, but holds more connections at once.",
    schemes: "URL Scheme", schemesNote: "These links open the app from web pages, other apps and Shortcuts. Tap one to copy it.",
    importLinks: "Import a Subscription", importNote: "Opens Add Subscription with the link filled in; clash://, mihomo:// and clashmeta:// work too.",
    providerLinks: "Sign In to a Provider", providerNote: "Opens the provider's sign-in.",
    tunnelLinks: "Connection", tunnelNote: "Connects, disconnects, or switches between the two.", copied: "Copied",
    reset: "Reset", resetSettings: "Reset All Settings", eraseAll: "Erase All Content and Settings",
    resetSettingsNote: "Settings go back to their defaults: tunnel, DNS, latency, updates, notifications, diagnostics, appearance and language; subscriptions, plans and accounts stay.",
    eraseAllNote: "Deletes every subscription, plan and signed-in account, and resets the settings, as on a new install.",
    resetSettingsTitle: "Reset all settings?", eraseAllTitle: "Erase all content and settings?", eraseConfirm: "Erase", resetConfirm: "Reset",
    versionLine: (version: string) => `Version ${version}`, checkUpdate: "Check for Updates", copyright: "© 2026 OpenWeir",
    profile: "VPN Configuration", profiles: { installed: "Installed", installing: "Installing…", missing: "Not Installed" },
    profileNote: "The configuration in Settings › VPN. Tap it to reinstall.",
    reinstallTitle: "Reinstall the VPN configuration?", reinstallNote: "Deletes the VPN configuration from the system and adds it again; the system asks to allow it once more.", reinstall: "Reinstall",
    network: "Network", protocols: "Protocols", onDemand: "Connect On Demand", proxy: "Proxy", general: "General", data: "Data", look: "Appearance and Language", notifications: "Notifications and Live Activity",
    updates: "Automatic Updates", tunnel: "Tunnel",
    auto: "Update Automatically", interval: "Interval", subscriptions: "Subscriptions", rules: "Rules",
    every: (hours: number) => hours % 24 ? `Every ${hours} hours` : hours === 24 ? "Daily" : hours === 168 ? "Weekly" : hours === 720 ? "Monthly" : `Every ${hours / 24} days`,
    subscriptionsNote: "Link subscriptions and provider accounts. When a subscription asks for a shorter interval, its own applies.",
    rulesNote: "The routing template, rule sets and GeoIP / GeoSite data.",
    wifiOnly: "Update Only on Wi-Fi", wifiOnlyNote: "Nothing updates by itself over cellular; updating by hand still works.", diagnostics: "Diagnostics", on: "On", off: "Off", latencyTitle: "Latency Test",
    notify: "Notify on Disconnect", notifyNote: "When the tunnel drops by itself (no network, a node not answering), a notification says why.",
  },
});

// What Android says instead of iOS's words, and its own entries (D103): the VPN permission rather than
// an installed configuration, always-on VPN in the system's settings, per-app proxy, the ongoing
// notification and the Quick Settings tile rather than the Live Activity, Google Drive rather than iCloud.
const droid = bilingual({
  zh: {
    permission: "VPN 权限", permissions: { installed: "已允许", installing: "正在请求…", missing: "未允许" } as Record<string, string>,
    alwaysOn: "始终开启的 VPN", alwaysOnValue: "在系统设置中开启", perApp: "分应用代理",
    notifications: "通知与快捷设置", status: "连接状态", statusTitle: "在通知栏显示连接状态", statusNote: "连接时显示状态和「断开」，也显示在锁屏上。",
    tile: "快捷设置", addTile: "添加快捷设置图块", tileNote: "下拉通知栏即可连接或断开。",
    cloud: "Google Drive 备份", restoreCloud: "从 Google Drive 恢复…",
  },
  en: {
    permission: "VPN Permission", permissions: { installed: "Allowed", installing: "Asking…", missing: "Not Allowed" },
    alwaysOn: "Always-On VPN", alwaysOnValue: "Turned on in system settings", perApp: "Per-App Proxy",
    notifications: "Notifications and Quick Settings", status: "Connection Status", statusTitle: "Show Status in Notifications",
    statusNote: "While connected, shows the status and Disconnect, on the lock screen too.",
    tile: "Quick Settings", addTile: "Add Quick Settings Tile", tileNote: "Connect or disconnect from the notification shade.",
    cloud: "Google Drive Backup", restoreCloud: "Restore from Google Drive…",
  },
});
const android = platform.os === "android";

// Read in bindings, so they follow a change of language. Each language is named in itself.
const appearanceNames = () => ({ system: text("system"), light: text("light"), dark: text("dark") });
const languageNames = (): Record<string, string> => ({ system: text("system"), zh: "简体中文", en: "English" });

/** 设置 (D70): a menu, as iOS's Settings is: each entry says where it stands and opens its own page. */
export function PhoneSettings(props: {
  skin: Skin; state: SettingsState; back?: () => void; bottom: number; choose: (request: Choice) => void;
  open: (route: SettingsRoute) => void;
}) {
  const state = props.state;
  const prefs = () => state.prefs();
  const reinstalling = signal(false);
  type Tint = "tile-blue" | "tile-indigo" | "tile-gray" | "tile-red" | "tile-green" | "tile-cyan" | "tile-orange";
  const Entry = (row: { title: string; value?: string; route?: SettingsRoute; onPress?: () => void; path: string; tint: Tint; divider?: boolean }) =>
    <Cell title={row.title} value={row.value} chevron divider={row.divider} onPress={row.onPress ?? (() => props.open(row.route!))}
      tile={<IconTile path={row.path} tint={token(row.tint)} />} />;
  return <View class="flex-1 bg-background">
    <CollapsingPage title={text("title")} back={props.back} bottom={props.bottom}>
      {/* The system's VPN configuration (D77): its state; a tap reinstalls it, after asking. Android has a
          permission instead (D103): a tap asks for it while it isn't given. */}
      <Group>
        <If when={android} else={
          <Cell title={more.profile} value={more.profiles[tunnelStore.profile()]} chevron disabled={tunnelStore.profile() === "installing"}
            tile={<IconTile path={glyphs.shieldOn} tint={token("tile-blue")} />} onPress={() => reinstalling.set(true)} />
        }>
          <Cell title={droid.permission} value={droid.permissions[tunnelStore.profile()]} tile={<IconTile path={glyphs.key} />}
            onPress={tunnelStore.profile() === "missing" ? () => tunnelStore.allow() : undefined} />
        </If>
      </Group>
      {/* The tunnel's parts on the first level (D76): how it connects and what it carries. Android connects
          on its own through always-on VPN, set in the system's settings, and chooses its apps (D103). */}
      <Group title={more.network}>
        <If when={android} else={<Entry title={more.onDemand} value={tunnelSummary.onDemand()} route="on-demand" path={glyphs.bolt} tint="tile-orange" />}>
          <Cell title={droid.alwaysOn} value={droid.alwaysOnValue} external tile={<IconTile path={glyphs.bolt} />} onPress={() => tunnelStore.openSystemSettings()} />
          <Entry title={droid.perApp} value={perAppSummary()} route="per-app" path={glyphs.apps} tint="tile-blue" divider />
        </If>
        <Entry title={more.tunnel} route="tunnel-options" path={glyphs.shieldOn} tint="tile-blue" divider />
        <Entry title={more.proxy} value={tunnelSummary.proxy()} route="tunnel-proxy" path={glyphs.share} tint="tile-blue" divider />
        {/* 组网 and 链式出口 (D105): Tailscale is one of the networks. */}
        <Entry title={networkSummary.networksTitle()} value={networkSummary.networks()} route="tunnel-networks" path={glyphs.mesh} tint="tile-green" divider />
        <Entry title={networkSummary.exitsTitle()} value={networkSummary.exits()} route="tunnel-exits" path={glyphs.link} tint="tile-indigo" divider />
      </Group>
      <Group title={more.protocols}>
        <Entry title="TCP" route="tunnel-tcp" path={glyphs.tcp} tint="tile-indigo" />
        <Entry title="UDP" value={tunnelSummary.udp()} route="tunnel-udp" path={glyphs.udp} tint="tile-cyan" divider />
        <Entry title="DNS" value={dnsStore.value().mode === "fake-ip" ? "Fake-IP" : t.realIp} route="dns" path={glyphs.globe} tint="tile-indigo" divider />
        <Entry title={t.tests} value={more.methods[latencyStore.value().method]} route="settings-latency" path={glyphs.gauge} tint="tile-red" divider />
      </Group>
      <Group title={more.general}>
        <Entry title={more.look} route="settings-general" path={glyphs.moon} tint="tile-blue" />
        <Entry title={android ? droid.notifications : more.notifications} route="settings-notifications" path={glyphs.bell} tint="tile-red" divider />
      </Group>
      <Group title={more.data}>
        <Entry title={more.updates} value={updateStore.value().subscriptions.auto || updateStore.value().rules.auto ? more.on : more.off}
          route="settings-updates" path={glyphs.refresh} tint="tile-green" />
        <Entry title={t.backups} value={state.snapshot().signedIn ? android ? "Google Drive" : "iCloud" : more.off} route="settings-backup" path={glyphs.cloud24} tint="tile-cyan" divider />
      </Group>
      <Group>
        <Entry title={more.diagnostics} route="diagnostics" path={glyphs.memory} tint="tile-green" />
        <Entry title={t.about} value={state.snapshot().version} route="settings-about" path={glyphs.info} tint="tile-gray" divider />
      </Group>
      <Group>
        <Entry title={more.reset} route="settings-reset" path={glyphs.refresh} tint="tile-gray" />
      </Group>
    </CollapsingPage>
    <ConfirmSheet open={reinstalling()} title={more.reinstallTitle} message={more.reinstallNote} icon={glyphs.shieldOn}
      confirm={more.reinstall} cancel={t.cancel} onClose={() => reinstalling.set(false)}
      onConfirm={() => { reinstalling.set(false); tunnelStore.reinstall(); }} />
  </View>;
}

/** 设置 › 测速 (D73): the method, each saying what it measures; for the URL test and Connect, the URL,
 * the timeout and how many nodes are measured at once. */
export function LatencyPage(props: { back: () => void; bottom: number; choose: (request: Choice) => void }) {
  const store = latencyStore;
  const value = () => store.value();
  const methods: LatencyMethod[] = ["url", "connect", "tcp", "icmp"];
  const throughNode = () => value().method === "url" || value().method === "connect";
  return <View class="flex-1 bg-background">
    <CollapsingPage title={t.tests} back={props.back} bottom={props.bottom}>
      <Group title={more.method}>
        <Each of={methods}>{(method, index) =>
          <Cell title={more.methods[method()]} note={more.methodDetails[method()]} divider={index() > 0} selected={value().method === method()}
            mark={<RadioMark checked={value().method === method()} />} onPress={() => { feel.select(); store.set({ method: method() }); }} />
        }</Each>
      </Group>
      <If when={throughNode()}>
        <Group title={more.urlTest}>
          <FieldCell label={more.url} value={value().url} keyboardType="url" mono onChange={url => store.set({ url: url.trim() })} />
        </Group>
      </If>
      <Group>
        <Cell title={more.timeout} value={more.seconds(value().timeout)} chevron field onPress={() => props.choose({
          title: more.timeout, value: () => String(value().timeout),
          options: [3, 5, 10, 15].map(seconds => ({ id: String(seconds), label: more.seconds(seconds) })),
          choose: id => store.set({ timeout: Number(id) }),
        })} />
        <Cell title={more.concurrency} value={String(value().concurrency)} chevron field divider onPress={() => props.choose({
          title: more.concurrency, value: () => String(value().concurrency), note: more.concurrencyNote,
          options: [1, 4, 8, 16].map(count => ({ id: String(count), label: String(count) })),
          choose: id => store.set({ concurrency: Number(id) }),
        })} />
      </Group>
    </CollapsingPage>
  </View>;
}

/** 设置 › 还原 (D74): resetting the settings, or erasing everything; each asks first. */
export function ResetPage(props: { state: SettingsState; back: () => void; bottom: number }) {
  const asking = signal<"settings" | "all" | null>(null);
  function resetSettings() {
    tunnelStore.reset();
    dnsStore.reset();
    latencyStore.reset();
    updateStore.reset();
    diagnosticsStore.reset();
    activityLogging.set(false);
    perAppStore.reset();
    props.state.save({ appearance: "system", language: "system", notifications: true });
    chooseLanguage("system");
  }
  function eraseAll() {
    resetSettings();
    for (const row of subscriptionStore.listSubscriptions()) subscriptionStore.remove(row.id);
    for (const account of accountStore.listAccounts()) accountStore.signOut(account.provider.host);
    planStore.erase();
    networkStore.erase();
  }
  return <View class="flex-1 bg-background">
    <CollapsingPage title={more.reset} back={props.back} bottom={props.bottom}>
      <Group note={more.resetSettingsNote}>
        <Cell title={more.resetSettings} accent onPress={() => asking.set("settings")} />
      </Group>
      <Group note={more.eraseAllNote}>
        <Cell title={more.eraseAll} destructive onPress={() => asking.set("all")} />
      </Group>
    </CollapsingPage>
    <ConfirmSheet open={asking() === "settings"} title={more.resetSettingsTitle} message={more.resetSettingsNote} icon={glyphs.refresh}
      confirm={more.resetConfirm} cancel={t.cancel} onClose={() => asking.set(null)}
      onConfirm={() => { asking.set(null); resetSettings(); props.back(); }} />
    <ConfirmSheet open={asking() === "all"} title={more.eraseAllTitle} message={more.eraseAllNote} icon={glyphs.trash} destructive
      confirm={more.eraseConfirm} cancel={t.cancel} onClose={() => asking.set(null)}
      onConfirm={() => { asking.set(null); eraseAll(); props.back(); }} />
  </View>;
}

/** 设置 › 外观与语言. */
export function LookPage(props: { state: SettingsState; back: () => void; bottom: number; choose: (request: Choice) => void }) {
  const state = props.state;
  const prefs = () => state.prefs();
  return <View class="flex-1 bg-background">
    <CollapsingPage title={more.look} back={props.back} bottom={props.bottom}>
      <Group>
        <Cell title={text("appearance")} tile={<IconTile path={glyphs.moon} tint={token("tile-blue")} />} value={appearanceNames()[prefs().appearance]} chevron
          onPress={() => props.choose({ title: text("appearance"), value: () => prefs().appearance,
            options: (["system", "light", "dark"] as const).map(id => ({ id, label: appearanceNames()[id] })),
            choose: id => state.save({ appearance: id as "system" | "light" | "dark" }) })} />
        <Cell title={text("language")} value={languageNames()[language()]} chevron divider tile={<IconTile path={glyphs.globe} tint={token("tile-gray")} />}
          onPress={() => props.choose({ title: text("language"), value: () => language(),
            options: Object.entries(languageNames()).map(([id, label]) => ({ id, label })),
            choose: id => { state.save({ language: id as Language }); chooseLanguage(id as Language); } })} />
      </Group>
    </CollapsingPage>
  </View>;
}

/** 设置 › 通知与实时活动: the Live Activity, and the notice when the tunnel drops by itself. */
export function NotificationsPage(props: { state: SettingsState; back: () => void; bottom: number }) {
  const state = props.state;
  const prefs = () => state.prefs();
  return <View class="flex-1 bg-background">
    <CollapsingPage title={android ? droid.notifications : more.notifications} back={props.back} bottom={props.bottom}>
      {/* iOS's Live Activity; on Android the tunnel's ongoing notification (D103), the same setting. */}
      <If when={android} else={
        <Group title={t.live}>
          <Cell title={t.liveTitle} tile={<IconTile path={glyphs.phone} tint={token("tile-indigo")} />}
            trailing={<Toggle checked={prefs().notifications} label={t.liveTitle} onChange={value => state.save({ notifications: value })} />} />
        </Group>
      }>
        <Group title={droid.status} note={droid.statusNote}>
          <Cell title={droid.statusTitle} tile={<IconTile path={glyphs.phone} />}
            trailing={<Toggle checked={prefs().notifications} label={droid.statusTitle} onChange={value => state.save({ notifications: value })} />} />
        </Group>
      </If>
      <Group>
        <Cell title={more.notify} tile={<IconTile path={glyphs.bell} tint={token("tile-red")} />}
          trailing={<Toggle checked={tunnelStore.value().notifyDisconnect} label={more.notify} onChange={value => tunnelStore.set({ notifyDisconnect: value })} />} />
      </Group>
      {/* Android's Quick Settings tile (D103): the host asks the system to add it (Android 13 and later). */}
      <If when={android}>
        <Group title={droid.tile} note={droid.tileNote}>
          <Cell title={droid.addTile} accent tile={<IconTile path={glyphs.tiles} />} onPress={() => { if (host.available()) host.post("qs-tile"); }} />
        </Group>
      </If>
    </CollapsingPage>
  </View>;
}

/** 设置 › 自动更新 (D71): subscriptions and rules apart, each on its own interval; Wi-Fi only. */
export function UpdatesPage(props: { back: () => void; bottom: number; choose: (request: Choice) => void }) {
  const store = updateStore;
  const value = () => store.value();
  const Schedule = (row: { title: string; note?: string; schedule: UpdateSchedule; intervals: number[]; set: (patch: Partial<UpdateSchedule>) => void; path: string; tint: "tile-green" | "tile-indigo" }) =>
    <Group title={row.title} note={row.note}>
      <Cell title={more.auto} tile={<IconTile path={row.path} tint={token(row.tint)} />}
        trailing={<Toggle checked={row.schedule.auto} label={`${row.title} ${more.auto}`} onChange={on => row.set({ auto: on })} />} />
      <If when={row.schedule.auto}>
        <Cell title={more.interval} value={more.every(row.schedule.every)} chevron field divider onPress={() => props.choose({
          title: more.interval, value: () => String(row.schedule.every),
          options: row.intervals.map(hours => ({ id: String(hours), label: more.every(hours) })),
          choose: id => row.set({ every: Number(id) }),
        })} />
      </If>
    </Group>;
  return <View class="flex-1 bg-background">
    <CollapsingPage title={more.updates} back={props.back} bottom={props.bottom}>
      <Schedule title={more.subscriptions} schedule={value().subscriptions} intervals={subscriptionIntervals}
        set={patch => store.setSubscriptions(patch)} path={glyphs.refresh} tint="tile-green" />
      <Schedule title={more.rules} note={more.rulesNote} schedule={value().rules} intervals={ruleIntervals}
        set={patch => store.setRules(patch)} path={glyphs.branch} tint="tile-indigo" />
      <Group>
        <Cell title={more.wifiOnly} tile={<IconTile path={glyphs.wifi} tint={token("tile-cyan")} />}
          trailing={<Toggle checked={value().wifiOnly} label={more.wifiOnly} onChange={on => store.setWifiOnly(on)} />} />
      </Group>
    </CollapsingPage>
  </View>;
}

/** 设置 › 备份与同步: iCloud, a file, and restoring from either (merge or replace, asked in a sheet). */
export function BackupPage(props: { state: SettingsState; skin: Skin; back: () => void; bottom: number }) {
  const state = props.state;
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
  return <View class="flex-1 bg-background">
    <CollapsingPage title={t.backups} back={props.back} bottom={props.bottom}>
      <Group note={state.snapshot().signedIn ? t.cloudNote : undefined}>
        <Cell title={android ? droid.cloud : t.cloud} tile={<IconTile path={glyphs.cloud24} tint={token("tile-cyan")} />}
          trailing={<Toggle checked={state.snapshot().signedIn} label={android ? droid.cloud : t.cloud} onChange={value => void state.session(value)} />} />
        <If when={state.snapshot().signedIn}>
          <Cell title={t.backupNow} accent divider onPress={() => void state.backup("cloud")} />
          <Cell title={android ? droid.restoreCloud : t.restoreCloud} accent divider onPress={() => void restore("cloud")} />
        </If>
      </Group>
      <Group note={t.fileNote}>
        <Cell title={t.exportFile} accent onPress={() => void state.backup("file")} />
        <Cell title={t.fromFile} accent divider onPress={() => void restore("fromFile")} />
      </Group>
    </CollapsingPage>
    <ConfirmSheet open={!!pending()} title={t.restoreTitle} icon={pending()?.cloud ? glyphs.cloud24 : glyphs.download}
      message={pending() ? t.restoreNote(pending()!.name, pending()!.records) : undefined}
      confirm={mode() === "replace" ? t.replaceAction : t.restore} destructive={mode() === "replace"}
      onClose={cancelRestore} onConfirm={() => void confirmRestore()}>
      <Group class="mx-0 mb-0" note={mode() === "replace" ? t.replaceNote : t.mergeNote}>
        <Cell title={t.merge} onPress={() => mode.set("merge")} selected={mode() === "merge"} mark={<RadioMark checked={mode() === "merge"} />} />
        <Cell title={t.replace} divider onPress={() => mode.set("replace")} selected={mode() === "replace"} mark={<RadioMark checked={mode() === "replace"} />} />
      </Group>
    </ConfirmSheet>
    <View class="absolute left-0 right-0" style={{ bottom: props.bottom }}>
      <Feedback skin={props.skin} state={state.feedback} language="zh" />
    </View>
  </View>;
}

/** 设置 › 关于 (D72): the app's mark, name and version; checking for an update and what changed; the
 * licences of what it is built from; the copyright. */
export function AboutPage(props: { state: SettingsState; skin: Skin; back: () => void; bottom: number; open: (route: "settings-notes" | "settings-licences" | "settings-schemes") => void }) {
  const state = props.state;
  return <View class="flex-1 bg-background">
    <CollapsingPage title={t.about} back={props.back} bottom={props.bottom}>
      <View class="items-center gap-1.5 pt-2 pb-8">
        <View class="rounded-[22px] overflow-hidden mb-2"><Mark size={88} tile /></View>
        <Text class="text-foreground text-[22px] font-semibold">OpenWeir</Text>
        <Text class="text-muted-foreground text-[15px]">{more.versionLine(state.snapshot().version)}</Text>
      </View>
      <Group>
        <Cell title={more.checkUpdate} accent onPress={() => void state.update()} />
        <Cell title={text("notes")} chevron divider onPress={() => props.open("settings-notes")} />
      </Group>
      <Group>
        <Cell title={more.schemes} chevron onPress={() => props.open("settings-schemes")} />
      </Group>
      <Group>
        <Cell title={text("licences")} chevron onPress={() => props.open("settings-licences")} />
      </Group>
      <Text class="text-muted-foreground text-[13px] text-center mt-2">{more.copyright}</Text>
    </CollapsingPage>
    <View class="absolute left-0 right-0" style={{ bottom: props.bottom }}>
      <Feedback skin={props.skin} state={state.feedback} language="zh" />
    </View>
  </View>;
}

/** 关于 › URL Scheme (D75): the links that open the app, each to copy. */
export function SchemesPage(props: { back: () => void; bottom: number }) {
  const copied = signal("");
  const Link = (row: { link: string; divider?: boolean }) =>
    <Cell title={row.link} value={copied() === row.link ? more.copied : undefined} divider={row.divider}
      onPress={() => { void Clipboard.writeText(row.link); copied.set(row.link); }} />;
  return <View class="flex-1 bg-background">
    <CollapsingPage title={more.schemes} back={props.back} bottom={props.bottom}>
      <Group title={more.importLinks} note={more.importNote}>
        <Link link="openweir://install-config?url=<订阅链接>&name=<名称>" />
      </Group>
      <Group title={more.providerLinks}>
        <Link link="openweir://provider?url=https://<服务商地址>" />
      </Group>
      <Group title={more.tunnelLinks}>
        <Link link="openweir://connect" />
        <Link link="openweir://disconnect" divider />
        <Link link="openweir://toggle" divider />
      </Group>
    </CollapsingPage>
  </View>;
}

/** 关于 › 发布说明: what this version changed. */
export function ReleaseNotesPage(props: { state: SettingsState; back: () => void; bottom: number }) {
  return <View class="flex-1 bg-background">
    <CollapsingPage title={text("notes")} back={props.back} bottom={props.bottom}>
      <Group title={more.versionLine(props.state.snapshot().version)}>
        <View class="px-4 py-3"><Text class="text-foreground text-[15px] leading-6">{text("changes")}</Text></View>
      </Group>
    </CollapsingPage>
  </View>;
}

/** 关于 › 开源许可: each component the app is built from, with its licence. The iOS app ships no
 * third-party GPL code (D5), so mihomo is not among its components. */
export function LicencesPage(props: { state: SettingsState; back: () => void; bottom: number }) {
  const items = () => props.state.snapshot().licences.filter(item => platform.os !== "ios" || !item.includes("mihomo"));
  return <View class="flex-1 bg-background">
    <CollapsingPage title={text("licences")} back={props.back} bottom={props.bottom}>
      <Group>
        <Each of={items()}>{(item, index) => {
          const [name, licence] = item().split(" · ");
          return <Cell title={name} value={licence} divider={index() > 0} />;
        }}</Each>
      </Group>
    </CollapsingPage>
  </View>;
}
