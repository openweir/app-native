import { zh } from "../zh";

export interface Region { readonly name: string; index: number; code: string; point: number[]; landIndex: number | null }
export interface Node { region: Region; name: string; protocol: string; latency: number | null }

const codes = ["HK", "JP", "SG", "TW", "US"];

export const regions: Region[] = codes.map((code, index) => ({
  get name() { return zh.regions[index]; },
  index, code, point: [[252.2, 388.8], [338.9, 336.7], [217, 462.1], [277.3, 378.8], [686, 343.5]][index],
  landIndex: [null, 59, null, 52, 3][index],
}));

export const cities = ["香港", "东京", "新加坡", "台北", "洛杉矶"];

function server(region: number, number: string, protocol: string, latency: number | null): Node {
  return { region: regions[region], name: `${cities[region]} ${number}`, protocol, latency };
}

export const nodes = [
  server(0, "01", "Hysteria2", 32), server(0, "02", "Trojan", 39), server(0, "03", "VLESS Reality", 46),
  server(1, "03", "Hysteria2", 48), server(1, "01", "VLESS Reality", 62),
  server(2, "01", "Trojan", 96), server(3, "01", "Hysteria2", null), server(4, "01", "VLESS Reality", 186),
];

export const usage = { used: 128.85, total: 644.25 };
export const traffic = {
  elapsed: "01:24:08", down: "12.4 MB/s", up: "860 KB/s", total: "5.2 GB",
  received: "4.9 GB", sent: "327 MB",
  samples: [2, 4, 3, 8, 6, 7, 4, 10, 9, 14, 8, 5, 7, 11, 9, 12.4].map((down, index) => ({
    down, up: [0.5, 1, 1.2, 0.7, 1.5, 0.8, 1.6, 0.86][index % 8],
  })),
};
