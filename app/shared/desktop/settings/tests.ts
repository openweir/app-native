import { expect, open, test, type App, type Platform } from "nsh/test";

export const launch = (platform: Platform, params: Record<string, unknown> = {}) => open("./App.tsx", {
  platform, width: 1200, height: 820, locale: "zh-CN", clock: {}, colorScheme: "dark", host: { params: { samples: true, ...params } },
});

async function settings(platform: Platform, params: Record<string, unknown> = {}) {
  const app = await launch(platform, params);
  await app.press("label:设置");
  await app.clock!.runFor(600);
  return app;
}

const checked = (app: App, selector: string) => app.accessibility(selector)?.checked === "true";
const label = (app: App, selector: string) => app.accessibility(selector)?.label ?? "";

export function settingsTests(platform: Platform) {
  const back = (page: string, parent: string) => platform === "macos" ? "id:page-back" : `id:${page} >> label:${parent}`;

  test("settings: the page opens from the sidebar", async () => {
    const app = await settings(platform);
    expect(app.count("id:settings-page")).toBe(1);
  });

  test("settings: the switcher shows 通用, 连接 and 高级", async () => {
    const app = await settings(platform);
    await app.waitFor("id:settings-interface");
    await app.press("label:连接");
    await app.waitFor("id:settings-port");
    expect(app.layout("id:settings-port")!.height).toBe(platform === "macos" ? 36 : platform === "windows" ? 66 : 52);
    expect(app.shows("id:settings-interface")).toBe(false);
    await app.press("label:高级");
    await app.waitFor("id:settings-backup");
    expect(app.shows("id:settings-port")).toBe(false);
    await app.press("label:通用");
    await app.waitFor("id:settings-interface");
  });

  if (platform === "windows") test("settings: tray speed view follows the tray switch", async () => {
    const app = await settings(platform);
    const control = "id:settings-tray-rates";
    await app.waitFor(control);
    const initial = checked(app, control);
    await app.press(control);
    await app.waitUntil(() => checked(app, control) !== initial);
    await app.press("id:settings-tray");
    await app.waitUntil(() => !app.shows(control));
    await app.press("id:settings-tray");
    await app.waitFor(control);
    expect(checked(app, control)).toBe(!initial);
  });

  test("settings: a switch applies at once", async () => {
    const app = await settings(platform);
    expect(checked(app, "id:settings-login")).toBe(false);
    await app.press("id:settings-login");
    await app.waitUntil(() => checked(app, "id:settings-login"));
    await app.press("id:settings-login");
    await app.waitUntil(() => !checked(app, "id:settings-login"));
  });

  test("settings: choosing a language from its popup switches the app's language", async () => {
    const app = await settings(platform);
    await app.press("id:settings-language");
    await app.press("English");
    await app.waitFor("text:Interface");
    expect(app.shows("text:界面")).toBe(false);
    await app.press("id:settings-language");
    await app.press("简体中文");
    await app.waitFor("text:界面");
  });

  test("settings: IPv6 is automatic, IPv4 only or prefer IPv6", async () => {
    const app = await settings(platform);
    await app.press("label:连接");
    await app.waitFor("id:settings-ip-stack >> text:自动");
    await app.press("id:settings-ip-stack");
    await app.press("仅 IPv4");
    await app.waitFor("id:settings-ip-stack >> text:仅 IPv4");
    await app.press("id:settings-ip-stack");
    await app.press("优先 IPv6");
    await app.waitFor("id:settings-ip-stack >> text:优先 IPv6");
  });

  test("settings: the mixed port is checked before it is saved", async () => {
    const app = await settings(platform);
    await app.press("label:连接");
    await app.waitFor("id:settings-port");
    expect(app.value("id:settings-port")).toBe("7890");
    await app.clear("id:settings-port");
    await app.type("id:settings-port", "70000");
    await app.submit("id:settings-port");
    await app.waitFor("text:请输入 1–65535 之间的整数");
    await app.clear("id:settings-port");
    await app.submit("id:settings-port");
    await app.waitFor("text:请输入 1–65535 之间的整数");
    await app.type("id:settings-port", "8080");
    await app.submit("id:settings-port");
    await app.waitFor("text:请输入 1–65535 之间的整数", { state: "gone" });
    await app.press("label:通用");
    await app.press("label:连接");
    await app.waitFor("id:settings-port");
    expect(app.value("id:settings-port")).toBe("8080");
  });

  test("settings: the LAN login is saved when a field is left, and says why nothing is shared yet", async () => {
    const app = await settings(platform);
    const incomplete = "text:用户名和密码要一起填，补全前不共享";
    await app.press("label:连接");
    await app.waitFor("id:settings-lan");
    if (!checked(app, "id:settings-lan")) await app.press("id:settings-lan");
    await app.waitFor("id:settings-lan-user");
    await app.type("id:settings-lan-user", "a:b");
    expect(app.shows(incomplete)).toBe(false);
    await app.submit("id:settings-lan-user");
    await app.waitFor("text:用户名不能含冒号，两项都不能超过 255 字节");
    await app.clear("id:settings-lan-user");
    await app.type("id:settings-lan-user", "ann");
    await app.submit("id:settings-lan-user");
    await app.waitFor(incomplete);
    await app.type("id:field-密码", "secret");
    await app.submit("id:field-密码");
    await app.waitFor(incomplete, { state: "gone" });
    expect(app.value("id:settings-lan-user")).toBe("ann");
  });

  test("settings: DNS opens as a page, edits an entry in a dialog, and its crumb leads back", async () => {
    const app = await settings(platform);
    await app.press("label:连接");
    await app.press("id:settings-dns");
    await app.waitFor("id:settings-dns-page");
    await app.waitFor("text:境外域名");
    await app.press("label:添加到「引导 DNS」");
    await app.waitFor("id:settings-dns-entry");
    await app.type("label:IP 地址", "dns.example");
    await app.press("id:dialog-submit");
    await app.waitFor("text:只能填 IP 地址");
    await app.clear("label:IP 地址");
    await app.type("label:IP 地址", "1.1.1.1");
    await app.press("id:dialog-submit");
    await app.waitFor("id:settings-dns-entry", { state: "gone" });
    await app.waitFor("text:1.1.1.1");
    await app.press("label:添加到「境外域名」");
    await app.waitFor("id:settings-dns-entry");
    await app.type("label:服务器", "HTTPS://DNS.Google/dns-query");
    await app.press("id:dialog-submit");
    await app.waitFor("text:列表里已经有这一项");
    await app.clear("label:服务器");
    await app.type("label:服务器", "QUIC://DNS.AdGuard-DNS.com");
    await app.press("id:dialog-submit");
    await app.waitFor("text:quic://dns.adguard-dns.com");
    await app.press("id:settings-dns-page >> label:设置");
    await app.waitFor("id:settings-page");
    expect(app.shows("id:settings-port")).toBe(true);
  });

  test("settings: a sub-page row says its state and the page changes it", async () => {
    const app = await settings(platform);
    await app.press("label:连接");
    expect(app.shows("id:settings-udp >> text:开启")).toBe(true);
    await app.press("id:settings-udp");
    await app.waitFor("id:settings-udp-page");
    await app.press("id:settings-udp-forward");
    await app.press("id:settings-udp-page >> label:设置");
    await app.waitFor("id:settings-udp >> text:关闭");
  });

  test("settings: 组网 and 链式出口 list each kind with its status, and each opens its own page (D105)", async () => {
    const app = await settings(platform);
    await app.press("label:连接");
    expect(label(app, "id:settings-network-tailscale")).toBe("Tailscale，在线");
    expect(label(app, "id:settings-network-zerotier")).toBe("ZeroTier，等待授权");
    expect(label(app, "id:settings-network-easytier")).toBe("EasyTier，关闭");
    expect(label(app, "id:settings-exit-warp")).toBe("WARP，已就绪");
    expect(label(app, "id:settings-exit-gate")).toBe("VPN Gate，未启用");
    await app.press("id:settings-network-tailscale");
    await app.waitFor("id:settings-tailscale-page");
    expect(checked(app, "id:network-enabled")).toBe(true);
    expect(app.value("id:network-name")).toBe("家里");
    expect(app.shows("id:network-status >> text:在线")).toBe(true);
    expect(app.shows("id:network-address >> text:100.101.12.4")).toBe(true);
    await app.press("id:settings-tailscale-page >> label:设置");
    await app.waitFor("id:settings-page");
    expect(app.shows("id:settings-network-tailscale")).toBe(true);
  });

  test("settings: a new network starts from its switch, which stays off until the form is complete (D105)", async () => {
    const app = await settings(platform);
    await app.press("label:连接");
    await app.press("id:settings-network-easytier");
    await app.waitFor("id:settings-easytier-page");
    expect(app.value("id:network-name")).toBe("EasyTier");
    expect(app.count("id:network-remove")).toBe(0);
    await app.press("id:network-enabled");
    await app.waitFor("text:请填写网络名称");
    await app.waitFor("text:请填写网络密钥");
    expect(checked(app, "id:network-enabled")).toBe(false);
    expect(app.count("id:network-status")).toBe(0);
    await app.type("id:network-net", "lab");
    await app.type("id:network-secret", "lab-secret");
    await app.type("id:network-peers", "tcp://public.example.com:11010");
    await app.waitFor("text:请填写网络名称", { state: "gone" });
    await app.press("id:network-enabled");
    await app.clock!.runFor(300);
    expect(checked(app, "id:network-enabled")).toBe(true);
    expect(app.shows("id:network-status >> text:正在连接")).toBe(true);
    await app.clock!.runFor(1500);
    expect(app.shows("id:network-status >> text:在线")).toBe(true);
    expect(app.value("id:network-net")).toBe("lab");
    expect(app.count("id:network-remove")).toBe(1);
    await app.press("id:settings-easytier-page >> label:设置");
    await app.waitFor("id:settings-page");
    expect(label(app, "id:settings-network-easytier")).toBe("EasyTier，在线");
  });

  test("settings: a Tailscale network that signs in with the browser offers it on its page (D105)", async () => {
    const app = await settings(platform);
    await app.press("label:连接");
    await app.press("id:settings-network-tailscale");
    await app.waitFor("id:settings-tailscale-page");
    await app.press("id:network-login");
    await app.press("浏览器登录");
    await app.clock!.runFor(1500);
    expect(app.shows("id:network-status >> text:等待登录")).toBe(true);
    await app.waitFor("text:在浏览器里登录 Tailscale 后连上。");
    expect(app.count("id:network-key")).toBe(0);
    await app.press("id:network-sign-in");
    await app.waitFor("text:已在浏览器里打开登录页，登录后连上");
    await app.clock!.runFor(1500);
    expect(app.shows("id:network-status >> text:在线")).toBe(true);
    expect(app.count("id:network-sign-in")).toBe(0);
  });

  test("settings: a Tailscale network keeps D68's options as they change, turns off and resets its identity (D105)", async () => {
    const app = await settings(platform);
    await app.press("label:连接");
    await app.press("id:settings-network-tailscale");
    await app.waitFor("id:settings-tailscale-page");
    await app.type("id:network-exit", "nas");
    await app.submit("id:network-exit");
    await app.press("id:network-derp");
    await app.clock!.runFor(1500);
    expect(app.shows("id:network-status >> text:在线")).toBe(true);
    await app.press("id:network-enabled");
    await app.clock!.runFor(300);
    expect(app.shows("id:network-status >> text:已停用")).toBe(true);
    await app.press("id:network-enabled");
    await app.clock!.runFor(1500);
    expect(app.shows("id:network-status >> text:在线")).toBe(true);
    app.onDialog(dialog => dialog.title?.includes("Tailscale") ? "重置" : null);
    await app.press("id:network-reset");
    await app.clock!.runFor(300);
    expect(app.shows("id:network-status >> text:已停用")).toBe(true);
    expect(app.value("id:network-key")).toBe("");
    await app.press("id:settings-tailscale-page >> label:设置");
    await app.waitFor("id:settings-page");
    await app.press("id:settings-network-tailscale");
    await app.waitFor("id:settings-tailscale-page");
    expect(app.value("id:network-exit")).toBe("nas");
    expect(app.value("id:network-key")).toBe("");
    expect(checked(app, "id:network-derp")).toBe(true);
  });

  test("settings: deleting a network asks first, then leaves its empty form with the switch off (D105)", async () => {
    const app = await settings(platform);
    await app.press("label:连接");
    await app.press("id:settings-network-zerotier");
    await app.waitFor("id:settings-zerotier-page");
    expect(app.value("id:network-id")).toBe("8f2a91c3d04e5b17");
    expect(app.shows("id:network-node-id >> text:a1c93e70b2")).toBe(true);
    await app.press("id:network-copy");
    await app.waitFor("text:已复制本机 ID，请网络管理员授权这台设备");
    expect(app.clipboard()).toBe("a1c93e70b2");
    app.onDialog(() => "取消");
    await app.press("id:network-remove");
    await app.clock!.runFor(300);
    expect(app.count("id:network-remove")).toBe(1);
    const asked: string[] = [];
    app.onDialog(dialog => { asked.push(dialog.title ?? ""); return "删除"; });
    await app.press("id:network-remove");
    await app.clock!.runFor(300);
    expect(asked).toEqual(["删除「办公室」？"]);
    expect(app.count("id:network-remove")).toBe(0);
    expect(app.count("id:network-status")).toBe(0);
    expect(checked(app, "id:network-enabled")).toBe(false);
    expect(app.value("id:network-name")).toBe("ZeroTier");
    expect(app.value("id:network-id")).toBe("");
    await app.press("id:settings-zerotier-page >> label:设置");
    await app.waitFor("id:settings-page");
    expect(label(app, "id:settings-network-zerotier")).toBe("ZeroTier，关闭");
  });

  test("settings: WARP and VPN Gate turn on from their own pages (D105)", async () => {
    const app = await settings(platform);
    await app.press("label:连接");
    await app.press("id:settings-exit-warp");
    await app.waitFor("id:settings-warp-page");
    await app.press("id:warp-enabled");
    await app.waitUntil(() => !checked(app, "id:warp-enabled"));
    await app.press("id:settings-warp-page >> label:设置");
    await app.waitFor("id:settings-page");
    expect(label(app, "id:settings-exit-warp")).toBe("WARP，未启用");
    await app.press("id:settings-exit-warp");
    await app.waitFor("id:settings-warp-page");
    await app.press("id:warp-enabled");
    await app.waitUntil(() => checked(app, "id:warp-enabled"));
    await app.press("id:settings-warp-page >> label:设置");
    await app.waitFor("id:settings-page");
    expect(label(app, "id:settings-exit-warp")).toBe("WARP，已就绪");
    await app.press("id:settings-exit-gate");
    await app.waitFor("id:settings-gate-page");
    await app.press("label:日本");
    await app.waitFor("text:至少选一个国家");
    expect(checked(app, "id:gate-JP")).toBe(true);
    await app.press("label:美国");
    await app.press("id:gate-enabled");
    await app.clock!.runFor(400);
    expect(checked(app, "id:gate-enabled")).toBe(true);
    await app.waitFor("text:服务器 · 在用 5 台");
    await app.press("id:settings-gate-page >> label:设置");
    await app.waitFor("id:settings-page");
    expect(label(app, "id:settings-exit-gate")).toBe("VPN Gate，已就绪");
  });

  test("settings: resetting all settings asks first, then puts them back", async () => {
    const app = await settings(platform);
    await app.press("id:settings-login");
    await app.waitUntil(() => checked(app, "id:settings-login"));
    await app.press("label:高级");
    await app.press("id:settings-reset");
    await app.waitFor("id:settings-reset-page");
    app.onDialog(() => "取消");
    await app.press("id:settings-reset-settings");
    await app.clock!.runFor(300);
    expect(app.shows("id:settings-reset-page")).toBe(true);
    const asked: string[] = [];
    app.onDialog(dialog => { asked.push(dialog.title ?? ""); return "还原"; });
    await app.press("id:settings-reset-settings");
    await app.waitFor("text:已还原所有设置");
    expect(asked).toEqual(["还原所有设置？"]);
    await app.waitFor("id:settings-page");
    await app.press("label:通用");
    await app.waitFor("id:settings-login");
    expect(checked(app, "id:settings-login")).toBe(false);
  });

  test("settings: 检查更新 offers the new version with its notes; it waits, skips, or installs", async () => {
    const app = await settings(platform);
    await app.press("id:settings-check");
    await app.clock!.runFor(400);
    await app.waitFor("id:update-dialog");
    await app.waitFor("text:OpenWeir 1.1.0 已发布，你现在用的是 1.0.0。");
    await app.waitFor("text:新功能");
    await app.waitFor("text:Dragging a row no longer opens it");
    await app.press(`label:${platform === "macos" ? "稍后提醒" : "稍后"}`);
    await app.clock!.runFor(400);
    expect(app.shows("id:update-dialog")).toBe(false);
    await app.waitFor("text:OpenWeir 1.1.0 可以更新");
    await app.press("id:settings-check");
    await app.clock!.runFor(400);
    await app.waitFor("id:update-dialog");
    if (platform === "macos") {
      await app.press("label:安装更新");
      await app.waitFor("text:安装并重新启动");
      expect(app.shows("id:update-skip")).toBe(false);
      await app.press("label:安装并重新启动");
      await app.clock!.runFor(400);
      expect(app.shows("id:update-dialog")).toBe(false);
      await app.press("id:settings-check");
      await app.waitFor("text:已是最新版本");
    } else {
      expect(app.shows("label:下载更新")).toBe(true);
      await app.press("id:update-skip");
      await app.clock!.runFor(400);
      expect(app.shows("id:update-dialog")).toBe(false);
    }
  });

  test("settings: 关于 OpenWeir copies a URL scheme and opens the release notes", async () => {
    const app = await settings(platform);
    await app.press("id:settings-open-about");
    await app.waitFor("id:settings-about");
    await app.press("label:复制 openweir://connect");
    await app.waitFor("text:已复制");
    expect(app.clipboard()).toBe("openweir://connect");
    await app.press("id:settings-about-notes");
    await app.waitFor("id:settings-notes");
    await app.waitFor("text:Pick the fastest node the first time global mode is on");
    await app.press(back("settings-notes", "关于 OpenWeir"));
    await app.waitFor("id:settings-about");
    await app.press(back("settings-about", "设置"));
    await app.waitFor("id:settings-page");
  });

  test("settings: VPN 与隐私 opens from 通用 and from 关于, and goes back to the page it came from", async () => {
    const app = await settings(platform);
    const read = async () => {
      await app.waitFor("id:settings-privacy");
      for (const section of ["你的流量", "记录与日志", "其他服务", "本机 IP 所在地"]) expect(app.texts()).toContain(section);
      expect(app.texts()).toContain(platform === "macos" ? "OpenWeir 使用 Apple 的 Network Extension 框架在本机建立 VPN 隧道。" : "OpenWeir 在本机建立隧道或本地代理。");
      expect(app.count(`id:settings-privacy-system >> id:${platform === "macos" ? "settings-deactivate" : "settings-restart"}`)).toBe(1);
    };
    await app.press("id:settings-open-privacy");
    await read();
    await app.press(back("settings-privacy", "设置"));
    await app.waitFor("id:settings-page");
    await app.press("id:settings-open-about");
    await app.waitFor("id:settings-about");
    await app.press("id:settings-about-privacy");
    await read();
    await app.press(back("settings-privacy", "关于 OpenWeir"));
    await app.waitFor("id:settings-about");
  });

  if (platform === "linux") test("settings: the primary menu opens 关于 OpenWeir", async () => {
    const app = await launch(platform);
    await app.clock!.runFor(600);
    await app.press("label:主菜单");
    await app.chooseMenuItem("关于 OpenWeir");
    await app.waitFor("id:settings-about");
  });

  test("settings: a backup opened with the app asks to merge or replace, on 高级", async () => {
    const app = await settings(platform, { restore: "/Users/someone/Downloads/openweir-2026-12-12.owbak" });
    await app.waitFor("id:settings-restore");
    await app.waitFor("text:openweir-2026-12-12.owbak");
    expect(app.shows("id:settings-backup")).toBe(true);
    await app.press("label:替换");
    app.onDialog(() => "替换");
    await app.press("id:dialog-submit");
    await app.waitFor("text:已恢复备份");
    expect(app.shows("id:settings-restore")).toBe(false);
  });
}
