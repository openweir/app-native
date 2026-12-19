import { expect, test } from "nsh/test";
import { documentOf, initialValues, protocols, settingsFromDocument, visibleFields, type NodeSettings } from "./protocols";

type Proxy = Record<string, unknown>;
const login = { username: "fake-user", password: "fake-password" };
const uuid = "00000000-0000-4000-8000-000000000001";
const dns = ["127.0.0.1", "::1"];
const verify = { "skip-cert-verify": true, fingerprint: "fake-pin" };
const secure = { ...verify, sni: "localhost", alpn: ["h2", "http/1.1"] };
const hello = { "client-fingerprint": "firefox", "ech-opts": { enable: true, config: "fake-config" } };
const reality = { "reality-opts": { "public-key": "fake-public", "short-id": "00123456" } };
const shadow = { "shadow-tls-opts": { password: "fake-shadow", version: 1 } };
const ws = { "ws-opts": { path: "/ws", headers: { Host: "localhost" } } };
const transport = {
  network: "ws", "ws-opts": { ...ws["ws-opts"], "v2ray-http-upgrade": true, "max-early-data": 512, "early-data-header-name": "X-Data" },
  "http-opts": { method: "POST", path: ["/a", "/b"], headers: { Host: ["localhost", "127.0.0.1"] } },
  "h2-opts": { path: "/h2", host: ["localhost", "127.0.0.1"] }, "grpc-opts": { "grpc-service-name": "fake-service" },
  "xhttp-opts": { path: "/x", host: "localhost", mode: "stream-up" },
};
const stream = { uuid, ...transport, ...shadow, ...verify, ...hello, tls: true, servername: "localhost", alpn: secure.alpn, udp: true };
const keys = { "private-key": "fake-private", "public-key": "fake-public", ip: "127.0.0.1", ipv6: "::1", mtu: 1320, udp: true };
const bandwidth = { up: 17, down: 83 };
const congestion = { "congestion-controller": "cubic" };
const fixtures: Record<string, Proxy> = {
  ss: { cipher: "aes-128-gcm", password: "fake-ss", plugin: "v2ray-plugin", "client-fingerprint": "chrome", udp: true,
    "udp-over-tcp": true, "udp-over-tcp-version": 2, "plugin-opts": { mode: "websocket", host: "localhost", path: "/plugin",
      tls: true, "skip-cert-verify": true, mux: false, "v2ray-http-upgrade": true, password: "fake-plugin", version: 1,
      "version-hint": "tls12", "restls-script": "fake-script" } },
  ssr: { cipher: "aes-128-cfb", password: "fake-ssr", obfs: "http_simple", "obfs-param": "localhost",
    protocol: "auth_sha1_v4", "protocol-param": "fake-param", udp: true },
  vmess: { ...stream, alterId: 7, cipher: "aes-128-gcm", "packet-encoding": "xudp" },
  vless: { ...stream, ...reality, encryption: "none", flow: "xtls-rprx-vision", "packet-encoding": "packetaddr" },
  trojan: { ...transport, ...shadow, ...secure, ...hello, ...reality, password: "fake-trojan", udp: true,
    "ss-opts": { enabled: true, method: "aes-256-gcm", password: "fake-layer" } },
  anytls: { ...shadow, ...secure, ...hello, ...reality, password: "fake-any", udp: true,
    "idle-session-check-interval": 11, "idle-session-timeout": 47, "min-idle-session": 3 },
  hysteria2: { ...secure, ...bandwidth, password: "fake-hy2", ports: "8000-8010", "hop-interval": 9, obfs: "salamander", "obfs-password": "fake-obfs" },
  hysteria: { ...secure, ...bandwidth, "auth-str": "fake-auth", protocol: "faketcp", ports: "9000-9010", obfs: "fake-mask" },
  tuic: { ...secure, ...congestion, uuid, password: "fake-tuic", token: "fake-token", "udp-relay-mode": "quic",
    "reduce-rtt": true, "udp-over-stream": true, "heartbeat-interval": 7500, "disable-sni": true },
  wireguard: { ...keys, "pre-shared-key": "fake-psk", dns, "remote-dns-resolve": true, reserved: "AQID", "persistent-keepalive": 25,
    "amnezia-wg-option": { jc: 3, jmin: 5, jmax: 27, s1: 9, s2: 12, h1: 101, h2: 102, h3: 103, h4: 104 } },
  mieru: { ...login, transport: "UDP", "port-range": "8100-8110", multiplexing: "MULTIPLEXING_LOW",
    "handshake-mode": "HANDSHAKE_STANDARD", "traffic-pattern": "fake-pattern", udp: true },
  naive: { ...login, quic: true, "quic-congestion-control": "reno", sni: "localhost", "insecure-concurrency": 4,
    "udp-over-tcp": true, "udp-over-tcp-version": 2 },
  nowhere: { password: "fake-nowhere", network: "tcp", morph: false, "tcp-prelude": "full8", "udp-prelude": "low7",
    sni: "localhost", pin: "fake-pin", "handshake-timeout": 1500, "setup-timeout": 2500, udp: false },
  snell: { psk: "fake-psk", version: 6, mode: "unshaped", userkey: "fake-userkey", "obfs-opts": { mode: "tls", host: "localhost" }, reuse: true, udp: true },
  http: { ...login, ...verify, tls: true, sni: "localhost" },
  socks5: { ...login, ...verify, tls: true, udp: true },
  ssh: { ...login, "private-key": "fake\nprivate", "private-key-passphrase": "fake-phrase",
    "host-key": ["fake-key-a", "fake-key-b"], "host-key-algorithms": ["ssh-ed25519", "rsa-sha2-256"] },
  shadowquic: { ...login, ...congestion, ...bandwidth, "zero-rtt": true, "udp-over-stream": true, sni: "localhost", alpn: secure.alpn },
  sudoku: { key: "fake-key", "aead-method": "aes-128-gcm", "table-type": "prefer_entropy", "padding-min": 8, "padding-max": 24,
    "http-mask": true, "http-mask-mode": "stream", "http-mask-tls": true, "http-mask-host": "localhost", "path-root": "/mask", multiplex: "on" },
  masque: { ...keys, ...congestion, uri: "https://localhost/tunnel", network: "h3-l4proxy", sni: "localhost", "skip-cert-verify": true },
  trusttunnel: { ...login, ...congestion, ...secure, ...hello, quic: true, "max-connections": 8, udp: true },
  openvpn: { ...login, ca: "fake\nca", cert: "fake\ncert", key: "fake\nkey", proto: "tcp", "tls-auth": "fake\nauth",
    "key-direction": "1", "tls-crypt": "fake\ncrypt", "tls-crypt-v2": "fake\nv2", cipher: "AES-256-GCM",
    "data-ciphers": ["AES-128-GCM", "AES-256-GCM"], auth: "SHA256", "comp-lzo": "no", mtu: 1350, dns },
  tailscale: { "auth-key": "fake-auth", hostname: "fake-device", "control-url": "https://localhost", "exit-node": "127.0.0.1",
    "accept-routes": true, ephemeral: true, udp: true },
  zerotier: { network: "0000000000000001", "identity-secret": "fake-id", planet: "fake-planet", dns, mtu: 1390, udp: true },
  easytier: { "network-name": "fake-net", "network-secret": "fake-secret", peers: ["tcp://127.0.0.1:8000", "udp://127.0.0.1:8001"],
    dhcp: false, ipv4: "127.0.0.1", hostname: "fake-host", "exit-nodes": dns, "enable-encryption": true, "encryption-algorithm": "aes-gcm", mtu: 1340, udp: true },
  "gost-relay": { ...login, ...ws, forward: true, ws: true, mux: true, tls: true, sni: "localhost", "skip-cert-verify": true, "client-fingerprint": "chrome", udp: true },
};

function remove(proxy: Proxy, path: string) {
  const [key, ...rest] = path.split(".");
  if (rest.length === 0) {
    delete proxy[key];
    return;
  }
  const child = proxy[key] as Proxy | undefined;
  if (!child) return;
  remove(child, rest.join("."));
  if (Object.keys(child).length === 0) delete proxy[key];
}

export function protocolTests(same: (actual: unknown, expected: unknown) => void) {
  for (const protocol of protocols) {
    test(`${protocol.id} keeps every imported and newly entered node field`, () => {
      const type = protocol.id;
      const addressed = protocol.address !== false;
      const address = addressed ? { server: "127.0.0.1", port: 8443, "ip-version": "ipv4" } : {};
      const node: Proxy = { name: "fake", type, ...address, ...fixtures[type] };
      const fresh: NodeSettings = { name: "fake", protocol: type, server: addressed ? "127.0.0.1" : "",
        port: addressed ? "8443" : "", values: initialValues(protocol) };
      for (const field of protocol.fields) {
        const path = field.presence ?? field.key;
        const value = path.split(".").reduce<unknown>((parent, key) => (parent as Proxy)?.[key], node);
        if (value === undefined) throw new Error(`Missing ${type} fixture field ${path}`);
        fresh.values[field.key] = field.presence ? true : typeof value === "boolean" ? value
          : Array.isArray(value) ? value.join(", ") : String(value);
      }

      const imported: Proxy = { ...node, "x-extra": { flags: [false, 0, "001"] } };
      if (node["ws-opts"]) imported["ws-opts"] = { ...(node["ws-opts"] as Proxy), extra: "007" };
      const loaded = settingsFromDocument(JSON.stringify(imported));
      same(loaded.values, fresh.values);
      same(JSON.parse(documentOf(loaded)), imported);

      const shown = visibleFields(protocol, fresh.values);
      const entered: NodeSettings = { ...fresh, values: initialValues(protocol) };
      for (const field of shown) entered.values[field.key] = fresh.values[field.key];
      const expected = JSON.parse(JSON.stringify(node)) as Proxy;
      for (const field of protocol.fields) {
        const path = field.presence ?? field.key;
        if (!shown.some(other => (other.presence ?? other.key) === path)) remove(expected, path);
      }
      const text = documentOf(entered);
      same(JSON.parse(text), expected);
      const back = settingsFromDocument(text);
      const shownValues = (values: NodeSettings["values"]) => Object.fromEntries(shown.map(field => [field.key, values[field.key]]));
      same({ name: back.name, protocol: back.protocol, server: back.server, port: back.port, values: shownValues(back.values) },
        { name: entered.name, protocol: entered.protocol, server: entered.server, port: entered.port, values: shownValues(entered.values) });
    });
  }
}
