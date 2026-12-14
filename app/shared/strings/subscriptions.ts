const zh = {
  available: "链接可用", remaining: "剩余",
  auto: "自动更新", interval: "每 6 小时", pool: "加入节点池", excluded: "不加入节点池", static: "导入的节点不会自动更新",
  title: "订阅与来源", provider: "服务商订阅", external: "外部订阅", add: "添加", all: "全部更新", update: "更新", updating: "正在更新…", now: "刚刚更新", more: "更多操作",
  edit: "编辑信息…", editing: "编辑订阅信息", rename: "重命名", copy: "复制订阅链接", copied: "已复制订阅链接", clipboard: "无法访问剪贴板", delete: "删除", confirm: "删除订阅？",
  remove: (name: string, count: number) => `「${name}」的 ${count} 个节点会从本机移除；正在使用时会先断开。`,
  link: "从链接导入", file: "导入文件", text: "导入节点", qr: "扫码", paste: "从剪贴板粘贴", url: "订阅链接", address: "订阅地址", name: "名称", optional: "可选，默认用订阅里的名称", lines: "分享链接，一行一个", imported: "导入的节点", import: "导入", importing: "正在导入…", deep: "确认导入订阅？", save: "保存", cancel: "取消", saved: "已导入订阅",
  hint: "修改地址后保留现有配置，下次更新使用新地址。", formats: "支持 OpenWeir、Clash / mihomo、sing-box、Surge、V2Ray 和 Base64 等常见格式的订阅", invalid: "请输入有效的订阅链接", forbidden: "无法导入：服务器返回 403，链接可能已过期或被重置", unsupported: "内容无法识别，请检查文件或节点链接", required: "请输入名称", warning: "更新失败：HTTP 503，沿用上次的节点", broken: "链接已失效，请修改订阅地址", retry: "立即重试", empty: "还没有可用的订阅", login: "登录服务商", loading: "正在加载订阅…", nodes: (count: number) => `${count} 个节点`, recognized: (count: number) => `已识别 ${count} 个节点`, active: "使用中", expiry: "到期", local: "文件", names: ["Clash 配置", "备用订阅", "家里 NAS 配置"], times: ["2 小时前更新", "昨天 22:10 更新", "12 月 1 日导入"],
};

const nodeCount = (count: number) => count === 1 ? "1 node" : `${count} nodes`;

const en: typeof zh = {
  available: "Link available", remaining: "Remaining",
  auto: "Automatic updates", interval: "Every 6 hours", pool: "Include in node pool", excluded: "Outside node pool", static: "Imported nodes do not update automatically",
  title: "Subscriptions & sources", provider: "Provider subscriptions", external: "External subscriptions", add: "Add", all: "Update all", update: "Update", updating: "Updating…", now: "Updated just now", more: "More actions",
  edit: "Edit details…", editing: "Edit subscription", rename: "Rename", copy: "Copy subscription link", copied: "Subscription link copied", clipboard: "Clipboard unavailable", delete: "Delete", confirm: "Delete subscription?", remove: (name, count) => `Remove ${count} nodes from “${name}” on this device. An active connection will disconnect first.`,
  link: "Import from link", file: "Import file", text: "Import nodes", qr: "Scan QR code", paste: "Paste from clipboard", url: "Subscription link", address: "Subscription address", name: "Name", optional: "Optional. Defaults to the subscription name", lines: "One share link per line", imported: "Imported nodes", import: "Import", importing: "Importing…", deep: "Import subscription?", save: "Save", cancel: "Cancel", saved: "Subscription imported",
  hint: "The current configuration stays until the next update uses the new address.", formats: "Supports OpenWeir, Clash / mihomo, sing-box, Surge, V2Ray, Base64 and other common subscription formats", invalid: "Enter a valid subscription link", forbidden: "Import failed: 403. The link may have expired or changed.", unsupported: "Unrecognized file or node links", required: "Enter a name", warning: "Update failed: HTTP 503. Using previous nodes", broken: "Link expired. Edit the subscription address.", retry: "Retry now", empty: "No subscriptions yet", login: "Sign in to a provider", loading: "Loading subscriptions…", nodes: nodeCount, recognized: count => `${nodeCount(count)} detected`, active: "In use", expiry: "Expires", local: "File", names: ["Clash configuration", "Backup", "Home NAS"], times: ["Updated 2 hours ago", "Updated yesterday 22:10", "Imported Dec 1"],
};

export const subscriptionStrings = { zh, en };

// The phone 订阅 tab's own lines. Its English follows iOS: Title Case on titles, section headers,
// buttons, menu items and row labels; sentence case on notes and status lines.
const phoneZh = {
  title: "订阅", count: (count: number) => `${count} 份外部订阅`, external: "订阅", add: "添加", scanLabel: "扫码添加",
  provider: "添加服务商…", link: "从链接导入…", file: "导入文件…", text: "导入节点…",
  externalNote: "支持 OpenWeir、Clash / mihomo、sing-box、Surge 等格式。导入文件或节点用右上角的 +，二维码用扫一扫。",
  linkTitle: "从链接导入", allTitle: (count: number) => `订阅 · ${count}`, brokenTag: "不可用", linkPage: "订阅链接", combine: "同时使用多个订阅", combineNote: "同时启用多个订阅，节点按地区合并", combineOnNote: "点订阅启用或停用，至少保留一个", combineHint: "点订阅启用或停用，点箭头展开节点，点 ⓘ 看详情", traffic: { total: "总量", expire: "到期" }, pasteNodes: "粘贴节点链接", manualNode: "添加节点", manualNote: "选一种协议，填好服务器和认证；添加的节点归在「手动添加的节点」里。", addTypeNote: "订阅链接支持 OpenWeir、Clash / mihomo、sing-box、Surge、V2Ray、Base64 等格式；也可以点右上角扫码。", until: (date: string) => `到期 ${date}`, accountNote: "用量、设备与账号", expandHint: "点订阅切换，点箭头展开节点，点 ⓘ 看详情", use: "使用", expand: "展开", collapse: "收起", addTitle: "添加订阅", importAction: "导入", otherWays: "其他方式", providerRow: "登录服务商", done: "完成", otherNote: "登录服务商后，它的订阅会出现在「服务商」里。", textTitle: "导入节点", editing: "编辑订阅信息", more: (name: string) => `「${name}」的更多操作`,
  inUse: "已启用", fileTag: "文件", overrides: "覆写", global: "全局覆写", globalNote: "未设置", globalSet: "已设置", override: "编辑覆写…", overrideRow: "覆写", overridesPhone: "覆写在电脑上编辑，同步或从备份恢复后在这里照常生效。",
  overridesNote: "覆写叠加在订阅和方案之上，智能和全局两种模式都生效。",
  usage: (usage: string, expires?: string) => expires ? `${usage} · 到期 ${expires}` : usage,
  updated: ["2 小时前更新", "昨天 22:10 更新", "12 月 1 日更新"], now: "刚刚更新", outside: "不加入节点池",
  edit: "编辑信息…", update: "立即更新", auto: "自动更新 · 每 6 小时", copy: "复制订阅链接", pool: "加入节点池", remove: "删除订阅",
  nodesRow: "节点", sourceRow: "来源", updatedRow: "更新时间", when: ["2 小时前", "昨天 22:10", "12 月 1 日"], whenNow: "刚刚", linkHeader: "订阅链接", autoRow: "自动更新", details: "名称与链接", sourcePoolNote: "自动更新每 6 小时一次。加入节点池后，方案里的策略组也能用它的节点。", autoEvery: (hours: number) => `自动更新每 ${hours} 小时一次。`,
  deleteTitle: (name: string) => `删除订阅「${name}」？`, deleteAction: "删除订阅", cancel: "取消",
  deleteNote: (count: number) => `${count} 个节点会从本机移除；正在使用时会先断开。`,
  info: "信息", name: "名称", automatic: "自动更新", interval: "更新间隔",
  intervals: { "1h": "每 1 小时", "6h": "每 6 小时", "12h": "每 12 小时", "24h": "每天" },
  recognized: (name: string, nodes: number, remaining: number, expires: string) => `已识别：${name} · ${nodes} 个节点 · 剩余 ${remaining} GB · ${expires} 到期`,
  linkNote: "名称不填时用订阅里的名称。加入节点池后，方案里的策略组也能用它的节点。支持 OpenWeir、Clash / mihomo、sing-box、Surge、V2Ray、Base64 等常见格式。", optionalShort: "可选",
  lines: "粘贴分享链接，一行一个", paste: "从剪贴板粘贴", pasteShort: "粘贴", clear: "清除", scan: "扫码", found: (count: number) => `已识别 ${count} 个节点`,
  saveAs: "保存为", imported: "导入的节点", staticNote: "导入的节点是一份不会自动更新的订阅，可以随时再往里添加", address: "订阅地址",
};

const phoneEn: typeof phoneZh = {
  title: "Subscriptions", count: count => count === 1 ? "1 external subscription" : `${count} external subscriptions`,
  external: "Subscriptions", add: "Add", scanLabel: "Scan to Add",
  provider: "Add Provider…", link: "Import from Link…", file: "Import File…", text: "Import Nodes…",
  externalNote: "OpenWeir, Clash / mihomo, sing-box, Surge and other formats work. Use + above for files and nodes, and the scanner for QR codes.",
  linkTitle: "Import from Link", allTitle: (count: number) => `Subscriptions · ${count}`, brokenTag: "Unavailable", linkPage: "Subscription Link", combine: "Use Several Subscriptions", combineNote: "Use several at once, nodes merged by region", combineOnNote: "Tap to switch on or off; one stays on", combineHint: "Tap to switch on or off, arrow for nodes, ⓘ for details", traffic: { total: "Total", expire: "Expires" }, pasteNodes: "Paste Node Links", manualNode: "Add a Node", manualNote: "Pick a protocol and fill in its server and credentials; nodes added here go to Nodes Added by Hand.", addTypeNote: "Subscription links can be OpenWeir, Clash / mihomo, sing-box, Surge, V2Ray, Base64 and other formats; you can also scan one from the top right.", until: (date: string) => `until ${date}`, accountNote: "Usage, devices and account", expandHint: "Tap to use, arrow for nodes, ⓘ for details", use: "Use", expand: "Show Nodes", collapse: "Hide Nodes", addTitle: "Add Subscription", importAction: "Import", otherWays: "Other Ways to Add", providerRow: "Sign In to a Provider", done: "Done", otherNote: "Once you sign in to a provider, its subscriptions show under Providers.", textTitle: "Import Nodes", editing: "Edit Subscription", more: name => `More actions for “${name}”`,
  inUse: "Enabled", fileTag: "File", overrides: "Overrides", global: "Global Override", globalNote: "Not set", globalSet: "Set", override: "Edit Override…", overrideRow: "Override", overridesPhone: "Overrides are edited on a computer; synced or restored from a backup, they apply here too.",
  overridesNote: "Overrides apply on top of subscriptions and plans, in Smart and Global mode alike.",
  usage: (usage, expires) => expires ? `${usage} · Expires ${expires}` : usage,
  updated: ["Updated 2 hours ago", "Updated yesterday at 22:10", "Updated Dec 1"], now: "Updated just now", outside: "Not in node pool",
  edit: "Edit Details…", update: "Update Now", auto: "Auto-Update Every 6 Hours", copy: "Copy Subscription Link", pool: "Include in Node Pool", remove: "Delete Subscription",
  nodesRow: "Nodes", sourceRow: "Source", updatedRow: "Last Updated", when: ["2 hours ago", "Yesterday at 22:10", "Dec 1"], whenNow: "Just now", linkHeader: "Subscription Link", autoRow: "Auto-Update", details: "Name and Link", sourcePoolNote: "Auto-update runs every 6 hours. In the node pool, its nodes can also be used by your plans’ groups.", autoEvery: (hours: number) => `Updates automatically every ${hours} ${hours === 1 ? "hour" : "hours"}.`,
  deleteTitle: name => `Delete “${name}”?`, deleteAction: "Delete Subscription", cancel: "Cancel",
  deleteNote: count => `${count === 1 ? "Its node" : `Its ${count} nodes`} will be removed from this device. If it’s in use, you’ll be disconnected first.`,
  info: "Details", name: "Name", automatic: "Automatic Updates", interval: "Update Interval",
  intervals: { "1h": "Every Hour", "6h": "Every 6 Hours", "12h": "Every 12 Hours", "24h": "Daily" },
  recognized: (name, nodes, remaining, expires) => `Detected: ${name} · ${nodeCount(nodes)} · ${remaining} GB left · Expires ${expires}`,
  linkNote: "Leave the name empty to use the subscription’s own. In the node pool, its nodes can also be used by your plans’ groups. Supports OpenWeir, Clash / mihomo, sing-box, Surge, V2Ray, Base64 and other common formats.", optionalShort: "Optional",
  lines: "Paste share links, one per line", paste: "Paste", pasteShort: "Paste", clear: "Clear", scan: "Scan QR Code", found: count => count === 1 ? "1 Node Detected" : `${count} Nodes Detected`,
  saveAs: "Save As", imported: "Imported Nodes", staticNote: "Imported nodes are kept as a subscription that doesn’t update automatically. You can add more at any time.", address: "URL",
};

export const phoneSubscriptionStrings = { zh: phoneZh, en: phoneEn };
