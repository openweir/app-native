import { locale, signal } from "nsh";
import type { createFeedback } from "../ui/Feedback";
import type { TileColor } from "../ui/Tile";
import { nodes } from "./fixtures/home";
import { groupName } from "./fixtures/rules";
import { nodeLabel } from "./home/label";
import { isAutomatic, kindName } from "./home/layout";
import type { HomeState } from "./state";
import { planStore, type Group, type Plan, type Rule } from "./state/plans";
import { ruleSetSize } from "./state/ruleSets";
import { bilingual, say } from "./strings/feedback";

export interface TileLook { path: string; tint: TileColor }

const paths = {
  layers: "M12 3l9 5-9 5-9-5z M3 12.5l9 5 9-5 M3 17l9 5 9-5",
  at: "M15.5 12a3.5 3.5 0 1 1-7 0a3.5 3.5 0 0 1 7 0z M15.5 8.5v4.75a2.25 2.25 0 0 0 4.5 0V12a8 8 0 1 0-3.2 6.4",
  globe: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18 M3 12h18 M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9 M12 3c-2.5 2.7-3.8 5.7-3.8 9s1.3 6.3 3.8 9",
  port: "M4 5h16v6H4z M4 13h16v6H4z M8 8h.01 M8 16h.01",
  apps: "M5 5h4v4H5z M15 5h4v4h-4z M5 15h4v4H5z M15 15h4v4h-4z",
  lock: "M6 11h12v9H6z M8 11V8a4 4 0 0 1 8 0v3",
  search: "M11 18a7 7 0 1 0 0-14a7 7 0 0 0 0 14z M20 20l-4-4",
  plus: "M12 5v14 M5 12h14",
  shield: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  list: "M8 6h12 M8 12h12 M8 18h12 M4 6h.01 M4 12h.01 M4 18h.01",
  pencil: "M4 20h4L19 9l-4-4L4 16z M13 7l4 4",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6",
  gauge: "M12 14l4-4 M3.5 17a9 9 0 1 1 17 0",
  direct: "M4 12h14 M13 6l6 6-6 6",
  reject: "M6 6l12 12 M18 6L6 18",
  copy: "M9 9h11v11H9z M5 15H4V4h11v1",
  down: "M6 9l6 6 6-6",
  right: "M9 6l6 6-6 6",
  sliders: "M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 5v4 M9 15v4",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  routes: "M6 4v6a4 4 0 0 0 4 4h8 M14 10l4 4-4 4 M6 20v-3",
};
export const lookPaths = paths;

/** The icons a plan of the user's can have; the default plan and a subscription's keep their own. */
export const planIcons: Record<string, TileLook> = {
  pin: { path: "M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z M12 12.5a2.5 2.5 0 1 0 0-5a2.5 2.5 0 0 0 0 5z", tint: "tile-red" },
  briefcase: { path: "M4 8h16v11H4z M9 8V5.5h6V8 M4 13h16", tint: "tile-blue" },
  house: { path: "M4 11.5L12 4l8 7.5 M6 10v10h12V10 M10 20v-5.5h4V20", tint: "tile-orange" },
  plane: { path: "M21 3L3 10.5l7 2.5 2.5 7z M10 13l11-10", tint: "tile-cyan" },
  game: { path: "M7.5 8.5h9a4.5 4.5 0 0 1 4.4 5.4l-.4 1.9a2.6 2.6 0 0 1-4.5 1.2L14 15h-4l-2 2a2.6 2.6 0 0 1-4.5-1.2l-.4-1.9a4.5 4.5 0 0 1 4.4-5.4z M8 11v3 M6.5 12.5h3 M15.5 12h.01 M17.5 13.5h.01", tint: "tile-purple" },
  film: { path: "M4 5h16v14H4z M10 9l5 3-5 3z", tint: "tile-pink" },
  book: { path: "M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5z M5 20.5A2.5 2.5 0 0 0 7.5 23H19v-5", tint: "tile-green" },
  globe: { path: paths.globe, tint: "tile-indigo" },
};
export const planIconIds = Object.keys(planIcons);

export function planLook(plan: Pick<Plan, "builtin" | "readOnly" | "icon"> | undefined): TileLook {
  if (!plan || plan.builtin) return { path: paths.shield, tint: "tile-indigo" };
  if (plan.readOnly) return { path: paths.link, tint: "tile-blue" };
  return (plan.icon && planIcons[plan.icon]) || { path: paths.list, tint: "tile-gray" };
}

/** The icon a new plan suggests: the first one no other plan has. */
export function freeIcon(plans: Plan[]) {
  return planIconIds.find(id => !plans.some(plan => plan.icon === id)) ?? planIconIds[0];
}

export function kindLook(rule: Rule): TileLook {
  switch (rule.kind) {
    case "RULE-SET": return { path: paths.layers, tint: "tile-purple" };
    case "DOMAIN": case "DOMAIN-SUFFIX": case "DOMAIN-KEYWORD": return { path: paths.at, tint: "tile-blue" };
    case "GEOIP": case "GEOSITE": case "IP-CIDR": case "IP-CIDR6": return { path: paths.globe, tint: "tile-blue" };
    case "PROCESS-NAME": return { path: paths.apps, tint: "tile-gray" };
    case "MATCH": return { path: paths.lock, tint: "tile-gray" };
    default: return { path: paths.port, tint: "tile-gray" };
  }
}

const grouped = (count: number) => new Intl.NumberFormat(locale()).format(count);

const t = bilingual({
  zh: {
    kinds: { "RULE-SET": "规则集", "DOMAIN-SUFFIX": "域名后缀", DOMAIN: "完整域名", "DOMAIN-KEYWORD": "域名关键词", "IP-CIDR": "IP 段", "IP-CIDR6": "IPv6 段",
      GEOIP: "国家或地区 IP", GEOSITE: "网站分类", "DST-PORT": "目标端口", "PROCESS-NAME": "进程名" } as Record<string, string>,
    port: "端口", everything: "以上规则都不匹配时", size: (count: number) => `${grouped(count)} 条`,
    templateChecking: "正在检查分流模板的更新…", templateLatest: "分流模板已是最新。", templateUpdated: (date: string) => `分流模板已更新到 ${date}。`, templateFailed: "暂时无法检查，请稍后再试。",
    iconNames: { pin: "定位针", briefcase: "公文包", house: "房子", plane: "飞机", game: "手柄", film: "影片", book: "书", globe: "地球" } as Record<string, string>,
  },
  en: {
    kinds: { "RULE-SET": "Rule Set", "DOMAIN-SUFFIX": "Domain Suffix", DOMAIN: "Domain", "DOMAIN-KEYWORD": "Domain Keyword", "IP-CIDR": "IP Range", "IP-CIDR6": "IPv6 Range",
      GEOIP: "Country IPs", GEOSITE: "Site Category", "DST-PORT": "Destination Port", "PROCESS-NAME": "Process Name" } as Record<string, string>,
    port: "Port", everything: "When no rule above matches", size: (count: number) => count === 1 ? "1 rule" : `${grouped(count)} rules`,
    templateChecking: "Checking for a newer routing template…", templateLatest: "The routing template is up to date.", templateUpdated: (date: string) => `The routing template was updated to ${date}.`, templateFailed: "Couldn’t check right now. Try again later.",
    iconNames: { pin: "Pin", briefcase: "Briefcase", house: "House", plane: "Plane", game: "Game Controller", film: "Film", book: "Book", globe: "Globe" } as Record<string, string>,
  },
});

export const kindText = (kind: string) => t.kinds[kind] ?? kind;
export const iconName = (id: string) => t.iconNames[id] ?? id;

/** The second line of a rule in a list: how many rules a rule set holds, else what kind of rule it is. */
export function ruleSummary(rule: Rule) {
  if (rule.kind === "MATCH") return t.everything;
  if (rule.kind === "DST-PORT") return t.port;
  if (rule.kind === "GEOIP") return `GEOIP ${rule.value}`;
  const size = rule.kind === "RULE-SET" ? ruleSetSize(rule.value) : undefined;
  return size === undefined ? kindText(rule.kind) : t.size(size);
}

/** Checks for a newer routing template and says how it went in a notice. */
export async function checkTemplate(feedback: ReturnType<typeof createFeedback>) {
  const store = planStore;
  if (store.templateCheck() === "checking") return;
  feedback.show({ message: t.templateChecking, busy: true });
  await store.checkTemplate();
  const result = store.templateCheck();
  feedback.show(result === "failed" ? { message: t.templateFailed, error: true }
    : { message: result === "updated" ? t.templateUpdated(store.templateDate()) : t.templateLatest });
}

/** The home screen state the rules pages read live groups from; each shell sets it once. */
export const routingHome = signal<HomeState | null>(null);

/** The kernel's kind of a plan group of each type. */
export const groupKinds: Record<string, string> = { select: "Selector", "url-test": "URLTest", fallback: "Fallback", "load-balance": "LoadBalance" };
const exits = new Set(["DIRECT", "REJECT"]);

export function groupIcon(name: string, kind?: string) {
  if (name === "DIRECT") return paths.direct;
  if (name === "REJECT") return paths.reject;
  return isAutomatic(kind) ? paths.gauge : paths.list;
}

/** How a target shows in lists: its kind and what it uses now, and the latency of the node that carries its traffic. */
export function groupUse(name: string): { kind?: string; detail: string; latency?: number | null } {
  if (exits.has(name)) return { detail: name };
  const home = routingHome();
  const live = home?.groups().find(group => group.name === name);
  if (live) {
    const kind = kindName(live.kind);
    return { kind: live.kind, detail: [kind ? say(kind) : live.kind, nodeLabel(live.now)].filter(Boolean).join(" · "), latency: live.node?.latency };
  }
  const group = planStore.plan().groups.find(item => item.name === name);
  if (!group) return { detail: name };
  const kind = groupKinds[group.type] ?? group.type;
  const word = kindName(kind) ? say(kindName(kind)!) : kind;
  if (home?.isLive() !== false) return { kind, detail: word };
  const leaf = sampleLeaf(group, 0);
  return { kind, detail: `${word} · ${leaf.name}`, latency: leaf.latency };
}

function sampleLeaf(group: Group, depth: number): { name: string; latency?: number | null } {
  if (group.type !== "select") {
    const fastest = [...nodes].sort((a, b) => (a.latency ?? Infinity) - (b.latency ?? Infinity))[0];
    return { name: nodeLabel(fastest.name), latency: fastest.latency };
  }
  const first = group.options[0];
  if (group.key === "Proxy" || !first) {
    const now = routingHome()?.node() ?? nodes[1];
    return { name: nodeLabel(now.name), latency: now.latency };
  }
  if (exits.has(first)) return { name: groupName(first) };
  const next = planStore.plan().groups.find(item => item.name === first);
  return next && depth < 4 ? sampleLeaf(next, depth + 1) : { name: groupName(first) };
}
