import type { Node } from "../fixtures/home";

export const delayOf = (node: Node) => typeof node.latency === "number" && node.latency > 0 ? node.latency : Infinity;

export const quickest = (members: readonly Node[]) =>
  members.reduce<Node | undefined>((found, item) => delayOf(item) < (found ? delayOf(found) : Infinity) ? item : found, undefined);

export const byDelay = (members: readonly Node[]) => members.filter(item => delayOf(item) < Infinity).sort((a, b) => delayOf(a) - delayOf(b));

export function bestDelay(members: readonly Node[]): number | null | undefined {
  const fastest = quickest(members);
  if (fastest) return delayOf(fastest);
  return members.length > 0 && members.every(item => item.latency === null) ? null : undefined;
}
