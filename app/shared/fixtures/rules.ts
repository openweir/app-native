// Sample rules for the 规则 tab until the routing backend lands (v1: read-only, D24).

export type PlanRule = { name: string; matcher: string; target: string; patterns: string[] };
export type PlanGroup = { name: string; kind: string; detail: string; section: "builtin" | "regions" | "custom"; tint: "warning" | "success" | "info" | "destructive"; warning?: string };

/** 我的方案: the default plan, top to bottom; 其他流量 is fixed last. */
export const planRules: PlanRule[] = [
  { name: "广告", matcher: "GEOSITE category-ads-all", target: "拒绝", patterns: ["ads.", "doubleclick", "adservice"] },
  { name: "私有网络", matcher: "GEOSITE private · GEOIP private", target: "直连", patterns: ["localhost", ".local", "192.168.", "10."] },
  { name: "Apple 服务", matcher: "GEOSITE apple", target: "直连", patterns: ["apple.com", "icloud.com", "mzstatic.com"] },
  { name: "OpenAI", matcher: "GEOSITE openai", target: "美国", patterns: ["openai.com", "chatgpt.com", "oaistatic.com"] },
  { name: "Google 学术", matcher: "DOMAIN-SUFFIX scholar.google.com", target: "美国", patterns: ["scholar.google.com"] },
  { name: "YouTube", matcher: "GEOSITE youtube", target: "流媒体", patterns: ["youtube.com", "youtu.be", "googlevideo.com"] },
  { name: "国内网站", matcher: "GEOSITE cn · GEOIP cn", target: "直连", patterns: [".cn", "qq.com", "baidu.com", "taobao.com"] },
];
export const fallbackTarget = "节点选择";

export const planGroups: PlanGroup[] = [
  { name: "节点选择", kind: "手动选择", detail: "自动选择、5 个地区组、直连", section: "builtin", tint: "warning" },
  { name: "自动选择", kind: "自动选择", detail: "27 个节点", section: "builtin", tint: "success" },
  { name: "地区组", kind: "按节点名称自动生成", detail: "5 个，台湾已隐藏", section: "regions", tint: "info" },
  { name: "流媒体", kind: "手动选择", detail: "15 个节点", section: "custom", tint: "warning" },
  { name: "AI 服务", kind: "故障转移", detail: "6 个节点", section: "custom", tint: "destructive", warning: "1 个筛选的节点已失效" },
];

/** 订阅自带: what the subscription ships, as written. */
export const subscriptionGroups = [
  { name: "节点选择", kind: "Selector", members: 12 },
  { name: "自动选择", kind: "URLTest", members: 24 },
  { name: "流媒体", kind: "Selector", members: 6 },
  { name: "AI 服务", kind: "Selector", members: 4 },
  { name: "全球直连", kind: "Selector", members: 2 },
];
export const subscriptionRules = [
  ["DOMAIN-SUFFIX,openai.com", "AI 服务"], ["GEOSITE,youtube", "流媒体"], ["GEOSITE,telegram", "节点选择"],
  ["GEOIP,telegram,no-resolve", "节点选择"], ["GEOSITE,category-ads-all", "REJECT"], ["GEOSITE,cn", "全球直连"],
  ["GEOIP,CN", "全球直连"], ["MATCH", "节点选择"],
] as const;
export const subscriptionRuleCount = 412;

/** The first rule of the plan a host meets, as the routing preview would answer. */
export function matchHost(host: string) {
  const value = host.trim().toLowerCase();
  if (!value) return null;
  const rule = planRules.find(item => item.patterns.some(pattern => value.includes(pattern)));
  return rule ? { rule: rule.name, target: rule.target } : { rule: "其他流量", target: fallbackTarget };
}
