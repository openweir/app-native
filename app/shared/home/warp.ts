import { groupName } from "../fixtures/rules";
import { business, errorText } from "../live";
import { mainVia, networkStore } from "../state/networks";
import { planStore, type Group } from "../state/plans";
import { profileView } from "../state/subscriptions";
import { bilingual } from "../strings/feedback";
import { zh } from "../zh";
import type { Region } from "../fixtures/home";
import { businessHome, OTHER_REGION, type LiveGroup } from "./business";
import { nodeLabel } from "./label";

const t = bilingual({
  zh: {
    registering: "正在注册…", onConnect: "连接后经所选的策略组注册一个免费账户。", unsupported: "这台设备暂时不能注册 WARP。",
    failed: (why: string) => `注册未成功：${why}。下次连接时再试。`, kept: (why: string) => `重新注册未成功：${why}。仍在用原来的账户。`,
    otherRegions: "其他地区", checking: "正在检测…", connectFirst: "连接后才能检测", noUsers: "在策略组或全局模式里选 WARP 后显示在这里",
  },
  en: {
    registering: "Registering…", onConnect: "A free account is registered through the chosen group once connected.", unsupported: "This device can't register WARP yet.",
    failed: (why: string) => `Registration didn't go through: ${why}. It's tried again on the next connection.`,
    kept: (why: string) => `Registering again didn't go through: ${why}. The account you had stays in use.`,
    otherRegions: "Other regions", checking: "Checking…", connectFirst: "Can be checked once connected", noUsers: "Shown here once a policy group or global mode uses WARP",
  },
});

const builtins: Record<string, string> = { proxy: "Proxy", auto: "Auto" };
const label = (name: string) => groupName(builtins[name] ?? name);
const viaOf = (group: Group) => {
  // A built-in group kept without a key goes by its id; with one, that spelling is another group's.
  const name = group.settings?.key === undefined ? builtins[group.key] ?? group.key : group.key;
  return name === "Proxy" ? mainVia : name === "Auto" ? name : group.name;
};
const takesAny = ({ nodes, options, members = {} }: Group) => nodes || !!options.length || !!members.name
  || [members.nodes, members.regions, members.sources].some(list => list?.length);
let regionsSeen = { pool: "", regions: [] as Region[] };
/** Direct mode lists no groups: it has the regions the subscriptions in use had last, and the one chosen. */
function regionsWithNodes() {
  const now = businessHome().regions();
  const pool = profileView().rows.filter(row => row.inPool).map(row => row.id).join();
  if (now.length || businessHome().mode() !== "direct" || pool !== regionsSeen.pool) regionsSeen = { pool, regions: now };
  const { regions } = regionsSeen, chosen = networkStore.warp().via.match(/^region:(.+)$/)?.[1];
  return now.length || !chosen || regions.some(region => region.code === chosen) ? regions : [...regions, businessHome().regionOf(chosen)];
}
const planInUse = () => planStore.plans().find(plan => plan.id === planStore.current()) ?? planStore.plan();

/** What WARP can connect through: the plan's groups, then the regions; Auto is one whether or not the plan names it. */
export function warpVias() {
  const list = planInUse().groups.filter(takesAny).map(group => ({ id: viaOf(group), label: label(group.name) }));
  if (!list.some(item => item.id === "Auto")) list.unshift({ id: "Auto", label: label("Auto") });
  const named = new Set(list.map(item => item.label));
  return [...list, ...regionsWithNodes().map(({ code, name }) => {
    const place = code === OTHER_REGION ? t.otherRegions : name;
    return { id: `region:${code}`, label: named.has(place) ? `${place} (${code})` : place };
  })];
}

/** What WARP connects through now: the group chosen, or Auto while the plan in use lacks it. */
export function warpVia() {
  const vias = warpVias(), { via } = networkStore.warp();
  return vias.find(item => item.id === via) ?? vias.find(item => item.id === "Auto")!;
}

export const warpDetail = (available: boolean) => available ? zh.warpThrough(warpVia().label) : zh.warpLoop;
export const findsWarp = (group: LiveGroup | undefined, text: string) =>
  !!group?.warp && (!text || nodeLabel(group.warp.node.name).toLowerCase().includes(text));

/** The groups whose traffic leaves through WARP now, straight or through another group. */
export function warpUsers() {
  const live = businessHome();
  if (!business() || live.mode() === "direct") return [];
  const name = live.groups().find(group => group.warp)?.warp?.node.name;
  if (!name) return [];
  const groups = live.mode() === "global" ? live.groups().filter(group => group.name === "GLOBAL") : live.listedGroups().filter(group => group.name !== "GLOBAL");
  return groups.filter(group => group.node?.name === name)
    .map(group => ({ name: group.name, label: group.name === "GLOBAL" ? zh.modes.global : nodeLabel(label(group.name)) }));
}

export const noWarpUsers = () => t.noUsers;

/** Registering and checking need the tunnel; the sample data has none to wait for. */
export const warpReachable = () => networkStore.warp().enabled && (!business() || networkStore.online());
export const warpCheckable = () => warpReachable() && !!networkStore.warp().registered && !networkStore.registering() && !networkStore.check().busy;
export const warpFailed = () => networkStore.warp().enabled && !!networkStore.failure("warp");

/** What there is to say about the registration besides the account held. */
export function warpRegistration(): string | undefined {
  const { enabled, registered } = networkStore.warp();
  if (!enabled || !business()) return undefined;
  if (networkStore.registering()) return t.registering;
  const failure = networkStore.failure("warp");
  if (failure === "unsupported_method") return t.unsupported;
  if (failure) return (registered ? t.kept : t.failed)(errorText(failure));
  return registered ? undefined : t.onConnect;
}

/** Where WARP left at the last check, or why it can't be told. */
export function warpCheck(): { note?: string; latency?: number } {
  const { busy, result, error } = networkStore.check();
  if (busy) return { note: t.checking };
  if (error) return { note: errorText(error) };
  if (!result) return { note: warpReachable() ? undefined : t.connectFirst };
  const region = result.country ? businessHome().regionOf(result.country).name : "";
  return { note: [result.ip, [region, result.city === region ? "" : result.city].filter(Boolean).join(" ")].filter(Boolean).join(" · "),
    latency: result.delayMs ?? undefined };
}
