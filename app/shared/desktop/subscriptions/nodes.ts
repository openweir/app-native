import { signal } from "nsh";
import type { Node } from "../../fixtures/home";
import { initialValues, protocolOf, type Values } from "../../protocols";
import { subscriptionStore } from "../../state/subscriptions";
import type { Interval } from "./strings";

// What the desktop's 订阅 pages keep beside the stores (D38, D41, D53): a node's settings as its form edits
// them, with the changes made on this device over the subscription's (they outlast its updates), and each
// subscription's update interval. Until the business layer reads a node's config from its subscription, the
// settings are derived from the node, as the phone's node form derives them (home/MobileNodes.tsx).

/** What a node's form edits: its name, protocol, address and the protocol's own fields. */
export interface NodeSettings { name: string; protocol: string; server: string; port: string; values: Values }

const known: Record<string, { id: string; values: Values }> = {
  "Hysteria2": { id: "hysteria2", values: { password: "example-password" } },
  "Trojan": { id: "trojan", values: { password: "example-password", network: "tcp" } },
  "VLESS Reality": { id: "vless", values: { uuid: "6f1c2d3e-8a4b-4c5d-9e6f-1a2b3c4d5e6f", flow: "xtls-rprx-vision", tls: true, reality: true,
    "reality-opts.public-key": "Z84J2IelR9ch3k8VtlVhhs5ycBUlXA7wHBWcBrjqnAw", "reality-opts.short-id": "6ba85179e30d4fc2", "client-fingerprint": "chrome" } },
};

/** A node's settings as its subscription gives them. */
export function subscribed(node: Node): NodeSettings {
  const host = `${node.region.code.toLowerCase()}-${node.name.split(" ")[1] ?? "01"}.example.net`;
  const kind = known[node.protocol] ?? { id: "ss", values: {} };
  const protocol = protocolOf(kind.id);
  const values = { ...initialValues(protocol), ...kind.values };
  for (const key of ["sni", "servername"]) if (key in values) values[key] = host;
  return { name: node.name, protocol: protocol.id, server: host, port: protocol.id === "hysteria2" ? "8443" : "443", values };
}

/** The changes made on this device, by node. */
const edits = signal(new Map<Node, NodeSettings>());
export const settingsOf = (node: Node) => edits().get(node) ?? subscribed(node);
export const isEdited = (node: Node) => edits().has(node);
/** The node's name as shown: the subscription's, or the one given it here. */
export const nodeTitle = (node: Node) => settingsOf(node).name;
/** A protocol as a node's row says it (VLESS Reality, Shadowsocks). */
export const protocolText = (settings: NodeSettings) => `${protocolOf(settings.protocol).label}${settings.values.reality === true ? " Reality" : ""}`;

/** Keeps `value` for `node` (dropping the edit when it is the subscription's own again). */
export function saveNode(node: Node, value: NodeSettings) {
  edits.update(map => {
    const next = new Map(map);
    if (JSON.stringify(value) === JSON.stringify(subscribed(node))) next.delete(node); else next.set(node, value);
    return next;
  });
}
export function restoreNode(node: Node) {
  edits.update(map => { const next = new Map(map); next.delete(node); return next; });
}
/** A node added by hand (D53), into the 手动添加的节点 subscription. */
export function addNode(node: Node, value: NodeSettings, subscriptionName: string) {
  edits.update(map => new Map(map).set(node, value));
  return subscriptionStore.addManualNode(node, subscriptionName, value);
}

/** How often each link subscription updates itself (D71 sets the default; a subscription may choose its own). */
const intervals = signal<Record<string, Interval>>({});
export const intervalOf = (id: string): Interval => intervals()[id] ?? "6h";
export const chooseInterval = (id: string, interval: Interval) => intervals.update(all => ({ ...all, [id]: interval }));
