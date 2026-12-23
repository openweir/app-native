import { expect, open, test, type App } from "nsh/test";

export function networkTests(platform: "ios" | "android") {
  const ios = platform === "ios";
  const switches = !ios;
  const launch = (options: { locale?: string; tab?: number; samples?: boolean } = {}) => open("./App.tsx", { platform,
    width: platform === "ios" ? 390 : 412, height: 844, safeArea: { top: platform === "ios" ? 54 : 24, bottom: platform === "ios" ? 34 : 24, left: 0, right: 0 },
    locale: options.locale ?? "zh-CN", clock: {}, colorScheme: "light",
    host: { params: options.samples === false ? { tab: options.tab ?? 5 } : { samples: true, tab: options.tab ?? 5 } } });
  const settle = (app: App, ms = 500) => app.clock!.runFor(ms);
  async function entry(title: string, options?: Parameters<typeof launch>[0]) {
    const app = await launch(options);
    await settle(app, 300);
    await app.press(`label:${title}`);
    await settle(app);
    return app;
  }
  async function choose(app: App, row: string, option: string) {
    await app.press(`label:${row}`);
    await settle(app);
    await app.press(`label:${option}`);
    await settle(app);
  }

  test("组网 and 链式出口 are groups of 设置: each network and exit is a row saying how it is", async () => {
    const app = await launch();
    await settle(app, 300);
    for (const text of ["组网", "链式出口", "Tailscale", "WARP", "在线", "已就绪"]) expect(app.texts()).toContain(text);
    for (const text of ["ZeroTier", "EasyTier", "VPN Gate", "等待授权"]) expect(app.texts().includes(text)).toBe(!ios);
    await app.press("label:Tailscale");
    await settle(app);
    expect(app.value("label:名称")).toBe("家里");
    for (const text of ["启用", "在线", "地址", "100.101.12.4", "4 台", "删除网络"]) expect(app.texts()).toContain(text);
  });

  test("Tailscale: the form checks itself, keeps D68's options, and joins with a key from the switch on top", async () => {
    const app = await entry("Tailscale", { samples: false });
    for (const text of ["启用", "登录方式", "认证密钥", "控制服务器 URL", "经由", "低电量模式", "出口节点", "始终使用 DERP", "使用 Tailscale 子网"])
      expect(app.texts()).toContain(text);
    for (const text of ["重置 Tailscale 标识", "删除网络", "状态"]) expect(app.texts()).not.toContain(text);
    expect(app.value("label:名称")).toBe("Tailscale");
    if (switches) {
      await app.press("label:启用");
      await settle(app);
      expect(app.texts()).toContain("请填写认证密钥");
      expect(app.accessibility("label:启用")?.checked).toBe("false");
    }
    await app.clear("label:名称");
    await app.press("id:network-save");
    expect(app.texts()).toContain("请填写名称");
    await app.type("label:名称", "实验室");
    await app.press("id:network-save");
    expect(app.texts()).toContain("请填写认证密钥");
    await app.type("label:认证密钥", "tskey-auth-abc123");
    await app.type("label:控制服务器 URL", "http://hs.example");
    await app.press("id:network-save");
    expect(app.texts()).toContain("填写 https:// 开头的地址");
    await app.clear("label:控制服务器 URL");
    await app.type("label:控制服务器 URL", "https://hs.example");
    await choose(app, "登录方式", "浏览器登录");
    expect(app.count("label:认证密钥")).toBe(0);
    await choose(app, "登录方式", "认证密钥");
    expect(app.value("label:认证密钥")).toBe("tskey-auth-abc123");
    await app.type("label:出口节点", "nas");
    if (switches) {
      for (const option of ["低电量模式", "始终使用 DERP", "使用 Tailscale 子网"]) await app.press(`label:${option}`);
      await app.press("label:启用");
      await settle(app);
      expect(app.texts()).toContain("正在连接");
    } else {
      await app.press("id:network-save");
      await settle(app);
      expect(app.texts()).toContain("正在连接");
      await settle(app, 1500);
      await app.press("label:Tailscale");
    }
    await settle(app, 1500);
    for (const text of ["在线", "地址", "1 台", "重置 Tailscale 标识", "删除网络"]) expect(app.texts()).toContain(text);
    expect(app.value("label:名称")).toBe("实验室");
    expect(app.value("label:出口节点")).toBe("nas");
    expect(app.value("label:控制服务器 URL")).toBe("https://hs.example");
    if (switches) {
      expect(app.accessibility("label:低电量模式")?.checked).toBe("false");
      expect(app.accessibility("label:始终使用 DERP")?.checked).toBe("true");
      expect(app.accessibility("label:使用 Tailscale 子网")?.checked).toBe("false");
    }
  });

  test("a browser sign-in waits, then signs in; off keeps the network; resetting the identity and deleting ask first", async () => {
    const app = await entry("Tailscale", { samples: false });
    await app.clear("label:名称");
    await app.type("label:名称", "笔记本");
    await choose(app, "登录方式", "浏览器登录");
    await app.press("id:network-save");
    await settle(app, 1500);
    expect(app.texts()).toContain("等待登录");
    await app.press("label:Tailscale");
    await settle(app);
    expect(app.texts()).toContain("在浏览器里登录 Tailscale 后连上。");
    await app.press("id:network-sign-in");
    await settle(app, 1500);
    expect(app.texts()).toContain("在线");
    expect(app.texts()).toContain("启用");
    if (switches) {
      await app.press("label:启用");
      await settle(app);
      expect(app.texts()).toContain("已停用");
      expect(app.texts()).toContain("停用时离开这个网络，设置与登录都保留。");
      await app.press("label:启用");
      expect(app.texts()).toContain("正在连接");
      await settle(app, 1500);
      expect(app.texts()).toContain("等待登录");
    }
    await app.press("label:重置 Tailscale 标识");
    await settle(app, 300);
    expect(app.texts()).toContain("重置 Tailscale 标识？");
    await app.press("label:取消");
    await settle(app, 300);
    expect(app.texts()).toContain(switches ? "等待登录" : "在线");
    await app.press("label:重置 Tailscale 标识");
    await settle(app, 300);
    await app.press("label:重置");
    await settle(app, 300);
    expect(app.texts()).toContain("已停用");
    await app.press("label:删除网络");
    await settle(app, 300);
    expect(app.texts()).toContain("删除「笔记本」？");
    await app.press("label:删除");
    await settle(app);
    expect(app.texts()).not.toContain("等待登录");
    expect(app.texts()).toContain("关闭");
  });

  if (!ios) test("ZeroTier waits for approval with this device's node ID; EasyTier needs its peers; deleting asks first", async () => {
    const app = await entry("ZeroTier", { samples: false });
    expect(app.texts()).toContain("网络 ID");
    expect(app.texts()).not.toContain("低电量模式");
    expect(app.value("label:名称")).toBe("ZeroTier");
    await app.type("label:网络 ID", "123");
    await app.press("id:network-save");
    expect(app.texts()).toContain("填写 16 位的网络 ID（0–9、a–f）");
    await app.clear("label:网络 ID");
    await app.type("label:网络 ID", "8F2A91C3D04E5B17");
    await app.press("label:启用");
    await settle(app, 1700);
    expect(app.texts()).toContain("等待授权");
    expect(app.texts()).toContain("在 ZeroTier 的管理页里授权这台设备后连上。点按节点 ID 可以复制。");
    expect(app.value("label:网络 ID")).toBe("8f2a91c3d04e5b17");
    await app.press("id:network-node-id");
    expect(app.texts().some(text => text.includes("已复制本机节点 ID。"))).toBe(true);
    await app.back();
    await settle(app);
    await app.press("label:EasyTier");
    await settle(app, 300);
    await app.type("label:网络名称", "lab");
    await app.press("id:network-save");
    expect(app.texts()).toContain("请填写网络密钥");
    await app.type("label:网络密钥", "s3cret");
    await app.press("id:network-save");
    expect(app.texts()).toContain("至少填写一个节点地址，例如 tcp://public.example.com:11010");
    await app.type("label:节点地址", "tcp://public.example.com:11010");
    await app.press("id:network-save");
    await settle(app, 1700);
    expect(app.texts().filter(text => text === "在线").length).toBe(1);
    await app.press("label:EasyTier");
    await settle(app);
    expect(app.texts()).toContain("10.144.0.3");
    await app.press("label:删除网络");
    await settle(app, 300);
    expect(app.texts()).toContain("删除「EasyTier」？");
    await app.press("label:取消");
    await settle(app, 300);
    expect(app.texts()).toContain("删除网络");
    await app.press("label:删除网络");
    await settle(app, 300);
    await app.press("label:删除");
    await settle(app, 300);
    expect(app.texts()).not.toContain("在线");
  });

  test("WARP: its group, protocol and account; turning it off shows in 设置", async () => {
    const app = await entry("WARP");
    for (const text of ["已注册", "12 月 3 日注册 · 设备 4f2c91"]) expect(app.texts()).toContain(text);
    await choose(app, "协议", "WireGuard");
    expect(app.texts()).toContain("WireGuard");
    await choose(app, "经由", "国际流媒体");
    expect(app.texts()).toContain("国际流媒体");
    if (switches) await app.press("label:启用");
    await app.back();
    await settle(app);
    expect(app.shows(`id:exit-warp >> text:${switches ? "未启用" : "已就绪"}`)).toBe(true);
  });

  test("with nothing yet, each network and exit is off in 设置, its page starts with the switch, and WARP registers once it is on", async () => {
    const app = await launch({ samples: false });
    await settle(app, 300);
    expect(app.texts()).toContain("关闭");
    expect(app.texts()).toContain("未启用");
    await app.press("label:Tailscale");
    await settle(app);
    expect(app.texts()).toContain("启用");
    expect(app.texts()).not.toContain("删除网络");
    await app.back();
    await settle(app);
    await app.press("label:WARP");
    await settle(app);
    expect(app.texts()).toContain("未注册");
    expect(app.texts()).toContain("启用后自动注册一个免费账户。");
    if (switches) {
      await app.press("label:启用");
      expect(app.texts()).toContain("已注册");
    }
  });

  if (!ios) test("VPN Gate: the warning, its settings, the countries (one at least) and the servers in use", async () => {
    const app = await entry("VPN Gate");
    for (const text of ["换一个 IP，不保护隐私", "服务器 · 在用 3 台", "vpn-jp-118", "vpn-jp-204", "vpn-jp-311"]) expect(app.texts()).toContain(text);
    await app.press("label:启用");
    await choose(app, "服务器数量", "2 台");
    expect(app.texts()).toContain("服务器 · 在用 2 台");
    await choose(app, "分配方式", "只用一台");
    await choose(app, "经由", "节点选择");
    await app.press("label:日本");
    expect(app.texts()).toContain("至少选一个国家。");
    expect(app.accessibility("label:日本")?.selected).toBe(true);
    for (const selected of [true, false]) {
      await app.press("label:韩国");
      expect(app.accessibility("label:韩国")?.selected).toBe(selected);
    }
    await app.press("label:美国");
    expect(app.accessibility("label:美国")?.selected).toBe(true);
    await app.press("id:gate-refresh");
    expect(app.texts()).toContain("正在刷新…");
    await settle(app, 1000);
    expect(app.texts()).toContain("立即刷新");
    expect(app.texts()).toContain("vpn-jp-118");
    expect(app.texts()).not.toContain("vpn-kr-031");
    await app.back();
    await settle(app);
    expect(app.shows("id:exit-gate >> text:已就绪")).toBe(true);
    await app.press("id:exit-gate");
    await settle(app);
    expect(app.texts()).toContain("节点选择");
    for (const country of ["日本", "美国"]) expect(app.accessibility(`label:${country}`)?.selected).toBe(true);
  });

  test("a rule can send traffic to a network or a chained exit that is on (D105, as D124)", async () => {
    const app = await launch({ tab: 1 });
    await settle(app, 300);
    await app.press("id:rules-add");
    await settle(app);
    expect(app.count("label:家里")).toBe(1);
    expect(app.count("label:WARP 出口")).toBe(0);
    expect(app.count("label:办公室")).toBe(ios ? 0 : 1);
    expect(app.count("label:VPN Gate 出口")).toBe(0);
    await app.type("label:匹配内容", "home.example");
    await app.press("label:家里");
    await settle(app);
    await app.press("id:save-rule");
    await settle(app);
    expect(app.count("label:home.example，域名后缀，家里")).toBe(1);
    await app.press("id:plan-row");
    await settle(app);
    expect(app.accessibility("id:plan-default")?.label ?? "").not.toContain("当前");
    expect(app.accessibility("label:默认 - 1，自定义 · 75 条规则，当前")?.selected).toBe(true);
  });

  test("the node form lists every protocol but the mesh networks; on iOS what its kernel lacks is left out (D105, D205)", async () => {
    const app = await launch({ tab: 4 });
    await settle(app, 300);
    await app.press("label:添加");
    await settle(app);
    expect(app.texts().includes("OpenVPN")).toBe(!ios);
    for (const protocol of ["Tailscale", "ZeroTier", "EasyTier"]) expect(app.texts().includes(protocol)).toBe(false);
    expect(app.texts()).toContain("Sudoku");
    expect(app.enabled("label:Shadowsocks")).toBe(true);
    await app.press("label:Shadowsocks");
    await settle(app);
    await app.press("label:协议");
    await settle(app);
    expect(app.texts().includes("OpenVPN")).toBe(!ios);
    for (const protocol of ["Tailscale", "ZeroTier", "EasyTier"]) expect(app.texts().includes(protocol)).toBe(false);
    await app.back();
    await settle(app);
    await app.press("label:插件");
    await settle(app);
    expect(app.texts().includes("restls")).toBe(!ios);
    expect(app.enabled("label:shadow-tls")).toBe(true);
    await app.press("label:shadow-tls");
    await settle(app);
    expect(app.texts()).toContain("shadow-tls");
  });

  test("组网 and 链式出口 follow the language: English on an English device", async () => {
    const app = await launch({ locale: "en-US" });
    await settle(app, 300);
    for (const text of ["Networks", "Chained Exits", "Online", "Ready"]) expect(app.texts()).toContain(text);
    expect(app.texts()).not.toContain("组网");
    await app.press("label:Tailscale");
    await settle(app);
    for (const text of ["Enable", "Delete Network"]) expect(app.texts()).toContain(text);
    expect(app.texts()).not.toContain("删除网络");
  });
}
