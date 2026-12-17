import { automatic, OTHER_REGION, type LiveGroup, type LiveRegion } from "./business";

const exit = new Set(["DIRECT", "REJECT"]);

export interface GroupLayout {
  members: string[];
  regions: LiveRegion[];
  exits: string[];
}

export const lone = (row: LiveRegion) => row.nodes.length === 1;

export function groupLayout(group: LiveGroup | undefined, lead: string | null): GroupLayout {
  const members = (group?.others ?? []).filter(name => !exit.has(name));
  const exits = (group?.others ?? []).filter(name => exit.has(name));
  const rows = group?.regions ?? [];
  const ordered = [...rows.filter(row => row.region.code !== OTHER_REGION), ...rows.filter(row => row.region.code === OTHER_REGION)];
  const first = ordered.findIndex(row => row.region.code === lead && row.region.code !== OTHER_REGION);
  const regions = first > 0 ? [ordered[first], ...ordered.slice(0, first), ...ordered.slice(first + 1)] : ordered;
  return { members, regions, exits };
}

export function leadRegion(group: LiveGroup | undefined, chosen: (row: LiveRegion) => boolean): string | null {
  const row = group?.regions.find(item => chosen(item) || item.own && item.nodes.some(node => node.name === group.now));
  return row?.region.code ?? null;
}

const kindNames: Record<string, readonly [string, string]> = {
  Selector: ["手选", "Manual"], URLTest: ["自动", "Auto"], Fallback: ["故障转移", "Fallback"], LoadBalance: ["负载均衡", "Load Balance"],
  Relay: ["链式代理", "Relay"],
};
export const kindName = (kind: string) => kindNames[kind] ?? null;
export const isAutomatic = (kind: string | undefined) => automatic.has(kind ?? "");
