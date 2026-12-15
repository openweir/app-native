import { expect, test } from "nsh/test";
import { documentOf, initialValues, protocolOf, protocols, settingsFromDocument, settled, type NodeSettings } from "../shared/protocols";

type Proxy = Record<string, unknown>;
const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted)
  : value && typeof value === "object" ? Object.fromEntries(Object.entries(value as Proxy).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, sorted(item)]))
  : value;
const same = (a: unknown, b: unknown) => expect(JSON.stringify(sorted(a))).toBe(JSON.stringify(sorted(b)));
const load = (proxy: Proxy) => settingsFromDocument(JSON.stringify(proxy));
const save = (settings: NodeSettings) => JSON.parse(documentOf(settings)) as Proxy;
const change = (settings: NodeSettings, values: NodeSettings["values"]) =>
  ({ ...settings, values: settled(protocolOf(settings.protocol), settings.values, { ...settings.values, ...values }) });

test("a saved node keeps the keys the form does not know, and an edit changes only what changed", () => {
  const node = { name: "东京 01", type: "trojan", server: "jp.example.net", port: 443, password: "p", "ip-version": "ipv4-prefer", smux: { enabled: true } };
  const loaded = load(node);
  expect(loaded.values.udp).toBe(false);
  same(save(loaded), node);
  same(save({ ...loaded, server: "jp2.example.net" }), { ...node, server: "jp2.example.net" });
  const unknown = load({ name: "x", type: "brand-new", server: "s", port: 1, secret: "z" });
  expect(unknown.protocol).toBe("brand-new");
  same(save({ ...unknown, port: "2" }), { name: "x", type: "brand-new", server: "s", port: 2, secret: "z" });
});

test("a field a change brings into use is written as shown, and one it puts out of use is removed", () => {
  const ss = load({ name: "ss", type: "ss", server: "s", port: 8388, cipher: "aes-256-gcm", password: "p" });
  const obfs = save(change(ss, { plugin: "obfs", "plugin-opts.host": "h.example" }));
  expect(obfs.plugin).toBe("obfs");
  expect((obfs["plugin-opts"] as Proxy).mode).toBe("http");
  const saved = load(obfs);
  const v2ray = change({ ...saved, values: { ...saved.values, "plugin-opts.mode": "tls" } }, { plugin: "v2ray-plugin" });
  expect(v2ray.values["plugin-opts.mode"]).toBe("websocket");
  expect((save(v2ray)["plugin-opts"] as Proxy).mode).toBe("websocket");
  const none = save(change(saved, { plugin: "" }));
  expect("plugin" in none || "plugin-opts" in none).toBe(false);
  const tls = load({ name: "t", type: "vless", server: "s", port: 443, uuid: "u", tls: true, servername: "sni.example" });
  const off = save(change(tls, { tls: false }));
  expect(off.tls).toBe(false);
  expect("servername" in off).toBe(false);
});

test("an unchanged name keeps its spaces, since a subscription names its nodes by it", () => {
  const loaded = load({ name: "HK 01 ", type: "trojan", server: "hk.example", port: 443, password: "p" });
  expect(save({ ...loaded, name: loaded.name.trim(), server: "hk2.example" }).name).toBe("HK 01 ");
  expect(save({ ...loaded, name: "HK 02" }).name).toBe("HK 02");
});

test("every protocol's new node reads back the same, and a port edit changes only the port", () => {
  for (const protocol of protocols) {
    const fresh: NodeSettings = { name: "n", protocol: protocol.id, server: "h", port: "443", values: initialValues(protocol) };
    for (const field of protocol.fields) if (field.kind !== "toggle" && field.kind !== "choice" && !fresh.values[field.key]) fresh.values[field.key] = field.kind === "number" ? "7" : "a";
    const once = save(fresh);
    const back = load(once);
    same(save(back), once);
    if (protocol.address !== false) same(save({ ...back, port: "444" }), { ...once, port: 444 });
  }
});
