const zh = {
  available: "链接可用", remaining: "剩余",
  auto: "自动更新", interval: "每 6 小时", pool: "加入节点池",
  every: (hours: number) => hours === 24 ? "每天" : hours % 24 === 0 ? `每 ${hours / 24} 天` : `每 ${hours} 小时`,
  title: "订阅与来源", provider: "服务商订阅", external: "外部订阅", add: "添加", all: "全部更新", update: "更新", updating: "正在更新…", now: "刚刚更新", more: "更多操作",
  edit: "编辑信息…", rename: "重命名", copy: "复制订阅链接", copied: "已复制订阅链接", clipboard: "无法访问剪贴板", delete: "删除", confirm: "删除订阅？",
  remove: (name: string, count: number) => `「${name}」的 ${count} 个节点会从本机移除；正在使用时会先断开。`,
  link: "从链接导入", file: "导入文件", text: "导入节点", paste: "从剪贴板粘贴", url: "订阅链接", address: "订阅地址", name: "名称", optional: "可选，默认用订阅里的名称", lines: "分享链接，一行一个", imported: "导入的节点", import: "导入", importing: "正在导入…", save: "保存", cancel: "取消", saved: "已导入订阅",
  hint: "修改地址后保留现有配置，下次更新使用新地址。", formats: "支持 OpenWeir、Clash / mihomo、sing-box、Surge、V2Ray 和 Base64 等常见格式的订阅", invalid: "请输入有效的订阅链接", forbidden: "无法导入：服务器返回 403，链接可能已过期或被重置", unsupported: "内容无法识别，请检查文件或节点链接", required: "请输入名称", warning: "上次更新失败，沿用之前的节点", broken: "链接已失效，请修改订阅地址", retry: "立即重试", empty: "还没有可用的订阅", login: "登录服务商", loading: "正在加载订阅…", nodes: (count: number) => `${count} 个节点`, recognized: (count: number) => `已识别 ${count} 个节点`, active: "使用中", expiry: "到期", local: "文件", names: ["Clash 配置", "备用订阅", "家里 NAS 配置"],
  mergeNote: "节点按地区合并", sort: "节点按延迟排序", sortNote: "延迟低的在前",
  devicesOnline: (online: number, limit: number) => `${online} / ${limit} 台设备在线`,
  refreshingRow: "刷新中…", updatingRow: "更新中…", waiting: "等待更新", noUpdate: "不需要更新", localFile: "本地文件",
  failed: "上次更新失败", expiredLink: "链接可能已过期", progress: (done: number, total: number) => `正在更新 ${done} / ${total}`,
  moreNodes: (count: number) => `还有 ${count} 个节点`, detailsRow: "订阅详情", usage: "本期流量", updatedAt: "更新于", updateNow: "立即更新",
  copyShort: "复制", editShort: "编辑", editOverride: "编辑覆写", editInfo: "编辑名称和地址", editInfoMenu: "编辑名称和地址…", notSet: "未设置",
  expires: "到期", source: "来源", nodesRow: "节点", poolNote: "方案里的策略组也能用它的节点", other: "其他",
  summary: (count: number, regions: string) => `${count} 个 · ${regions}`, listJoin: "、",
  providers: "服务商", subscriptions: "订阅", addSubscription: "添加订阅", scanImport: "扫码导入", importFile: "导入文件", signIn: "登录服务商",
  inUse: "正在使用", rules: "使用它的规则", search: "搜索这个订阅里的节点",
  from: (name: string) => `来自 ${name}`, addressRow: "地址", protocol: "协议", region: "地区", detected: "自动识别", latency: "延迟",
  tested: (minutes: number) => minutes < 1 ? "刚刚测过" : `${minutes} 分钟前测过`, untested: "还没测过", test: "测速", testing: "测速中…",
  almostFull: "用量快满了", expiresOn: (date: string) => `${date} 到期`, outside: "不加入节点池",
  groupsUsing: "用在这些策略组", editNode: "编辑节点", editNote: "只改本机；更新订阅后仍然保留", deleteNode: "删除节点",
};

const nodeCount = (count: number) => count === 1 ? "1 node" : `${count} nodes`;

const en: typeof zh = {
  available: "Link available", remaining: "Remaining",
  auto: "Automatic updates", interval: "Every 6 hours", pool: "Include in node pool",
  every: hours => hours === 1 ? "Every hour" : hours === 24 ? "Daily" : hours % 24 === 0 ? `Every ${hours / 24} days` : `Every ${hours} hours`,
  title: "Subscriptions & sources", provider: "Provider subscriptions", external: "External subscriptions", add: "Add", all: "Update all", update: "Update", updating: "Updating…", now: "Updated just now", more: "More actions",
  edit: "Edit details…", rename: "Rename", copy: "Copy subscription link", copied: "Subscription link copied", clipboard: "Clipboard unavailable", delete: "Delete", confirm: "Delete subscription?", remove: (name, count) => `Remove ${count} nodes from “${name}” on this device. An active connection will disconnect first.`,
  link: "Import from link", file: "Import file", text: "Import nodes", paste: "Paste from clipboard", url: "Subscription link", address: "Subscription address", name: "Name", optional: "Optional. Defaults to the subscription name", lines: "One share link per line", imported: "Imported nodes", import: "Import", importing: "Importing…", save: "Save", cancel: "Cancel", saved: "Subscription imported",
  hint: "The current configuration stays until the next update uses the new address.", formats: "Supports OpenWeir, Clash / mihomo, sing-box, Surge, V2Ray, Base64 and other common subscription formats", invalid: "Enter a valid subscription link", forbidden: "Import failed: 403. The link may have expired or changed.", unsupported: "Unrecognized file or node links", required: "Enter a name", warning: "The last update failed. Using the previous nodes", broken: "Link expired. Edit the subscription address.", retry: "Retry now", empty: "No subscriptions yet", login: "Sign in to a provider", loading: "Loading subscriptions…", nodes: nodeCount, recognized: count => `${nodeCount(count)} detected`, active: "In use", expiry: "Expires", local: "File", names: ["Clash configuration", "Backup", "Home NAS"],
  mergeNote: "Nodes merged by region", sort: "Sort Nodes by Latency", sortNote: "Lowest latency first",
  devicesOnline: (online, limit) => `${online} of ${limit} devices online`,
  refreshingRow: "Refreshing…", updatingRow: "Updating…", waiting: "Waiting to update", noUpdate: "No updates needed", localFile: "Local file",
  failed: "Last update failed", expiredLink: "The link may have expired", progress: (done, total) => `Updating ${done} of ${total}`,
  moreNodes: count => count === 1 ? "1 more node" : `${count} more nodes`, detailsRow: "Subscription Details", usage: "Usage", updatedAt: "Updated", updateNow: "Update Now",
  copyShort: "Copy", editShort: "Edit", editOverride: "Edit Override", editInfo: "Edit Name and Address", editInfoMenu: "Edit Name and Address…", notSet: "Not set",
  expires: "Expires", source: "Source", nodesRow: "Nodes", poolNote: "Your plans’ groups can use its nodes too", other: "Other",
  summary: (count, regions) => `${count} · ${regions}`, listJoin: ", ",
  providers: "Providers", subscriptions: "Subscriptions", addSubscription: "Add Subscription", scanImport: "Import from QR Code", importFile: "Import File", signIn: "Sign In to a Provider",
  inUse: "In use", rules: "Use Its Rules", search: "Search nodes in this subscription",
  from: name => `From ${name}`, addressRow: "Address", protocol: "Protocol", region: "Region", detected: "Auto-detected", latency: "Latency",
  tested: minutes => minutes < 1 ? "Tested just now" : `Tested ${minutes} min ago`, untested: "Not tested yet", test: "Test", testing: "Testing…",
  almostFull: "Almost used up", expiresOn: date => `Expires ${date}`, outside: "Not in node pool",
  groupsUsing: "Used in These Groups", editNode: "Edit Node", editNote: "Changes stay on this device and are kept when the subscription updates", deleteNode: "Delete Node",
};

export const subscriptionStrings = { zh, en };

export const hourChoices = (current?: number) => [...new Set([1, 6, 12, 24, ...(current && current > 0 ? [current] : [])])].sort((a, b) => a - b);

const phoneZh = {
  title: "订阅", count: (count: number) => `${count} 份外部订阅`, external: "订阅", add: "添加", scanLabel: "扫码添加",
  provider: "添加服务商…", link: "从链接导入…", file: "导入文件…", text: "导入节点…",
  linkTitle: "从链接导入", brokenTag: "不可用", linkPage: "订阅链接", combine: "同时使用多个订阅", combineNote: "同时启用多个订阅，节点按地区合并", combineOnNote: "点订阅启用或停用，至少保留一个", traffic: { total: "总量", expire: "到期" }, pasteNodes: "粘贴节点链接", manualNode: "添加节点", accountNote: "用量、设备与账号", use: "使用", expand: "展开", collapse: "收起", addTitle: "添加订阅", importAction: "导入", providerRow: "登录服务商", done: "完成", textTitle: "导入节点", more: (name: string) => `「${name}」的更多操作`,
  inUse: "已启用", fileTag: "文件", overrides: "覆写", global: "全局覆写", globalSet: "已设置", override: "编辑覆写…", overrideRow: "覆写", overridesPhone: "覆写在电脑上编辑，同步或从备份恢复后在这里照常生效。",
  usage: (usage: string, expires?: string) => expires ? `${usage} · 到期 ${expires}` : usage,
  updated: ["2 小时前更新", "昨天 22:10 更新", "12 月 1 日更新"], now: "刚刚更新", outside: "不加入节点池",
  edit: "编辑信息…", update: "立即更新", auto: "自动更新 · 每 6 小时", copy: "复制订阅链接", pool: "加入节点池", remove: "删除订阅",
  nodesRow: "节点", sourceRow: "来源", updatedRow: "更新时间", when: ["2 小时前", "昨天 22:10", "12 月 1 日"], whenNow: "刚刚", linkHeader: "订阅链接", autoRow: "自动更新", details: "名称与链接", poolNote: "加入节点池后，方案里的策略组也能用它的节点。", autoEvery: (hours: number) => `自动更新每 ${hours} 小时一次。`,
  deleteTitle: (name: string) => `删除订阅「${name}」？`, deleteAction: "删除订阅", cancel: "取消",
  deleteNote: (count: number) => `${count} 个节点会从本机移除；正在使用时会先断开。`,
  info: "信息", name: "名称", automatic: "自动更新", interval: "更新间隔",
  intervals: { "1h": "每 1 小时", "6h": "每 6 小时", "12h": "每 12 小时", "24h": "每天" },
  recognized: (name: string, nodes: number, remaining: number, expires: string) => `已识别：${name} · ${nodes} 个节点 · 剩余 ${remaining} GB · ${expires} 到期`,
  optionalShort: "可选",
  lines: "粘贴分享链接，一行一个", paste: "从剪贴板粘贴", pasteShort: "粘贴", clear: "清除", scan: "扫码", found: (count: number) => `已识别 ${count} 个节点`,
  saveAs: "保存为", imported: "导入的节点", staticNote: "导入的节点是一份不会自动更新的订阅，可以随时再往里添加", address: "订阅地址",
};

const phoneEn: typeof phoneZh = {
  title: "Subscriptions", count: count => count === 1 ? "1 external subscription" : `${count} external subscriptions`,
  external: "Subscriptions", add: "Add", scanLabel: "Scan to Add",
  provider: "Add Provider…", link: "Import from Link…", file: "Import File…", text: "Import Nodes…",
  linkTitle: "Import from Link", brokenTag: "Unavailable", linkPage: "Subscription Link", combine: "Use Several Subscriptions", combineNote: "Use several at once, nodes merged by region", combineOnNote: "Tap to switch on or off; one stays on", traffic: { total: "Total", expire: "Expires" }, pasteNodes: "Paste Node Links", manualNode: "Add a Node", accountNote: "Usage, devices and account", use: "Use", expand: "Show Nodes", collapse: "Hide Nodes", addTitle: "Add Subscription", importAction: "Import", providerRow: "Sign In to a Provider", done: "Done", textTitle: "Import Nodes", more: name => `More actions for “${name}”`,
  inUse: "Enabled", fileTag: "File", overrides: "Overrides", global: "Global Override", globalSet: "Set", override: "Edit Override…", overrideRow: "Override", overridesPhone: "Overrides are edited on a computer; synced or restored from a backup, they apply here too.",
  usage: (usage, expires) => expires ? `${usage} · Expires ${expires}` : usage,
  updated: ["Updated 2 hours ago", "Updated yesterday at 22:10", "Updated Dec 1"], now: "Updated just now", outside: "Not in node pool",
  edit: "Edit Details…", update: "Update Now", auto: "Auto-Update Every 6 Hours", copy: "Copy Subscription Link", pool: "Include in Node Pool", remove: "Delete Subscription",
  nodesRow: "Nodes", sourceRow: "Source", updatedRow: "Last Updated", when: ["2 hours ago", "Yesterday at 22:10", "Dec 1"], whenNow: "Just now", linkHeader: "Subscription Link", autoRow: "Auto-Update", details: "Name and Link", poolNote: "In the node pool, its nodes can also be used by your plans’ groups.", autoEvery: (hours: number) => `Updates automatically every ${hours} ${hours === 1 ? "hour" : "hours"}.`,
  deleteTitle: name => `Delete “${name}”?`, deleteAction: "Delete Subscription", cancel: "Cancel",
  deleteNote: count => `${count === 1 ? "Its node" : `Its ${count} nodes`} will be removed from this device. If it’s in use, you’ll be disconnected first.`,
  info: "Details", name: "Name", automatic: "Automatic Updates", interval: "Update Interval",
  intervals: { "1h": "Every Hour", "6h": "Every 6 Hours", "12h": "Every 12 Hours", "24h": "Daily" },
  recognized: (name, nodes, remaining, expires) => `Detected: ${name} · ${nodeCount(nodes)} · ${remaining} GB left · Expires ${expires}`,
  optionalShort: "Optional",
  lines: "Paste share links, one per line", paste: "Paste", pasteShort: "Paste", clear: "Clear", scan: "Scan QR Code", found: count => count === 1 ? "1 Node Detected" : `${count} Nodes Detected`,
  saveAs: "Save As", imported: "Imported Nodes", staticNote: "Imported nodes are kept as a subscription that doesn’t update automatically. You can add more at any time.", address: "URL",
};

export const phoneSubscriptionStrings = { zh: phoneZh, en: phoneEn };
