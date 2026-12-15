// The 规则 tab's data until the routing backend lands (v1: read-only, D24). 我的方案 is the bundled
// routing template (resources/routing, rendered by core/cmd/routingfixture); the subscription's is a
// sample of what a subscription ships, extracted into a plan (D189).

import { say } from "../strings/feedback";
import { templateGroups, templateRules, templateVersion, type TemplateGroup, type TemplateRule } from "./template.generated";

export { templateGroups, templateRules, templateVersion };

/** How the template's groups read in the app, [Chinese, English], by their name without the emoji. */
const groupNames: Record<string, readonly [string, string]> = {
  Proxy: ["节点选择", "Proxy"], Domestic: ["国内", "Domestic"], Others: ["其他", "Others"], AdBlock: ["广告拦截", "Ad Blocking"],
  "CN Mainland TV": ["国内影音", "China Mainland Media"], Streaming: ["国际流媒体", "Streaming"],
  "Apple Push": ["Apple 推送", "Apple Push"], "Apple Services": ["Apple 服务", "Apple Services"],
  "Google FCM": ["Google 推送", "Google FCM"], Crypto: ["加密货币", "Crypto"], "AI Suite": ["AI 服务", "AI Services"],
  Scholar: ["学术", "Scholar"], Speedtest: ["测速", "Speedtest"], miHoYo: ["米哈游", "miHoYo"], Auto: ["自动选择", "Auto"],
  DIRECT: ["直连", "Direct"], REJECT: ["拒绝", "Reject"],
};

/** How the template's rule sets read, where their name is not a service's own. */
const setNames: Record<string, readonly [string, string]> = {
  AdBlock: ["广告", "Ads"], Special: ["特殊", "Special"], PROXY: ["代理", "Proxy"], Domestic: ["国内", "Domestic"],
  "Domestic IPs": ["国内 IP 段", "Domestic IP ranges"], LAN: ["局域网", "Local network"], Crypto: ["加密货币", "Crypto"],
  Scholar: ["学术", "Scholar"], Speedtest: ["测速", "Speedtest"], "Google FCM": ["Google 推送", "Google FCM"],
  "AI Suite": ["AI 服务", "AI services"], miHoYo: ["米哈游", "miHoYo"],
};

const behaviors: Record<string, readonly [string, string]> = {
  domain: ["域名", "Domains"], ipcidr: ["IP 段", "IP ranges"], classical: ["混合", "Mixed"],
};

/** The name a group (or DIRECT / REJECT) shows. Read it in a binding: it follows the language. */
export function groupName(name: string) {
  const key = templateGroups.find(group => group.name === name)?.key ?? name;
  const pair = groupNames[key];
  return pair ? say(pair) : key;
}

/** The name a rule shows: its rule set's, a port's, a country's, or 其他流量 for MATCH. */
/** A condition's kind in words, for the rules that are not rule sets. */
const kindNames: Record<string, [string, string]> = {
  "DOMAIN": ["域名", "Domain"], "DOMAIN-SUFFIX": ["域名后缀", "Domain suffix"], "DOMAIN-KEYWORD": ["域名关键词", "Domain keyword"],
  "IP-CIDR": ["IP 段", "IP range"], "IP-CIDR6": ["IPv6 段", "IPv6 range"], "GEOIP": ["IP 归属地", "IP location"],
  "GEOSITE": ["网站分类", "Site category"], "PROCESS-NAME": ["进程", "Process"], "DST-PORT": ["目标端口", "Destination port"],
};

export function ruleName(rule: TemplateRule) {
  if (rule.kind === "MATCH") return say(["其他流量", "Everything else"]);
  if (rule.kind === "DST-PORT") return say([`目标端口 ${rule.value}`, `Destination port ${rule.value}`]);
  if (rule.kind === "GEOIP" && rule.value === "CN") return say(["中国大陆 IP", "China mainland IPs"]);
  // A rule of one's own is named by what it matches (api.example.com), its kind is the detail.
  if (rule.kind !== "RULE-SET") return rule.value;
  const [, base, suffix] = /^(.*?)( \((?:IP|classical)\))?$/.exec(rule.value) ?? [rule.value, rule.value, ""];
  const pair = setNames[base];
  return `${pair ? say(pair) : base}${suffix ?? ""}`;
}

/** What a rule matches, under its name. */
export function ruleDetail(rule: TemplateRule) {
  if (rule.kind === "MATCH") return say(["以上规则都不匹配时 · 固定在最后", "When no rule above matches · always last"]);
  const what = rule.kind === "RULE-SET" && rule.behavior ? `${say(["规则集", "Rule set"])} · ${say(behaviors[rule.behavior] ?? [rule.behavior, rule.behavior])}`
    : rule.kind === "DST-PORT" ? `DST-PORT ${rule.value}` : kindNames[rule.kind] ? say(kindNames[rule.kind]) : rule.kind;
  return rule.noResolve ? `${what} · ${say(["不解析域名", "no DNS lookup"])}` : what;
}

/** What a group picks by default: its first option, or every node. */
export function groupDefault(group: TemplateGroup) {
  if (group.type === "url-test") return say(["自动测速", "Fastest"]);
  return group.options.length ? groupName(group.options[0]) : say(["所有节点", "All nodes"]);
}

/** The template's base groups; the rest route one service or kind of traffic each. */
export const baseGroups = ["Proxy", "Domestic", "Others", "AdBlock", "Auto"];

// Hosts a few rule sets hold, for the host test until the routing backend answers it (it reads the
// rule sets themselves).
const samples: Record<string, string[]> = {
  AdBlock: ["doubleclick.net", "googlesyndication.com", "adservice."], Netflix: ["netflix.com", "nflxvideo.net"],
  YouTube: ["youtube.com", "youtu.be", "googlevideo.com"], Spotify: ["spotify.com"], Bilibili: ["bilibili.com"],
  Telegram: ["telegram.org", "t.me"], Discord: ["discord.com", "discord.gg"],
  "AI Suite": ["openai.com", "chatgpt.com", "anthropic.com", "claude.ai", "gemini.google.com"],
  Microsoft: ["microsoft.com", "office.com", "live.com"], PayPal: ["paypal.com"], Scholar: ["scholar.google.com"],
  Steam: ["steampowered.com", "steamcommunity.com"], TikTok: ["tiktok.com"], Apple: ["apple.com", "icloud.com", "mzstatic.com"],
  PROXY: ["google.com", "github.com", "x.com", "twitter.com", "wikipedia.org"],
  Domestic: [".cn", "qq.com", "baidu.com", "taobao.com", "jd.com", "weibo.com"], LAN: ["localhost", ".local", "192.168.", "10."],
};

/** The first rule of the plan a host meets, as the routing preview would answer. */
export function matchHost(host: string, rules: TemplateRule[] = templateRules): TemplateRule | null {
  const value = host.trim().toLowerCase();
  if (!value) return null;
  return rules.find(rule => {
    if (rule.kind === "RULE-SET") return (samples[rule.value] ?? []).some(pattern => value.includes(pattern));
    if (rule.kind === "DOMAIN-SUFFIX") return value === rule.value || value.endsWith(`.${rule.value}`);
    if (rule.kind === "DOMAIN") return value === rule.value;
    if (rule.kind === "DOMAIN-KEYWORD") return !!rule.value && value.includes(rule.value);
    return false;
  }) ?? rules[rules.length - 1];
}

/** What a sample subscription (Clash 配置) brings, as its plan has it once extracted (D189): its groups,
 * whose nodes are every node, and its rules as the configuration writes them. */
export const subscriptionGroups: TemplateGroup[] = [
  { name: "节点选择", key: "节点选择", type: "select", options: ["自动选择", "DIRECT"], nodes: true },
  { name: "自动选择", key: "自动选择", type: "url-test", options: [], nodes: true },
  { name: "流媒体", key: "流媒体", type: "select", options: ["节点选择", "自动选择"], nodes: true },
  { name: "AI 服务", key: "AI 服务", type: "select", options: ["节点选择"], nodes: true },
  { name: "全球直连", key: "全球直连", type: "select", options: ["DIRECT", "节点选择"], nodes: false },
];
export const subscriptionRules = [
  ["DOMAIN-SUFFIX,openai.com", "AI 服务"], ["GEOSITE,youtube", "流媒体"], ["GEOSITE,telegram", "节点选择"],
  ["GEOIP,telegram,no-resolve", "节点选择"], ["GEOSITE,category-ads-all", "REJECT"], ["GEOSITE,cn", "全球直连"],
  ["GEOIP,CN", "全球直连"], ["MATCH", "节点选择"],
] as const;
