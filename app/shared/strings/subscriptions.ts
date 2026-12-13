const zh = {
  available: "链接可用", remaining: "剩余",
  auto: "自动更新", interval: "每 6 小时", pool: "加入节点池", excluded: "不加入节点池", static: "导入的节点不会自动更新",
  title: "订阅与来源", provider: "服务商订阅", external: "外部订阅", add: "添加", all: "全部更新", update: "更新", updating: "正在更新…", now: "刚刚更新", more: "更多操作",
  edit: "编辑信息…", editing: "编辑订阅信息", rename: "重命名", copy: "复制订阅链接", copied: "已复制订阅链接", clipboard: "无法访问剪贴板", delete: "删除", confirm: "删除订阅？",
  remove: (name: string, count: number) => `「${name}」的 ${count} 个节点会从本机移除；正在使用时会先断开。`,
  link: "从链接导入", file: "导入文件", text: "导入节点", qr: "扫码", paste: "从剪贴板粘贴", url: "订阅链接", address: "订阅地址", name: "名称", optional: "可选，默认用订阅里的名称", lines: "分享链接，一行一个", imported: "导入的节点", import: "导入", importing: "正在导入…", deep: "确认导入订阅？", save: "保存", cancel: "取消", saved: "已导入订阅",
  hint: "修改地址后保留现有配置，下次更新使用新地址。", formats: "支持 Clash、sing-box 与通用 Base64 订阅", invalid: "请输入有效的订阅链接", forbidden: "无法导入：服务器返回 403，链接可能已过期或被重置", unsupported: "内容无法识别，请检查文件或节点链接", required: "请输入名称", warning: "更新失败：HTTP 503，沿用上次的节点", broken: "链接已失效，请修改订阅地址", retry: "立即重试", empty: "还没有可用的订阅", login: "登录服务商", loading: "正在加载订阅…", nodes: (count: number) => `${count} 个节点`, recognized: (count: number) => `已识别 ${count} 个节点`, active: "使用中", expiry: "到期", local: "文件", names: ["Clash 配置", "备用订阅", "家里 NAS 配置"], times: ["2 小时前更新", "昨天 22:10 更新", "12 月 1 日导入"],
};

const en: typeof zh = {
  available: "Link available", remaining: "Remaining",
  auto: "Automatic updates", interval: "Every 6 hours", pool: "Include in node pool", excluded: "Outside node pool", static: "Imported nodes do not update automatically",
  title: "Subscriptions & sources", provider: "Provider subscriptions", external: "External subscriptions", add: "Add", all: "Update all", update: "Update", updating: "Updating…", now: "Updated just now", more: "More actions",
  edit: "Edit details…", editing: "Edit subscription", rename: "Rename", copy: "Copy subscription link", copied: "Subscription link copied", clipboard: "Clipboard unavailable", delete: "Delete", confirm: "Delete subscription?", remove: (name, count) => `Remove ${count} nodes from “${name}” on this device. An active connection will disconnect first.`,
  link: "Import from link", file: "Import file", text: "Import nodes", qr: "Scan QR code", paste: "Paste from clipboard", url: "Subscription link", address: "Subscription address", name: "Name", optional: "Optional. Defaults to the subscription name", lines: "One share link per line", imported: "Imported nodes", import: "Import", importing: "Importing…", deep: "Import subscription?", save: "Save", cancel: "Cancel", saved: "Subscription imported",
  hint: "The current configuration stays until the next update uses the new address.", formats: "Supports Clash, sing-box and Base64 subscriptions", invalid: "Enter a valid subscription link", forbidden: "Import failed: 403. The link may have expired or changed.", unsupported: "Unrecognized file or node links", required: "Enter a name", warning: "Update failed: HTTP 503. Using previous nodes", broken: "Link expired. Edit the subscription address.", retry: "Retry now", empty: "No subscriptions yet", login: "Sign in to a provider", loading: "Loading subscriptions…", nodes: count => `${count} nodes`, recognized: count => `${count} nodes detected`, active: "In use", expiry: "Expires", local: "File", names: ["Clash configuration", "Backup", "Home NAS"], times: ["Updated 2 hours ago", "Updated yesterday 22:10", "Imported Dec 1"],
};

export const subscriptionStrings = { zh, en };
