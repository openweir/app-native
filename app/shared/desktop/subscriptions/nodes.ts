import { signal } from "nsh";
import type { Node } from "../../fixtures/home";
import { initialValues, protocolOf, type Values } from "../../protocols";
import { subscriptionStore } from "../../state/subscriptions";
import type { Interval } from "./strings";

export interface NodeSettings { name: string; protocol: string; server: string; port: string; values: Values }

const known: Record<string, { id: string; values: Values }> = {
  "Hysteria2": { id: "hysteria2", values: { password: "example-password" } },
  "Trojan": { id: "trojan", values: { password: "example-password", network: "tcp" } },
  "VLESS Reality": { id: "vless", values: { uuid: "6f1c2d3e-8a4b-4c5d-9e6f-1a2b3c4d5e6f", flow: "xtls-rprx-vision", tls: true, reality: true,
    "reality-opts.public-key": "Z84J2IelR9ch3k8VtlVhhs5ycBUlXA7wHBWcBrjqnAw", "reality-opts.short-id": "6ba85179e30d4fc2", "client-fingerprint": "chrome" } },
};

export function subscribed(node: Node): NodeSettings {
  const host = `${node.region.code.toLowerCase()}-${node.name.split(" ")[1] ?? "01"}.example.net`;
  const kind = known[node.protocol] ?? { id: "ss", values: {} };
  const protocol = protocolOf(kind.id);
  const values = { ...initialValues(protocol), ...kind.values };
  for (const key of ["sni", "servername"]) if (key in values) values[key] = host;
  return { name: node.name, protocol: protocol.id, server: host, port: protocol.id === "hysteria2" ? "8443" : "443", values };
}

const edits = signal(new Map<Node, NodeSettings>());
export const settingsOf = (node: Node) => edits().get(node) ?? subscribed(node);
export const isEdited = (node: Node) => edits().has(node);
export const nodeTitle = (node: Node) => settingsOf(node).name;
export const protocolText = (settings: NodeSettings) => `${protocolOf(settings.protocol).label}${settings.values.reality === true ? " Reality" : ""}`;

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
export function addNode(node: Node, value: NodeSettings, subscriptionName: string) {
  edits.update(map => new Map(map).set(node, value));
  return subscriptionStore.addManualNode(node, subscriptionName, value);
}

const intervals = signal<Record<string, Interval>>({});
export const intervalOf = (id: string): Interval => intervals()[id] ?? "6h";
export const chooseInterval = (id: string, interval: Interval) => intervals.update(all => ({ ...all, [id]: interval }));
