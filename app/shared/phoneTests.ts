import { expect, open, test } from "nsh/test";
import { cities, nodes } from "./fixtures/home";
import { templateRules } from "./fixtures/rules";
import { homeStrings } from "./zh";
import { nodeLabel } from "./home/label";

export function phoneTests(platform: "ios" | "android") {
  const zh = homeStrings.zh;
  const en = homeStrings.en;
  const launch = (locale = "zh-CN", params: Record<string, unknown> = {}) => open("./App.tsx", { platform, width: platform === "ios" ? 390 : 412, height: 844,
    safeArea: { top: platform === "ios" ? 54 : 24, bottom: platform === "ios" ? 34 : 24, left: 0, right: 0 },
    locale, clock: {}, colorScheme: "light", host: { params: { samples: true, ...params } } });

  test("a link connects at once but asks before it disconnects", async () => {
    const app = await launch();
    await app.clock!.runFor(300);
    await app.openWithUrl("openweir://connect");
    await app.clock!.runFor(1200);
    expect(app.texts()).toContain(zh.title.on);
    await app.openWithUrl("openweir://disconnect");
    await app.waitFor("text:断开 OpenWeir？");
    await app.press("label:保持连接");
    await app.clock!.runFor(500);
    expect(app.shows("text:断开 OpenWeir？")).toBe(false);
    expect(app.texts()).toContain(zh.title.on);
    await app.openWithUrl("openweir://toggle");
    await app.waitFor("text:断开 OpenWeir？");
    await app.press("id:confirm-sheet-confirm");
    await app.clock!.runFor(1200);
    expect(app.texts()).toContain(zh.title.off);
    expect(app.shows("text:断开 OpenWeir？")).toBe(false);
  });

  test("关于's 检查更新 offers the new version with its notes; 稍后 puts it away and 跳过这个版本 skips it", async () => {
    const app = await launch("zh-CN", { tab: 5 });
    await app.clock!.runFor(300);
    await app.press("label:关于");
    await app.clock!.runFor(500);
    await app.press("id:settings-check-update");
    await app.clock!.runFor(500);
    await app.waitFor("text:发现新版本");
    await app.waitFor("text:OpenWeir 1.1.0 已发布，你现在用的是 1.0.0。");
    await app.waitFor("text:Dragging a row no longer opens it");
    expect(app.shows(`label:${platform === "ios" ? "前往 App Store" : "下载并安装"}`)).toBe(true);
    await app.press("label:稍后");
    await app.clock!.runFor(500);
    expect(app.shows("text:发现新版本")).toBe(false);
    await app.waitFor("text:新版本 1.1.0");
    await app.press("id:settings-check-update");
    await app.clock!.runFor(500);
    await app.waitFor("text:发现新版本");
    if (platform === "android") {
      await app.press("label:下载并安装");
      await app.waitFor("text:正在下载… 42%");
      await app.press("label:取消");
      await app.clock!.runFor(300);
      expect(app.texts()).not.toContain("正在下载… 42%");
    }
    await app.press("label:跳过这个版本");
    await app.clock!.runFor(500);
    expect(app.shows("text:发现新版本")).toBe(false);
  });

  if (platform === "android") test("代理共享 opens with the login in the fields, and not with one it refuses", async () => {
    const app = await launch("zh-CN", { tab: 5 });
    await app.clock!.runFor(300);
    await app.press("text:代理 >> nth=0");
    await app.clock!.runFor(500);
    await app.press("text:代理共享 >> nth=1");
    await app.clock!.runFor(500);
    const toggle = "role:switch >> nth=0";
    const shared = () => app.accessibility(toggle)?.checked === "true";
    expect(shared()).toBe(false);
    await app.type("label:用户名", "a:b");
    await app.press(toggle);
    await app.clock!.runFor(500);
    expect(shared()).toBe(false);
    expect(app.texts()).toContain("用户名不能含冒号，两项都不能超过 255 字节");
    await app.clear("label:用户名");
    await app.type("label:用户名", "ann");
    await app.press(toggle);
    await app.clock!.runFor(500);
    expect(shared()).toBe(true);
    expect(app.texts()).toContain("用户名和密码要一起填，补全前不共享");
    await app.type("label:密码", "secret");
    await app.setLifecycle("background");
    await app.setLifecycle("active");
    expect(app.texts()).toContain("设置后，连接代理需要这组用户名与密码。");
  });

  test("globe pushes nodes; back and a global node return to the same home", async () => {
    const app = await launch();
    await app.press(`id:nodes`);
    await app.clock!.runFor(500);
    expect(app.texts()).toContain(zh.groups[0]);
    await app.back();
    await app.clock!.runFor(500);
    await app.press(`label:${zh.modes.global}`);
    await app.press(`id:nodes`);
    await app.clock!.runFor(500);
    expect(app.texts()).not.toContain("GLOBAL");
    expect(app.texts()).not.toContain(zh.groups[0]);
    await app.type(`label:${zh.search}`, cities[0]);
    await app.press(`text:${cities[0]} 01 >> nth=0`);
    await app.clock!.runFor(500);
    await app.back();
    await app.clock!.runFor(500);
    expect(app.texts()).toContain(`${cities[0]} 01`);
    expect(app.layout("id:connect")?.clipped).toBe(false);
  });

  test("modes and speed tests work whether or not connected (D25)", async () => {
    const app = await launch();
    for (const mode of Object.values(zh.modes)) expect(app.accessibility(`label:${mode}`)?.disabled).toBe(false);
    await app.press(`id:nodes`);
    await app.clock!.runFor(500);
    expect(app.accessibility(`label:${zh.test}`)?.disabled).not.toBe(true);
  });

  test("the map's exit labels name the node in use with its latency", async () => {
    const app = await launch();
    await app.press("id:connect");
    await app.clock!.runFor(1000);
    const tokyo = `label:${zh.mapRegion(`${cities[1]} 03`, "48 ms")}`;
    expect(app.shows(tokyo)).toBe(true);
    await app.press(`label:${zh.modes.global}`);
    await app.clock!.runFor(300);
    expect(app.shows(tokyo)).toBe(true);
    expect(app.shows(`label:${zh.mapRegion(`${cities[0]} 01`, "32 ms")}`)).toBe(false);
  });

  test("cancel, change mode, select a timeout and recover", async () => {
    const app = await launch();
    await app.press("id:connect");
    await app.press("id:connect");
    await app.clock!.runFor(1000);
    expect(app.texts()).toContain(zh.title.off);
    await app.press("id:connect");
    await app.clock!.runFor(1000);
    await app.press(`label:${zh.modes.global}`);
    await app.press(`id:nodes`);
    await app.clock!.runFor(500);
    await app.type(`label:${zh.search}`, cities[3]);
    await app.press(`text:${cities[3]} 01`);
    await app.clock!.runFor(500);
    await app.back();
    await app.clock!.runFor(1000);
    expect(app.texts().some(text => text.includes(zh.unreachable(`${cities[3]} 01`)))).toBe(true);
    expect(app.texts().some(text => text.includes(zh.noReply))).toBe(true);
  });

  test("a region of one node is listed as that node, a region of more keeps its row, and the node's row picks it in place", async () => {
    const app = await launch();
    await app.press("id:nodes");
    await app.clock!.runFor(500);
    await app.press(`text:${zh.groups[0]}`);
    await app.clock!.runFor(500);
    expect(app.count(`text:${zh.count(3)}`)).toBe(1);
    expect(app.count(`text:${zh.count(2)}`)).toBe(1);
    expect(app.count(`text:${zh.count(1)}`)).toBe(0);
    const singapore = `label:${nodes[5].name}，${nodes[5].protocol}`;
    expect(app.accessibility(singapore)?.selected).toBe(false);
    await app.press(singapore);
    await app.clock!.runFor(500);
    expect(app.accessibility(singapore)?.selected).toBe(true);
    expect(app.texts()).toContain(zh.count(3));
  });

  test("the nodes page heads its list with its groups and nodes, in Chinese and English", async () => {
    const app = await launch();
    await app.press("id:nodes");
    await app.clock!.runFor(500);
    expect(app.texts().some(text => /^5 个策略组 · \d+ 个节点$/.test(text))).toBe(true);
    await app.back();
    await app.clock!.runFor(500);
    await app.press("id:connect");
    await app.clock!.runFor(1000);
    await app.press(`label:${zh.modes.global}`);
    await app.press("id:nodes");
    await app.clock!.runFor(500);
    expect(app.texts().some(text => /^\d+ 个节点$/.test(text))).toBe(true);
    const english = await launch("en-US");
    await english.press("id:nodes");
    await english.clock!.runFor(500);
    expect(english.texts().some(text => /^5 policy groups · \d+ nodes$/.test(text))).toBe(true);
  });

  test("the home follows the language: English on an English device", async () => {
    const app = await launch("en-US");
    await app.waitFor(`text:${en.action.off}`);
    expect(app.texts()).toContain(en.title.off);
    expect(app.texts()).not.toContain(zh.action.off);
  });

  test("a subscription's node opens for editing, keeps its edits on this device, is marked, and restores the subscription's settings", async () => {
    const app = await launch("zh-CN", { tab: 4 });
    await app.press("id:expand-provider:Example Cloud:0");
    const edit = () => app.press(`label:${nodeLabel(nodes[0].name)} >> nth=0`);
    await edit();
    await app.waitUntil(() => app.value(`label:${zh.serverRow}`) === "hk-01.example.net");
    expect(app.texts().some(text => text.startsWith("这个节点来自订阅「") && !text.startsWith("这个节点来自订阅「」"))).toBe(true);
    expect(app.shows(`label:${zh.deleteNode}`)).toBe(false);
    expect(app.shows(`label:${zh.restoreNode}`)).toBe(false);
    await app.clear(`label:${zh.serverRow}`);
    await app.type(`label:${zh.serverRow}`, "hk-edit.example.net");
    await app.press("id:save-node");
    await app.waitFor(`text:${nodes[0].protocol} · ${zh.editedNode}`);
    await edit();
    await app.waitUntil(() => app.value(`label:${zh.serverRow}`) === "hk-edit.example.net");
    await app.press(`label:${zh.restoreNode}`);
    await app.press(`label:${zh.restoreNodeTitle(nodes[0].name)} >> label:${zh.restoreAction}`);
    await app.waitFor(`text:${nodes[0].protocol} · ${zh.editedNode}`, { state: "gone" });
    await edit();
    await app.waitUntil(() => app.value(`label:${zh.serverRow}`) === "hk-01.example.net");
  });

  test("a subscription's row expands every node in place, and swiped either way it uncovers its actions", async () => {
    const app = await launch("zh-CN", { tab: 4 });
    const row = "label:Clash 配置，24 个节点，↑:4.06G,↓:34.14G,总量:200.00G,到期:2026-12-31";
    expect(app.count("id:node-source:main-0")).toBe(0);
    await app.press("id:expand-source:main");
    await app.waitFor("id:node-source:main-23");
    await app.drag(row, { x: -120 });
    await app.waitFor("label:Clash 配置 详情");
    await app.waitFor("label:Clash 配置 删除");
    await app.drag(row, { x: 200 });
    await app.waitFor("label:Clash 配置 测速");
    await app.waitFor("label:Clash 配置 更新");
  });

  test("a node added by hand by its protocol opens for editing, saves and deletes after asking", async () => {
    const app = await launch("zh-CN", { tab: 4 });
    await app.press("id:add-subscription");
    await app.press("text:Trojan");
    await app.type(`label:${zh.nameRow}`, "家里");
    await app.type(`label:${zh.serverRow}`, "home.example.net");
    await app.type("label:密码", "example-password");
    await app.press("id:save-node");
    await app.waitFor("id:expand-source:manual");
    await app.press("id:expand-source:manual");
    await app.press("label:家里 >> nth=0");
    await app.waitUntil(() => app.value(`label:${zh.serverRow}`) === "home.example.net");
    expect(app.enabled("id:save-node")).toBe(false);
    await app.clear(`label:${zh.nameRow}`);
    await app.type(`label:${zh.nameRow}`, "家里 2");
    await app.press("id:save-node");
    await app.waitFor("text:家里 2");
    await app.press("label:家里 2 >> nth=0");
    await app.waitUntil(() => app.value(`label:${zh.nameRow}`) === "家里 2");
    await app.press("id:delete-node");
    await app.press(`label:${zh.deleteNodeTitle("家里 2")} >> label:${zh.deleteNode}`);
    await app.waitFor("id:expand-source:manual", { state: "gone" });
  });

  test("single-line subscription inputs fill their row while editing", async () => {
    const app = await launch("zh-CN", { tab: 4 });
    await app.press("id:add-subscription");
    await app.waitFor("id:link-url");
    expect(app.layout("id:link-url")!.height).toBe(52);
    await app.type("id:link-url", "https://example.org/s/example");
    expect(app.layout("id:link-url")!.height).toBe(52);
    expect(app.layout("id:link-name")!.height).toBe(52);
  });

  test("Tailscale, ZeroTier and EasyTier are not offered as new nodes (D205)", async () => {
    const app = await launch("zh-CN", { tab: 4 });
    await app.press("id:add-subscription");
    await app.waitFor("text:Trojan");
    for (const protocol of ["Tailscale", "ZeroTier", "EasyTier"]) expect(app.texts().includes(protocol)).toBe(false);
  });

  // A headless iOS run uncovers a row's swipe actions without letting a press reach them.
  if (platform === "android") test("a subscription's Tailscale, ZeroTier and EasyTier nodes are skipped with one notice each (D205)", async () => {
    const app = await launch("zh-CN", { tab: 4 });
    await app.press("id:add-subscription");
    await app.type("id:link-url", "https://work.example.com/s/mesh");
    await app.press("id:import-link");
    await app.waitFor("id:expand-source:external-1");
    await app.drag("text:work.example.com >> nth=0", { x: -120 });
    await app.press("label:work.example.com 详情");
    await app.waitFor(`text:家里 · ${zh.meshNodeSkipped}\n公司 · ${zh.meshNodeSkipped}`);
  });

  test("IPv6 is chosen from automatic, IPv4 only and prefer IPv6, each option saying what it does", async () => {
    const app = await launch("zh-CN", { tab: 5 });
    await app.press("text:IPv6");
    await app.waitFor("text:只用 IPv4：不解析 IPv6 地址，IPv6 连接立即拒绝");
    await app.press("text:仅 IPv4");
    await app.clock!.runFor(400);
    await app.waitFor("text:仅 IPv4");
    await app.press("text:IPv6");
    await app.press("text:优先 IPv6");
    await app.clock!.runFor(400);
    await app.waitFor("text:优先 IPv6");
  });

  const label = (app: Awaited<ReturnType<typeof launch>>, selector: string) => app.accessibility(selector)?.label ?? "";

  test("a new plan starts from the chosen source and, left unnamed, is named after it; a blank plan keeps one rule", async () => {
    const app = await launch("zh-CN", { tab: 1 });
    await app.press("id:plan-row");
    await app.press("id:plan-new");
    await app.press("text:基于");
    await app.press("text:Clash 配置");
    await app.clock!.runFor(400);
    expect(app.value("label:方案名称")).toBe("");
    await app.press("id:save-plan");
    await app.waitFor("text:Clash 配置 - 1");
    await app.press("id:plan-new");
    await app.press("text:基于");
    await app.press("text:空白方案");
    await app.clock!.runFor(400);
    await app.type("label:方案名称", "从零开始");
    await app.press("label:飞机");
    await app.press("id:save-plan");
    await app.press("text:从零开始");
    await app.back();
    await app.waitFor("text:规则 · 1");
  });

  test("the rule search tests a website, and a miss offers a rule for it that goes just before 其他流量", async () => {
    const app = await launch("zh-CN", { tab: 1 });
    await app.type("id:rule-search", "example.com:22");
    await app.waitFor("text:命中第 1 条「目标端口 22」");
    await app.clear("id:rule-search");
    await app.type("id:rule-search", "openweir-rules.test");
    await app.waitFor("text:走「其他流量」");
    await app.press("id:rule-create");
    await app.press("id:save-rule");
    await app.waitFor(`text:命中第 ${templateRules.length} 条「openweir-rules.test」`);
    expect(label(app, `id:rule-${templateRules.length - 1}`)).toBe("openweir-rules.test，命中 · 域名后缀，节点选择");
    expect(label(app, "id:rule-0")).toBe("目标端口 22，端口，直连");
  });

  test("a rule set's second line counts its rules, and the rule a website meets says so", async () => {
    const app = await launch("zh-CN", { tab: 1 });
    expect(label(app, "id:rule-1")).toBe("广告，128,405 条，广告拦截");
    await app.type("id:rule-search", "doubleclick.net");
    await app.waitFor("text:命中第 2 条「广告」");
    expect(label(app, "id:rule-1")).toBe("广告，命中 · 128,405 条，广告拦截");
    const english = await launch("en-US", { tab: 1 });
    expect(label(english, "id:rule-1")).toBe("Ads, 128,405 rules, Ad Blocking");
    await english.type("id:rule-search", "doubleclick.net");
    await english.waitFor("text:Matches rule 2, “Ads”");
    expect(label(english, "id:rule-1")).toBe("Ads, Matched · 128,405 rules, Ad Blocking");
  });

  test("a rule's details route it at once, and deleting it can be undone for five seconds", async () => {
    const app = await launch("zh-CN", { tab: 1 });
    expect(label(app, "id:rule-0")).toBe("目标端口 22，端口，直连");
    await app.press("id:rule-0");
    await app.waitFor("text:第 1 条");
    await app.press("text:节点选择");
    await app.back();
    await app.waitUntil(() => label(app, "id:rule-0") === "目标端口 22，端口，节点选择");
    await app.press("id:rule-0");
    await app.press("id:delete-rule");
    await app.waitFor("text:已删除「目标端口 22」");
    await app.press("label:撤销");
    await app.waitUntil(() => label(app, "id:rule-0") === "目标端口 22，端口，节点选择");
    await app.press("id:rule-0");
    await app.press("id:delete-rule");
    await app.waitFor("text:已删除「目标端口 22」");
    await app.wait(5500);
    await app.waitFor("text:已删除「目标端口 22」", { state: "gone" });
    expect(label(app, "id:rule-0")).not.toContain("目标端口 22");
  });

  test("a rule moves when it is touched, held and dragged", async () => {
    const app = await launch("zh-CN", { tab: 1 });
    const second = label(app, "id:rule-1");
    await app.drag("id:rule-0", { y: platform === "android" ? 64 : 54 }, { hold: 700 });
    await app.waitUntil(() => label(app, "id:rule-0") === second);
    expect(label(app, "id:rule-1")).toBe("目标端口 22，端口，直连");
  });

  test("the groups segment lists the plan's groups and opens one to edit it", async () => {
    const app = await launch("zh-CN", { tab: 1 });
    await app.press("text:策略组 · 27");
    await app.press("text:节点选择");
    await app.press("id:edit-group");
    await app.waitFor("label:名称");
  });

  test("a deleted group goes at once, back on the list, and can be brought back for five seconds", async () => {
    const app = await launch("zh-CN", { tab: 1 });
    await app.press("text:策略组 · 27");
    await app.press("id:rules-add");
    await app.type("label:名称", "游戏");
    await app.press("id:save-group");
    await app.waitFor("text:策略组 · 28");
    await app.press("text:游戏");
    await app.press("id:edit-group");
    await app.press("id:delete-group");
    await app.waitFor("text:已删除「游戏」");
    expect(app.count("text:删除「游戏」？")).toBe(0);
    await app.waitFor("text:策略组 · 27");
    await app.press("label:撤销");
    await app.waitFor("text:策略组 · 28");
    await app.press("text:游戏");
    await app.press("id:edit-group");
    await app.press("id:delete-group");
    await app.waitFor("text:已删除「游戏」");
    await app.clock!.runFor(4500);
    expect(app.count("text:已删除「游戏」")).toBe(1);
    await app.clock!.runFor(1000);
    await app.waitFor("text:已删除「游戏」", { state: "gone" });
    expect(app.count("text:游戏")).toBe(0);
  });

  test("a full swipe on the template plan checks for an update and says how it went in a notice that goes away", async () => {
    const app = await launch("zh-CN", { tab: 1 });
    await app.press("id:plan-row");
    await app.drag("id:plan-default", { x: 340 });
    await app.waitFor("text:分流模板已是最新。");
    await app.clock!.runFor(2500);
    expect(app.count("text:分流模板已是最新。")).toBe(0);
  });

  test("a provider's current plan updates now, and has no automatic updates of its own", async () => {
    const app = await launch("zh-CN", { tab: 4 });
    await app.press("id:provider-info");
    await app.waitFor("id:plan-update");
    await app.waitFor("text:2小时前");
    await app.press("id:plan-update");
    await app.waitFor("text:刚刚");
    expect(app.shows("text:更新间隔")).toBe(false);
    expect(app.shows("label:自动更新")).toBe(false);
  });

  test("the list's switches merge subscriptions by region and sort nodes by latency", async () => {
    const app = await launch("zh-CN", { tab: 4 });
    await app.waitFor("text:同时使用多个订阅");
    await app.waitFor("text:节点按延迟排序");
    await app.press("id:expand-provider:Example Cloud:0");
    const order = () => app.texts().filter(text => /^\d+ ms$|^超时$/.test(text));
    await app.waitUntil(() => order().at(-1) === "超时");
    await app.press("id:sort-by-latency");
    await app.waitUntil(() => order().at(-2) === "超时");
  });

  test("without the samples the app starts empty and offers a way in", async () => {
    const app = await open("./App.tsx", { platform, width: 390, height: 844, locale: "zh-CN", clock: {} });
    await app.waitFor(`text:${zh.firstTitle}`);
    expect(app.shows("id:sign-in")).toBe(true);
    expect(app.shows("id:import")).toBe(true);
  });

  for (const width of platform === "ios" ? [390, 1024] : [412]) {
    test(`without the samples, the home's way in at ${width} wide adds a subscription and opens the providers`, async () => {
      const empty = () => open("./App.tsx", { platform, width, height: width > 500 ? 1366 : 844, locale: "zh-CN", clock: {} });
      let app = await empty();
      await app.waitFor(`text:${zh.firstTitle}`);
      await app.press("id:import");
      await app.waitFor("text:Trojan");
      app = await empty();
      await app.waitFor(`text:${zh.firstTitle}`);
      await app.press("id:sign-in");
      await app.waitFor("text:列表在线获取，新服务商不用更新 App；没有标志的服务商显示名称首字");
    });
  }
}
