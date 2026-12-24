import { platform } from "nsh";
import { bilingual } from "./feedback";

export const privacy = bilingual({
  zh: {
    title: "VPN 与隐私",
    traffic: "你的流量",
    apple: "OpenWeir 使用 Apple 的 Network Extension 框架在本机建立 VPN 隧道。",
    android: "OpenWeir 使用 Android 的 VPN 服务在本机建立 VPN 隧道。",
    local: "OpenWeir 在本机建立隧道或本地代理。",
    routing: "它处理网络数据包、连接目标和 DNS 查询，用来执行你的分流规则。流量直接发往目标，或经过你配置的代理。OpenWeir 不运营 VPN 网关，服务器也不会收到你的 VPN 流量。",
    records: "记录与日志",
    logs: "为了分流，本机会保留有限的 DNS 映射缓存。本机诊断日志可能含有连接错误和目标名称，用于排查问题。详细的连接记录默认关闭，开启后只保存在内存里。日志不会自动上传。",
    use: "OpenWeir 不会把 VPN 数据用于分析、广告、跟踪或用户画像。",
    services: "其他服务",
    others: "使用代理时，代理的运营者会收到经过它的流量。DNS 服务器会收到它解析的域名。配置了 Cloudflare WARP、Tailscale 等可选线路时，它们也会处理经过的流量。这些服务按各自的政策处理和保留数据，OpenWeir 无法控制其存储地点和保留时间。",
    place: "本机 IP 所在地",
    placeNote: "首页的本机 IP 所在地：直连、不经过隧道，向 Cloudflare（1.1.1.1、1.0.0.1 或 openweir.org）查询本机 IP 和国家，向 ip-api.com 查询城市，两者都会看到本机 IP。启动时和断开连接后查询，至多每分钟一次。节点的出口所在地：经各个节点向 Cloudflare 查询，再向 ip-api.com 查询城市，它们会看到节点的出口 IP；向 ip-api.com 的一次请求可能包含多个测过的节点的出口 IP，经其中一个节点发送。节点的名称、服务器地址和凭证不会发送，这些查询也不下载 IP 数据库。",
  },
  en: {
    title: "VPN & Privacy",
    traffic: "Your traffic",
    apple: "OpenWeir uses Apple's Network Extension framework to create a VPN tunnel on this device.",
    android: "OpenWeir uses Android's VPN service to create a VPN tunnel on this device.",
    local: "OpenWeir creates a tunnel or a local proxy on this device.",
    routing: "It processes network packets, connection destinations and DNS queries to apply your routing rules. Traffic goes directly to its destination or through a proxy you configured. OpenWeir does not operate a VPN gateway or receive your VPN traffic on its servers.",
    records: "Records and logs",
    logs: "A limited DNS mapping cache is kept on this device for routing. Local diagnostic logs may include connection errors and destination names for troubleshooting. Detailed connection recording is off by default and is kept in memory when on. Logs are not uploaded automatically.",
    use: "OpenWeir does not use VPN data for analytics, advertising, tracking or profiling.",
    services: "Other services",
    others: "When you use a proxy, its operator receives the traffic it carries. DNS resolvers receive the domain names they resolve. Optional routes such as Cloudflare WARP or Tailscale also handle the traffic sent through them. These services handle and keep data under their own policies; OpenWeir does not control where they store it or for how long.",
    place: "Where this device's IP is",
    placeNote: "The home page asks Cloudflare (1.1.1.1, 1.0.0.1 or openweir.org) for this device's IP address and country and ip-api.com for its city, directly rather than through the tunnel, so both see that address. It asks at launch and after disconnecting, at most once a minute. To learn where nodes' traffic leaves, OpenWeir asks Cloudflare through each node and then ip-api.com for the city, so they see the nodes' exit addresses. One request to ip-api.com may list the exit addresses of several tested nodes and is sent through one of them. Node names, server addresses and credentials are never sent, and no IP database is downloaded for these lookups.",
  },
});

const tunnel = () => platform.os === "ios" || platform.os === "macos" ? privacy.apple : platform.os === "android" ? privacy.android : privacy.local;

export const privacySections = () => [
  { title: privacy.traffic, text: [tunnel(), privacy.routing] },
  { title: privacy.records, text: [privacy.logs, privacy.use] },
  { title: privacy.services, text: [privacy.others] },
  { title: privacy.place, text: [privacy.placeNote] },
];
