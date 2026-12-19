package qualify

import (
	"strings"

	"go.yaml.in/yaml/v3"
)

type variant struct {
	name, carrier     string
	udp, dual         bool
	inbound, outbound string
}

func (v variant) configs(dest string) (map[string]any, map[string]any, error) {
	var in, out map[string]any
	if err := yaml.Unmarshal([]byte(strings.ReplaceAll(v.inbound, "$dest", dest)), &in); err != nil {
		return nil, nil, err
	}
	if err := yaml.Unmarshal([]byte(v.outbound), &out); err != nil {
		return nil, nil, err
	}
	if in["type"] == "shadowsocks" {
		in["udp"] = v.udp
	}
	in["name"], in["listen"] = v.name, "127.0.0.1"
	out["name"], out["server"] = v.name, "127.0.0.1"
	return in, out, nil
}

var variants = []variant{
	{"ss", "tcp", true, true,
		`{type: shadowsocks, cipher: aes-128-gcm, password: benchpass, udp: true}`,
		`{type: ss, cipher: aes-128-gcm, password: benchpass, udp: true}`},
	{"ss22", "tcp", true, true,
		`{type: shadowsocks, cipher: 2022-blake3-aes-128-gcm, password: "+IVVyh7qW2KZ8j0xeTrY4A==", udp: true}`,
		`{type: ss, cipher: 2022-blake3-aes-128-gcm, password: "+IVVyh7qW2KZ8j0xeTrY4A==", udp: true}`},
	{"vmess", "tcp", true, false,
		`{type: vmess, users: [{username: u, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, alterId: 0}]}`,
		`{type: vmess, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, alterId: 0, cipher: auto, udp: true}`},
	{"vless-reality", "tcp", true, false,
		`{type: vless, users: [{username: u, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, flow: xtls-rprx-vision}], reality-config: {dest: "$dest", private-key: "_XAwPVjSug66ftdLJFBY0139Am4bSDNd29sSJFhgAfE", short-id: ["0123456789abcdef"], server-names: [qualify.test]}}`,
		`{type: vless, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, flow: xtls-rprx-vision, network: tcp, tls: true, servername: qualify.test, client-fingerprint: chrome, reality-opts: {public-key: "JQ350_bahlQUB5YGxRmmvXdR__cz8xtUN1dsbMJQrwE", short-id: "0123456789abcdef"}, udp: true, skip-cert-verify: true}`},
	{"trojan", "tcp", true, false,
		`{type: trojan, users: [{username: u, password: benchpass}], certificate: cert.pem, private-key: key.pem}`,
		`{type: trojan, password: benchpass, sni: qualify.test, skip-cert-verify: true, udp: true}`},
	{"hy2", "udp", true, false,
		`{type: hysteria2, users: {u: benchpass}, certificate: cert.pem, private-key: key.pem}`,
		`{type: hysteria2, password: benchpass, sni: qualify.test, skip-cert-verify: true}`},
	{"tuic", "udp", true, false,
		`{type: tuic, users: {ec362ed3-8bfc-4f0a-ad85-4240c71c55e0: benchpass}, certificate: cert.pem, private-key: key.pem, congestion-controller: bbr, alpn: [h3]}`,
		`{type: tuic, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, password: benchpass, sni: qualify.test, skip-cert-verify: true, alpn: [h3], congestion-controller: bbr}`},
	{"anytls", "tcp", true, false,
		`{type: anytls, users: {u: benchpass}, certificate: cert.pem, private-key: key.pem}`,
		`{type: anytls, password: benchpass, sni: qualify.test, skip-cert-verify: true, udp: true}`},
	{"snell", "tcp", true, false,
		`{type: snell, psk: benchpsk123456, version: 3}`,
		`{type: snell, psk: benchpsk123456, version: 3, udp: true}`},
	{"snell6", "tcp", true, false,
		`{type: snell, psk: benchpsk123456, version: 6}`,
		`{type: snell, psk: benchpsk123456, version: 6, udp: true}`},
	{"sudoku", "tcp", true, false,
		`{type: sudoku, key: benchsudokukey}`,
		`{type: sudoku, key: benchsudokukey}`},
	{"vless-tls", "tcp", true, false,
		`{type: vless, users: [{username: u, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0}], certificate: cert.pem, private-key: key.pem}`,
		`{type: vless, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, network: tcp, tls: true, servername: qualify.test, skip-cert-verify: true, udp: true}`},
	{"vmess-ws", "tcp", true, false,
		`{type: vmess, users: [{username: u, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, alterId: 0}], ws-path: /ws, certificate: cert.pem, private-key: key.pem}`,
		`{type: vmess, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, alterId: 0, cipher: auto, network: ws, ws-opts: {path: /ws}, tls: true, servername: qualify.test, skip-cert-verify: true, udp: true}`},
	{"mieru", "tcp", false, false,
		`{type: mieru, transport: TCP, users: {u: benchpass}}`,
		`{type: mieru, transport: TCP, username: u, password: benchpass}`},
	{"ss-chacha", "tcp", true, true,
		`{type: shadowsocks, cipher: chacha20-ietf-poly1305, password: benchpass, udp: true}`,
		`{type: ss, cipher: chacha20-ietf-poly1305, password: benchpass, udp: true}`},
	{"ss-aes256", "tcp", true, true,
		`{type: shadowsocks, cipher: aes-256-gcm, password: benchpass, udp: true}`,
		`{type: ss, cipher: aes-256-gcm, password: benchpass, udp: true}`},
	{"ss22-chacha", "tcp", true, true,
		`{type: shadowsocks, cipher: 2022-blake3-chacha20-poly1305, password: "zTTmM7Qe+NDKYTOnlfAjxMQUAkS46leWSlLdzaovYPg=", udp: true}`,
		`{type: ss, cipher: 2022-blake3-chacha20-poly1305, password: "zTTmM7Qe+NDKYTOnlfAjxMQUAkS46leWSlLdzaovYPg=", udp: true}`},
	{"ss22-256", "tcp", true, true,
		`{type: shadowsocks, cipher: 2022-blake3-aes-256-gcm, password: "YfFEIHLU714TGnFid6uT9W+QjaqzHFz56L92M9I8j4U=", udp: true}`,
		`{type: ss, cipher: 2022-blake3-aes-256-gcm, password: "YfFEIHLU714TGnFid6uT9W+QjaqzHFz56L92M9I8j4U=", udp: true}`},
	{"ss-obfs", "tcp", false, false,
		`{type: shadowsocks, cipher: aes-128-gcm, password: benchpass, simple-obfs: {enable: true, mode: http}}`,
		`{type: ss, cipher: aes-128-gcm, password: benchpass, plugin: obfs, plugin-opts: {mode: http, host: qualify.test}}`},
	{"ss-stls", "tcp", false, false,
		`{type: shadowsocks, cipher: aes-128-gcm, password: benchpass, shadow-tls: {enable: true, version: 3, users: [{name: u, password: stlspass}], handshake: {dest: "$dest"}}}`,
		`{type: ss, cipher: aes-128-gcm, password: benchpass, client-fingerprint: chrome, plugin: shadow-tls, plugin-opts: {host: qualify.test, password: stlspass, version: 3, skip-cert-verify: true}}`},
	{"vmess-grpc", "tcp", true, false,
		`{type: vmess, users: [{username: u, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, alterId: 0}], grpc-service-name: GunService, certificate: cert.pem, private-key: key.pem}`,
		`{type: vmess, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, alterId: 0, cipher: auto, network: grpc, grpc-opts: {grpc-service-name: GunService}, tls: true, servername: qualify.test, skip-cert-verify: true, udp: true}`},
	{"vmess-chacha", "tcp", true, false,
		`{type: vmess, users: [{username: u, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, alterId: 0}]}`,
		`{type: vmess, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, alterId: 0, cipher: chacha20-poly1305, udp: true}`},
	{"vless-ws", "tcp", true, false,
		`{type: vless, users: [{username: u, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0}], ws-path: /ws, certificate: cert.pem, private-key: key.pem}`,
		`{type: vless, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, network: ws, ws-opts: {path: /ws}, tls: true, servername: qualify.test, skip-cert-verify: true, udp: true}`},
	{"vless-grpc", "tcp", true, false,
		`{type: vless, users: [{username: u, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0}], grpc-service-name: GunService, certificate: cert.pem, private-key: key.pem}`,
		`{type: vless, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, network: grpc, grpc-opts: {grpc-service-name: GunService}, tls: true, servername: qualify.test, skip-cert-verify: true, udp: true}`},
	{"vless-xhttp", "tcp", true, false,
		`{type: vless, users: [{username: u, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0}], xhttp-config: {path: /x, mode: auto}, certificate: cert.pem, private-key: key.pem}`,
		`{type: vless, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, network: xhttp, xhttp-opts: {path: /x, mode: auto}, tls: true, servername: qualify.test, skip-cert-verify: true, alpn: [h2], udp: true}`},
	{"vless-reality-grpc", "tcp", true, false,
		`{type: vless, users: [{username: u, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0}], grpc-service-name: GunService, reality-config: {dest: "$dest", private-key: "_XAwPVjSug66ftdLJFBY0139Am4bSDNd29sSJFhgAfE", short-id: ["0123456789abcdef"], server-names: [qualify.test]}}`,
		`{type: vless, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, network: grpc, grpc-opts: {grpc-service-name: GunService}, tls: true, servername: qualify.test, client-fingerprint: chrome, reality-opts: {public-key: "JQ350_bahlQUB5YGxRmmvXdR__cz8xtUN1dsbMJQrwE", short-id: "0123456789abcdef"}, udp: true, skip-cert-verify: true}`},
	{"vless-vision", "tcp", true, false,
		`{type: vless, users: [{username: u, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, flow: xtls-rprx-vision}], certificate: cert.pem, private-key: key.pem}`,
		`{type: vless, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, flow: xtls-rprx-vision, network: tcp, tls: true, servername: qualify.test, skip-cert-verify: true, client-fingerprint: chrome, udp: true}`},
	{"trojan-ws", "tcp", true, false,
		`{type: trojan, users: [{username: u, password: benchpass}], ws-path: /ws, certificate: cert.pem, private-key: key.pem}`,
		`{type: trojan, password: benchpass, network: ws, ws-opts: {path: /ws}, sni: qualify.test, skip-cert-verify: true, udp: true}`},
	{"trojan-grpc", "tcp", true, false,
		`{type: trojan, users: [{username: u, password: benchpass}], grpc-service-name: GunService, certificate: cert.pem, private-key: key.pem}`,
		`{type: trojan, password: benchpass, network: grpc, grpc-opts: {grpc-service-name: GunService}, sni: qualify.test, skip-cert-verify: true, udp: true}`},
	{"anytls-reality", "tcp", true, false,
		`{type: anytls, users: {u: benchpass}, reality-config: {dest: "$dest", private-key: "_XAwPVjSug66ftdLJFBY0139Am4bSDNd29sSJFhgAfE", short-id: ["0123456789abcdef"], server-names: [qualify.test]}}`,
		`{type: anytls, password: benchpass, sni: qualify.test, client-fingerprint: chrome, reality-opts: {public-key: "JQ350_bahlQUB5YGxRmmvXdR__cz8xtUN1dsbMJQrwE", short-id: "0123456789abcdef"}, udp: true, skip-cert-verify: true}`},
	{"snell4", "tcp", true, false,
		`{type: snell, psk: benchpsk123456, version: 4}`,
		`{type: snell, psk: benchpsk123456, version: 4, udp: true}`},
	{"snell5", "tcp", true, false,
		`{type: snell, psk: benchpsk123456, version: 5}`,
		`{type: snell, psk: benchpsk123456, version: 5, udp: true}`},
	{"snell-obfs", "tcp", true, false,
		`{type: snell, psk: benchpsk123456, version: 3, obfs-opts: {mode: http, host: qualify.test}}`,
		`{type: snell, psk: benchpsk123456, version: 3, obfs-opts: {mode: http, host: qualify.test}, udp: true}`},
	{"hy2-obfs", "udp", true, false,
		`{type: hysteria2, users: {u: benchpass}, obfs: salamander, obfs-password: obfspass, certificate: cert.pem, private-key: key.pem}`,
		`{type: hysteria2, password: benchpass, obfs: salamander, obfs-password: obfspass, sni: qualify.test, skip-cert-verify: true}`},
	{"hy2-brutal", "udp", true, false,
		`{type: hysteria2, users: {u: benchpass}, certificate: cert.pem, private-key: key.pem}`,
		`{type: hysteria2, password: benchpass, up: 500, down: 500, sni: qualify.test, skip-cert-verify: true}`},
	{"tuic-cubic", "udp", true, false,
		`{type: tuic, users: {ec362ed3-8bfc-4f0a-ad85-4240c71c55e0: benchpass}, certificate: cert.pem, private-key: key.pem, congestion-controller: cubic, alpn: [h3]}`,
		`{type: tuic, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, password: benchpass, sni: qualify.test, skip-cert-verify: true, alpn: [h3], congestion-controller: cubic}`},
	{"tuic-newreno", "udp", true, false,
		`{type: tuic, users: {ec362ed3-8bfc-4f0a-ad85-4240c71c55e0: benchpass}, certificate: cert.pem, private-key: key.pem, congestion-controller: new_reno, alpn: [h3]}`,
		`{type: tuic, uuid: ec362ed3-8bfc-4f0a-ad85-4240c71c55e0, password: benchpass, sni: qualify.test, skip-cert-verify: true, alpn: [h3], congestion-controller: new_reno}`},
	{"mieru-udp", "udp", false, false,
		`{type: mieru, transport: UDP, users: {u: benchpass}}`,
		`{type: mieru, transport: UDP, username: u, password: benchpass}`},
	{"socks5", "tcp", true, true,
		`{type: socks, users: [{username: u, password: benchpass}], udp: true}`,
		`{type: socks5, username: u, password: benchpass, udp: true}`},
	{"http", "tcp", false, false,
		`{type: http, users: [{username: u, password: benchpass}]}`,
		`{type: http, username: u, password: benchpass}`},
	{"trusttunnel", "tcp", true, true,
		`{type: trusttunnel, users: [{username: u, password: benchpass}], certificate: cert.pem, private-key: key.pem, network: [tcp, udp], congestion-controller: bbr}`,
		`{type: trusttunnel, username: u, password: benchpass, sni: qualify.test, skip-cert-verify: true, udp: true}`},
	{"trusttunnel-quic", "udp", true, true,
		`{type: trusttunnel, users: [{username: u, password: benchpass}], certificate: cert.pem, private-key: key.pem, network: [tcp, udp], congestion-controller: bbr}`,
		`{type: trusttunnel, username: u, password: benchpass, sni: qualify.test, skip-cert-verify: true, udp: true, quic: true, congestion-controller: bbr}`},
	{"shadowquic", "udp", true, false,
		`{type: shadowquic, users: [{username: u, password: benchpass}], jls-upstream: {addr: "$dest"}, congestion-controller: bbr}`,
		`{type: shadowquic, username: u, password: benchpass, sni: qualify.test, congestion-controller: bbr, skip-cert-verify: true}`},
}
