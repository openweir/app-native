// What a node's form edits, protocol by protocol (D41): every proxy type the kernels accept, each
// with the keys of its config (as mihomo names them; a dot is a nested key) grouped the way the form
// shows them. A field appears only where it applies (`when`). Values are kept as text or switches
// and become the node's config through the business layer.

export type Value = string | boolean;
export type Values = Record<string, Value>;
export type Section = "auth" | "transport" | "tls" | "advanced";

export interface Field {
  /** The config key; `a.b` is `b` inside `a`. */
  key: string;
  kind: "text" | "secret" | "number" | "choice" | "toggle";
  section: Section;
  options?: readonly string[];
  /** Shown when unset (text); the first option or false otherwise. */
  initial?: Value;
  /** Whether the field applies, given the others. */
  when?: (values: Values) => boolean;
}

export interface Protocol {
  /** The proxy's `type`. */
  id: string;
  label: string;
  fields: Field[];
}

/** Field names in both languages, by key (the last part of a nested key when not listed whole). */
export const fieldNames: Record<string, [string, string]> = {
  password: ["密码", "Password"], uuid: ["UUID", "UUID"], username: ["用户名", "Username"], psk: ["预共享密钥", "Pre-shared key"],
  "auth-str": ["认证字符串", "Auth string"], key: ["密钥", "Key"], cipher: ["加密方式", "Cipher"], alterId: ["额外 ID", "Alter ID"],
  flow: ["流控", "Flow"], network: ["传输方式", "Network"], "ws-opts.path": ["WebSocket 路径", "WebSocket path"],
  "ws-opts.headers.Host": ["WebSocket Host", "WebSocket host"], "grpc-opts.grpc-service-name": ["gRPC 服务名", "gRPC service"],
  "h2-opts.path": ["HTTP/2 路径", "HTTP/2 path"], "h2-opts.host": ["HTTP/2 Host", "HTTP/2 host"],
  tls: ["TLS", "TLS"], servername: ["SNI", "SNI"], sni: ["SNI", "SNI"], "skip-cert-verify": ["跳过证书验证", "Skip certificate check"],
  alpn: ["ALPN", "ALPN"], "client-fingerprint": ["TLS 指纹", "TLS fingerprint"], reality: ["Reality", "Reality"],
  "reality-opts.public-key": ["Reality 公钥", "Reality public key"], "reality-opts.short-id": ["Reality Short ID", "Reality short ID"],
  udp: ["UDP 转发", "UDP relay"], "udp-over-tcp": ["UDP over TCP", "UDP over TCP"], "packet-encoding": ["UDP 封装", "Packet encoding"],
  plugin: ["插件", "Plugin"], "plugin-opts.mode": ["插件模式", "Plugin mode"], "plugin-opts.host": ["插件 Host", "Plugin host"],
  "plugin-opts.path": ["插件路径", "Plugin path"], "plugin-opts.tls": ["插件 TLS", "Plugin TLS"], "plugin-opts.password": ["插件密码", "Plugin password"],
  "plugin-opts.version": ["插件版本", "Plugin version"], obfs: ["混淆", "Obfuscation"], "obfs-param": ["混淆参数", "Obfuscation parameter"],
  "obfs-password": ["混淆密码", "Obfuscation password"], protocol: ["协议插件", "Protocol plugin"], "protocol-param": ["协议参数", "Protocol parameter"],
  ports: ["端口跳跃", "Port hopping"], up: ["上行带宽 Mbps", "Upload Mbps"], down: ["下行带宽 Mbps", "Download Mbps"],
  "congestion-controller": ["拥塞控制", "Congestion control"], "udp-relay-mode": ["UDP 中继模式", "UDP relay mode"],
  "reduce-rtt": ["0-RTT", "0-RTT"], "heartbeat-interval": ["心跳间隔 ms", "Heartbeat ms"], "disable-sni": ["不发送 SNI", "Don't send SNI"],
  "private-key": ["私钥", "Private key"], "public-key": ["公钥", "Public key"], "pre-shared-key": ["预共享密钥", "Pre-shared key"],
  ip: ["IPv4 地址", "IPv4 address"], ipv6: ["IPv6 地址", "IPv6 address"], "allowed-ips": ["允许的 IP", "Allowed IPs"],
  reserved: ["Reserved", "Reserved"], mtu: ["MTU", "MTU"], "persistent-keepalive": ["保活间隔 秒", "Keepalive seconds"],
  "idle-session-check-interval": ["空闲检查间隔 秒", "Idle check seconds"], "idle-session-timeout": ["空闲超时 秒", "Idle timeout seconds"],
  "min-idle-session": ["最少空闲会话", "Minimum idle sessions"], transport: ["传输方式", "Transport"], "port-range": ["端口范围", "Port range"],
  multiplexing: ["多路复用", "Multiplexing"], quic: ["QUIC", "QUIC"], "quic-congestion-control": ["QUIC 拥塞控制", "QUIC congestion control"],
  "insecure-concurrency": ["并发连接", "Concurrent connections"], pin: ["证书指纹 Pin", "Certificate pin"], morph: ["流量整形", "Traffic shaping"],
  "tcp-prelude": ["TCP 前导", "TCP prelude"], "udp-prelude": ["UDP 前导", "UDP prelude"], "handshake-timeout": ["握手超时 ms", "Handshake timeout ms"],
  "setup-timeout": ["建立超时 ms", "Setup timeout ms"], version: ["版本", "Version"], "obfs-opts.mode": ["混淆", "Obfuscation"],
  "obfs-opts.host": ["混淆 Host", "Obfuscation host"], "private-key-passphrase": ["私钥口令", "Key passphrase"], "host-key": ["主机公钥", "Host key"],
  "host-key-algorithms": ["主机密钥算法", "Host key algorithms"], "zero-rtt": ["0-RTT", "0-RTT"], "udp-over-stream": ["UDP over stream", "UDP over stream"],
  "aead-method": ["AEAD 方式", "AEAD method"], "padding-min": ["最小填充", "Minimum padding"], "padding-max": ["最大填充", "Maximum padding"],
  "table-type": ["表类型", "Table type"], "http-mask": ["HTTP 伪装", "HTTP mask"], "http-mask-mode": ["伪装模式", "Mask mode"],
  "http-mask-host": ["伪装 Host", "Mask host"], "path-root": ["路径前缀", "Path prefix"], uri: ["URI", "URI"],
  "max-connections": ["最大连接数", "Maximum connections"],
};

const fingerprints = ["", "chrome", "firefox", "safari", "ios", "android", "edge", "360", "qq", "random"] as const;

/** TLS as most protocols have it: an optional switch, the name to send, the check, ALPN, a fingerprint. */
function tls(options: { optional?: boolean; nameKey?: "sni" | "servername"; reality?: boolean; fingerprint?: boolean; alpn?: boolean } = {}): Field[] {
  const on = (values: Values) => !options.optional || values.tls === true;
  const fields: Field[] = [];
  if (options.optional) fields.push({ key: "tls", kind: "toggle", section: "tls", initial: false });
  fields.push({ key: options.nameKey ?? "sni", kind: "text", section: "tls", when: on });
  if (options.reality) {
    fields.push({ key: "reality", kind: "toggle", section: "tls", initial: false, when: on },
      { key: "reality-opts.public-key", kind: "secret", section: "tls", when: values => on(values) && values.reality === true },
      { key: "reality-opts.short-id", kind: "text", section: "tls", when: values => on(values) && values.reality === true });
  }
  fields.push({ key: "skip-cert-verify", kind: "toggle", section: "tls", initial: false, when: values => on(values) && values.reality !== true });
  if (options.alpn !== false) fields.push({ key: "alpn", kind: "text", section: "tls", when: on });
  if (options.fingerprint !== false) fields.push({ key: "client-fingerprint", kind: "choice", section: "tls", options: fingerprints, when: on });
  return fields;
}

/** The transports V2Ray-style protocols run over, with each one's own fields. */
function transport(networks: readonly string[]): Field[] {
  return [
    { key: "network", kind: "choice", section: "transport", options: networks },
    { key: "ws-opts.path", kind: "text", section: "transport", when: values => values.network === "ws" },
    { key: "ws-opts.headers.Host", kind: "text", section: "transport", when: values => values.network === "ws" },
    { key: "grpc-opts.grpc-service-name", kind: "text", section: "transport", when: values => values.network === "grpc" },
    { key: "h2-opts.path", kind: "text", section: "transport", when: values => values.network === "h2" || values.network === "http" },
    { key: "h2-opts.host", kind: "text", section: "transport", when: values => values.network === "h2" || values.network === "http" },
  ];
}

const udp: Field = { key: "udp", kind: "toggle", section: "advanced", initial: true };
const ssCiphers = ["aes-128-gcm", "aes-192-gcm", "aes-256-gcm", "chacha20-ietf-poly1305", "xchacha20-ietf-poly1305",
  "2022-blake3-aes-128-gcm", "2022-blake3-aes-256-gcm", "2022-blake3-chacha20-poly1305", "none"] as const;
const plugin = (values: Values, ...names: string[]) => names.includes(String(values.plugin));

export const protocols: Protocol[] = [
  { id: "ss", label: "Shadowsocks", fields: [
    { key: "cipher", kind: "choice", section: "auth", options: ssCiphers, initial: "aes-256-gcm" },
    { key: "password", kind: "secret", section: "auth" },
    { key: "plugin", kind: "choice", section: "transport", options: ["", "obfs", "v2ray-plugin", "shadow-tls", "restls"] },
    { key: "plugin-opts.mode", kind: "choice", section: "transport", options: ["http", "tls"], when: values => plugin(values, "obfs") },
    { key: "plugin-opts.mode", kind: "choice", section: "transport", options: ["websocket"], when: values => plugin(values, "v2ray-plugin") },
    { key: "plugin-opts.host", kind: "text", section: "transport", when: values => plugin(values, "obfs", "v2ray-plugin", "shadow-tls", "restls") },
    { key: "plugin-opts.path", kind: "text", section: "transport", when: values => plugin(values, "v2ray-plugin") },
    { key: "plugin-opts.tls", kind: "toggle", section: "transport", initial: false, when: values => plugin(values, "v2ray-plugin") },
    { key: "plugin-opts.password", kind: "secret", section: "transport", when: values => plugin(values, "shadow-tls", "restls") },
    { key: "plugin-opts.version", kind: "choice", section: "transport", options: ["3", "2", "1"], when: values => plugin(values, "shadow-tls") },
    udp, { key: "udp-over-tcp", kind: "toggle", section: "advanced", initial: false },
  ] },
  { id: "ssr", label: "ShadowsocksR", fields: [
    { key: "cipher", kind: "choice", section: "auth", options: ["aes-128-cfb", "aes-192-cfb", "aes-256-cfb", "aes-128-ctr", "aes-256-ctr", "chacha20-ietf", "rc4-md5", "none"], initial: "aes-256-cfb" },
    { key: "password", kind: "secret", section: "auth" },
    { key: "obfs", kind: "choice", section: "transport", options: ["plain", "http_simple", "http_post", "random_head", "tls1.2_ticket_auth", "tls1.2_ticket_fastauth"] },
    { key: "obfs-param", kind: "text", section: "transport", when: values => values.obfs !== "plain" },
    { key: "protocol", kind: "choice", section: "transport", options: ["origin", "auth_sha1_v4", "auth_aes128_md5", "auth_aes128_sha1", "auth_chain_a", "auth_chain_b"] },
    { key: "protocol-param", kind: "text", section: "transport", when: values => values.protocol !== "origin" },
    udp,
  ] },
  { id: "vmess", label: "VMess", fields: [
    { key: "uuid", kind: "secret", section: "auth" },
    { key: "alterId", kind: "number", section: "auth", initial: "0" },
    { key: "cipher", kind: "choice", section: "auth", options: ["auto", "aes-128-gcm", "chacha20-poly1305", "none", "zero"] },
    ...transport(["tcp", "ws", "http", "h2", "grpc"]),
    ...tls({ optional: true, nameKey: "servername" }),
    udp,
  ] },
  { id: "vless", label: "VLESS", fields: [
    { key: "uuid", kind: "secret", section: "auth" },
    { key: "flow", kind: "choice", section: "auth", options: ["", "xtls-rprx-vision"] },
    ...transport(["tcp", "ws", "http", "h2", "grpc"]),
    ...tls({ optional: true, nameKey: "servername", reality: true }),
    { key: "packet-encoding", kind: "choice", section: "advanced", options: ["xudp", "packetaddr", ""] },
    udp,
  ] },
  { id: "trojan", label: "Trojan", fields: [
    { key: "password", kind: "secret", section: "auth" },
    ...transport(["tcp", "ws", "grpc"]),
    ...tls({ reality: true }),
    udp,
  ] },
  { id: "hysteria2", label: "Hysteria2", fields: [
    { key: "password", kind: "secret", section: "auth" },
    { key: "ports", kind: "text", section: "transport" },
    { key: "obfs", kind: "choice", section: "transport", options: ["", "salamander"] },
    { key: "obfs-password", kind: "secret", section: "transport", when: values => values.obfs === "salamander" },
    { key: "up", kind: "number", section: "transport" },
    { key: "down", kind: "number", section: "transport" },
    ...tls({ fingerprint: false }),
  ] },
  { id: "hysteria", label: "Hysteria", fields: [
    { key: "auth-str", kind: "secret", section: "auth" },
    { key: "protocol", kind: "choice", section: "transport", options: ["udp", "wechat-video", "faketcp"] },
    { key: "ports", kind: "text", section: "transport" },
    { key: "obfs", kind: "text", section: "transport" },
    { key: "up", kind: "number", section: "transport", initial: "30" },
    { key: "down", kind: "number", section: "transport", initial: "200" },
    ...tls({ fingerprint: false }),
  ] },
  { id: "tuic", label: "TUIC", fields: [
    { key: "uuid", kind: "secret", section: "auth" },
    { key: "password", kind: "secret", section: "auth" },
    { key: "congestion-controller", kind: "choice", section: "transport", options: ["bbr", "cubic", "new_reno"] },
    { key: "udp-relay-mode", kind: "choice", section: "transport", options: ["native", "quic"] },
    { key: "reduce-rtt", kind: "toggle", section: "transport", initial: false },
    { key: "heartbeat-interval", kind: "number", section: "advanced", initial: "10000" },
    ...tls({ fingerprint: false }),
    { key: "disable-sni", kind: "toggle", section: "tls", initial: false },
  ] },
  { id: "wireguard", label: "WireGuard", fields: [
    { key: "private-key", kind: "secret", section: "auth" },
    { key: "public-key", kind: "secret", section: "auth" },
    { key: "pre-shared-key", kind: "secret", section: "auth" },
    { key: "ip", kind: "text", section: "transport", initial: "172.16.0.2" },
    { key: "ipv6", kind: "text", section: "transport" },
    { key: "allowed-ips", kind: "text", section: "transport", initial: "0.0.0.0/0, ::/0" },
    { key: "reserved", kind: "text", section: "advanced" },
    { key: "mtu", kind: "number", section: "advanced", initial: "1408" },
    { key: "persistent-keepalive", kind: "number", section: "advanced" },
    udp,
  ] },
  { id: "anytls", label: "AnyTLS", fields: [
    { key: "password", kind: "secret", section: "auth" },
    ...tls(),
    { key: "idle-session-check-interval", kind: "number", section: "advanced", initial: "30" },
    { key: "idle-session-timeout", kind: "number", section: "advanced", initial: "30" },
    { key: "min-idle-session", kind: "number", section: "advanced", initial: "0" },
    udp,
  ] },
  { id: "mieru", label: "Mieru", fields: [
    { key: "username", kind: "text", section: "auth" },
    { key: "password", kind: "secret", section: "auth" },
    { key: "transport", kind: "choice", section: "transport", options: ["TCP", "UDP"] },
    { key: "port-range", kind: "text", section: "transport" },
    { key: "multiplexing", kind: "choice", section: "advanced", options: ["MULTIPLEXING_DEFAULT", "MULTIPLEXING_OFF", "MULTIPLEXING_LOW", "MULTIPLEXING_MIDDLE", "MULTIPLEXING_HIGH"] },
  ] },
  { id: "naive", label: "Naive", fields: [
    { key: "username", kind: "text", section: "auth" },
    { key: "password", kind: "secret", section: "auth" },
    { key: "quic", kind: "toggle", section: "transport", initial: false },
    { key: "quic-congestion-control", kind: "choice", section: "transport", options: ["bbr", "bbr2", "cubic", "reno"], when: values => values.quic === true },
    ...tls({ alpn: false }),
    { key: "insecure-concurrency", kind: "number", section: "advanced" },
    udp, { key: "udp-over-tcp", kind: "toggle", section: "advanced", initial: false },
  ] },
  { id: "nowhere", label: "Nowhere", fields: [
    { key: "password", kind: "secret", section: "auth" },
    { key: "network", kind: "choice", section: "transport", options: ["tcp", "udp"] },
    { key: "morph", kind: "toggle", section: "transport", initial: false },
    { key: "tcp-prelude", kind: "text", section: "transport", when: values => values.network !== "udp" },
    { key: "udp-prelude", kind: "text", section: "transport", when: values => values.network === "udp" },
    ...tls(),
    { key: "pin", kind: "text", section: "tls" },
    { key: "handshake-timeout", kind: "number", section: "advanced" },
    { key: "setup-timeout", kind: "number", section: "advanced" },
    udp,
  ] },
  { id: "snell", label: "Snell", fields: [
    { key: "psk", kind: "secret", section: "auth" },
    { key: "version", kind: "choice", section: "auth", options: ["3", "2", "1"] },
    { key: "obfs-opts.mode", kind: "choice", section: "transport", options: ["", "http", "tls"] },
    { key: "obfs-opts.host", kind: "text", section: "transport", when: values => !!values["obfs-opts.mode"] },
    udp,
  ] },
  { id: "http", label: "HTTP", fields: [
    { key: "username", kind: "text", section: "auth" },
    { key: "password", kind: "secret", section: "auth" },
    ...tls({ optional: true, alpn: false }),
  ] },
  { id: "socks5", label: "SOCKS5", fields: [
    { key: "username", kind: "text", section: "auth" },
    { key: "password", kind: "secret", section: "auth" },
    ...tls({ optional: true, alpn: false, fingerprint: false }),
    udp,
  ] },
  { id: "ssh", label: "SSH", fields: [
    { key: "username", kind: "text", section: "auth" },
    { key: "password", kind: "secret", section: "auth" },
    { key: "private-key", kind: "secret", section: "auth" },
    { key: "private-key-passphrase", kind: "secret", section: "auth" },
    { key: "host-key", kind: "text", section: "advanced" },
    { key: "host-key-algorithms", kind: "text", section: "advanced" },
  ] },
  { id: "shadowquic", label: "ShadowQUIC", fields: [
    { key: "username", kind: "text", section: "auth" },
    { key: "password", kind: "secret", section: "auth" },
    { key: "congestion-controller", kind: "choice", section: "transport", options: ["bbr", "cubic", "new-reno"] },
    { key: "zero-rtt", kind: "toggle", section: "transport", initial: false },
    { key: "udp-over-stream", kind: "toggle", section: "transport", initial: false },
    { key: "up", kind: "number", section: "transport" },
    { key: "down", kind: "number", section: "transport" },
    ...tls({ fingerprint: false }),
  ] },
  { id: "sudoku", label: "Sudoku", fields: [
    { key: "key", kind: "secret", section: "auth" },
    { key: "aead-method", kind: "choice", section: "auth", options: ["chacha20-poly1305", "aes-128-gcm", "none"] },
    { key: "table-type", kind: "choice", section: "transport", options: ["prefer_ascii", "prefer_entropy"] },
    { key: "padding-min", kind: "number", section: "transport", initial: "2" },
    { key: "padding-max", kind: "number", section: "transport", initial: "7" },
    { key: "http-mask", kind: "toggle", section: "transport", initial: false },
    { key: "http-mask-mode", kind: "choice", section: "transport", options: ["legacy", "stream", "poll", "auto"], when: values => values["http-mask"] === true },
    { key: "http-mask-host", kind: "text", section: "transport", when: values => values["http-mask"] === true },
    { key: "path-root", kind: "text", section: "transport", when: values => values["http-mask"] === true },
    { key: "tls", kind: "toggle", section: "tls", initial: false },
  ] },
  { id: "masque", label: "MASQUE", fields: [
    { key: "private-key", kind: "secret", section: "auth" },
    { key: "public-key", kind: "secret", section: "auth" },
    { key: "ip", kind: "text", section: "transport" },
    { key: "ipv6", kind: "text", section: "transport" },
    { key: "uri", kind: "text", section: "transport" },
    { key: "network", kind: "choice", section: "transport", options: ["quic", "h2"] },
    { key: "congestion-controller", kind: "choice", section: "transport", options: ["bbr", "cubic"] },
    { key: "sni", kind: "text", section: "tls" },
    { key: "skip-cert-verify", kind: "toggle", section: "tls", initial: false },
    { key: "mtu", kind: "number", section: "advanced", initial: "1280" },
    udp,
  ] },
  { id: "trusttunnel", label: "TrustTunnel", fields: [
    { key: "username", kind: "text", section: "auth" },
    { key: "password", kind: "secret", section: "auth" },
    { key: "quic", kind: "toggle", section: "transport", initial: false },
    { key: "congestion-controller", kind: "choice", section: "transport", options: ["bbr", "cubic"], when: values => values.quic === true },
    ...tls(),
    { key: "max-connections", kind: "number", section: "advanced" },
    udp,
  ] },
];

export const protocolOf = (id: string) => protocols.find(protocol => protocol.id === id) ?? protocols[0];
/** The fields that apply now, in the form's order. */
export const visibleFields = (protocol: Protocol, values: Values) => protocol.fields.filter(field => !field.when || field.when(values));
/** A protocol's values where nothing is set: each field's initial value (the first option, off, or empty). */
export function initialValues(protocol: Protocol): Values {
  const values: Values = {};
  for (const field of protocol.fields) {
    if (field.key in values) continue;
    values[field.key] = field.initial ?? (field.kind === "toggle" ? false : field.kind === "choice" ? field.options?.[0] ?? "" : "");
  }
  return values;
}
