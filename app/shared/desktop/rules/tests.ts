import { expect, open, test, type App, type Platform } from "nsh/test";
import { templateRules } from "../../fixtures/rules";

export const launch = (platform: Platform, params: Record<string, unknown> = {}) => open("./App.tsx", {
  platform, width: 1200, height: 820, locale: "zh-CN", clock: {}, colorScheme: "dark", host: { params: { samples: true, ...params } },
});

async function rules(platform: Platform, params: Record<string, unknown> = {}) {
  const app = await launch(platform, params);
  await app.press("label:规则");
  await app.clock!.runFor(600);
  return app;
}

const label = (app: App, selector: string) => app.accessibility(selector)?.label ?? "";
const added = templateRules.length - 1;
const place = (value: string) => templateRules.findIndex(rule => rule.value === value);
const groupsTab = "label:策略组 · 27";
async function choose(app: App, menu: string, item: string) {
  await app.rightClick(menu);
  await app.chooseMenuItem(item);
  await app.clock!.runFor(300);
}

export function rulesTests(platform: Platform) {
  test("rules: the page opens with the plans beside the rules", async () => {
    const app = await rules(platform);
    expect(app.count("id:rules-page")).toBe(1);
    expect(app.texts()).toContain("默认");
    expect(label(app, "id:plan-default")).toBe("默认，内置模板，当前");
    expect(label(app, "id:plan-main-rules")).toBe("Clash 配置，来自订阅");
    expect(label(app, "id:rule-0")).toBe("目标端口 22，端口，直连");
    expect(label(app, "id:rule-other-row")).toBe("其他流量，以上规则都不匹配时，其他");
    expect(app.count(`id:rule-${added}`)).toBe(0);
  });

  test("rules: choosing a plan routes with it; changing a subscription's plan changes a copy of it in its place", async () => {
    const app = await rules(platform);
    await app.press("id:plan-main-rules");
    await app.clock!.runFor(300);
    expect(label(app, "id:plan-main-rules")).toContain("当前");
    expect(label(app, "id:rule-0")).toBe("openai.com，域名后缀，AI 服务");
    expect(app.count("id:rules-add")).toBe(1);
    await choose(app, "id:rule-0", "删除");
    expect(label(app, "id:plan-plan-1")).toBe("Clash 配置 - 1，自定义，当前");
    expect(label(app, "id:plan-main-rules")).toBe("Clash 配置，来自订阅");
    expect(label(app, "id:rule-0")).not.toBe("openai.com，域名后缀，AI 服务");
    await app.press("id:plan-default");
    await app.clock!.runFor(300);
    expect(label(app, "id:plan-default")).toContain("当前");
  });

  test("rules: adding, routing and deleting a rule (with undo for five seconds)", async () => {
    const app = await rules(platform);
    await app.press("id:rules-add");
    await app.waitFor("id:rule-pane");
    await app.type("id:rule-value", "bad value");
    await app.press("id:save-rule");
    await app.waitFor("text:不能含有逗号或空格");
    await app.clear("id:rule-value");
    await app.type("id:rule-value", "example.org");
    await app.press("id:save-rule");
    await app.clock!.runFor(400);
    expect(label(app, `id:rule-${added}`)).toBe("example.org，域名后缀，节点选择");
    await app.press(`id:rule-${added}`);
    await app.waitFor("id:rule-pane");
    expect(app.texts()).toContain(`第 ${added + 1} 条`);
    expect(app.count("id:rule-value")).toBe(0);
    await app.press("label:直连");
    await app.press("id:page-back");
    await app.clock!.runFor(300);
    expect(label(app, `id:rule-${added}`)).toBe("example.org，域名后缀，直连");
    await choose(app, `id:rule-${added}`, "去往 > 节点选择");
    expect(label(app, `id:rule-${added}`)).toBe("example.org，域名后缀，节点选择");
    await choose(app, `id:rule-${added}`, "复制规则");
    expect(label(app, `id:rule-${added + 1}`)).toBe("example.org，域名后缀，节点选择");
    await choose(app, `id:rule-${added + 1}`, "删除");
    await app.waitFor("text:已删除「example.org」");
    await app.press("label:撤销");
    await app.clock!.runFor(300);
    expect(label(app, `id:rule-${added + 1}`)).toBe("example.org，域名后缀，节点选择");
    await choose(app, `id:rule-${added + 1}`, "删除");
    await app.clock!.runFor(4500);
    expect(app.count("label:撤销")).toBe(1);
    await app.clock!.runFor(700);
    expect(app.count("label:撤销")).toBe(0);
    await app.rightClick("id:rule-other-row");
    expect(app.menu()?.some(item => item.label === "删除")).toBe(false);
    await app.closeMenu();
  });

  test("rules: dragging a row reorders it; the other traffic stays last", async () => {
    const app = await rules(platform);
    expect(label(app, "id:rule-0")).toBe("目标端口 22，端口，直连");
    const row = app.layout("id:rule-0")!;
    await app.drag("id:rule-1", { y: row.height * 2 });
    await app.clock!.runFor(300);
    expect(label(app, "id:rule-3")).toBe("广告，128,405 条，广告拦截");
    await app.drag("id:rule-3", { y: -row.height * 3 });
    await app.clock!.runFor(300);
    expect(label(app, "id:rule-0")).toBe("广告，128,405 条，广告拦截");
    await app.press("id:rule-0");
    await app.waitFor("id:rule-pane");
    expect(app.texts()).toContain("第 1 条");
    expect(app.texts()).toContain("广告 · 128,405 条");
  });

  test("rules: one field searches the rules and tests which rule a website meets", async () => {
    const app = await rules(platform);
    await app.type("id:rule-search", "https://api.openai.com/v1");
    await app.waitFor(`text:api.openai.com 命中第 ${place("AI Suite") + 1} 条「AI 服务」`);
    expect(label(app, `id:rule-${place("AI Suite")}`)).toBe("AI 服务，命中 · 312 条，AI 服务");
    await app.press("id:rule-result-row");
    await app.waitFor("id:rule-pane");
    expect(app.texts()).toContain(`第 ${place("AI Suite") + 1} 条`);
    await app.press("id:page-back");
    await app.clock!.runFor(300);
    await app.clear("id:rule-search");
    await app.type("id:rule-search", "example.com:22");
    await app.waitFor("text:example.com 命中第 1 条「目标端口 22」");
    await app.clear("id:rule-search");
    await app.type("id:rule-search", "unlisted.example");
    await app.waitFor("text:unlisted.example 走「其他流量」");
    expect(app.count("id:rules-table")).toBe(0);
    await app.press("id:rule-create-row");
    await app.waitFor("id:rule-pane");
    expect(app.value("id:rule-value")).toBe("unlisted.example");
    await app.press("id:save-rule");
    await app.clock!.runFor(400);
    await app.waitFor(`text:unlisted.example 命中第 ${added + 1} 条「unlisted.example」`);
    expect(label(app, `id:rule-${added}`)).toBe("unlisted.example，命中 · 域名后缀，节点选择");
    expect(label(app, "id:rule-0")).toBe("目标端口 22，端口，直连");
    await app.clear("id:rule-search");
    await app.type("id:rule-search", "youtube");
    await app.clock!.runFor(200);
    expect(app.count("label:YouTube，97 条，YouTube")).toBe(1);
    expect(app.count("label:Netflix，214 条，Netflix")).toBe(0);
    await app.type("id:rule-search", "zzz");
    await app.waitFor("text:没有匹配的规则");
  });

  test("rules: a group's details list its members as the node panel does, chosen in place; a group in use can't be deleted", async () => {
    const app = await rules(platform);
    await app.press(groupsTab);
    await app.clock!.runFor(300);
    await app.press("id:group-Proxy");
    await app.waitFor("id:group-pane");
    const auto = "label:自动选择，香港 01，32 ms";
    const hongKong = "label:香港，3 个节点，32 ms";
    expect(app.count(auto)).toBe(1);
    await app.press(hongKong);
    expect(app.accessibility(hongKong)?.selected).toBe(true);
    await app.press(auto);
    expect(app.accessibility(auto)?.selected).toBe(true);
    expect(app.accessibility(hongKong)?.selected).toBe(false);
    await app.press("id:group-edit");
    await app.waitFor("id:group-dialog");
    expect(app.enabled("id:delete-group")).toBe(false);
    await app.press("label:取消");
    await app.clock!.runFor(300);
    expect(app.count("id:group-pane")).toBe(1);
    await app.press("id:page-back");
    await app.clock!.runFor(300);
    await app.rightClick("id:group-Proxy");
    const remove = app.menu()?.find(item => item.label.startsWith("删除"));
    expect(remove?.disabled).toBe(true);
    expect(remove?.label).toMatch(/^删除（\d+ 处在用）$/);
    await app.closeMenu();
  });

  test("rules: adding a group, then deleting it with undo", async () => {
    const app = await rules(platform);
    await app.press(groupsTab);
    await app.clock!.runFor(300);
    await app.press("id:rules-add");
    await app.waitFor("id:group-dialog");
    await app.press("id:dialog-submit");
    await app.waitFor("text:请填写名称");
    await app.type("id:group-name", "节点选择");
    await app.waitFor("text:已有同名的策略组");
    await app.clear("id:group-name");
    await app.type("id:group-name", "游戏");
    await app.press("id:group-kind");
    await app.press("自动测速");
    await app.waitFor("id:group-url");
    await app.press("id:dialog-submit");
    await app.clock!.runFor(400);
    expect(app.count("id:group-游戏")).toBe(1);
    await choose(app, "id:group-游戏", "删除");
    expect(app.count("id:group-游戏")).toBe(0);
    await app.waitFor("text:已删除「游戏」");
    await app.press("label:撤销");
    await app.clock!.runFor(300);
    expect(app.count("id:group-游戏")).toBe(1);
  });

  test("rules: new, rename with an icon, and delete a plan; deleting asks first", async () => {
    const app = await rules(platform);
    await app.press("id:plan-new");
    await app.waitFor("id:plan-dialog");
    await app.type("id:plan-name", "默认");
    await app.press("id:dialog-submit");
    await app.waitFor("text:已有同名的方案");
    await app.clear("id:plan-name");
    await app.type("id:plan-name", "出差");
    await app.press("id:plan-icon-plane");
    await app.press("id:dialog-submit");
    await app.clock!.runFor(400);
    expect(label(app, "id:plan-plan-1")).toBe("出差，自定义，当前");
    await choose(app, "id:plan-plan-1", "重命名和图标…");
    await app.waitFor("id:plan-dialog");
    expect(app.accessibility("id:plan-icon-plane")?.checked).toBe("true");
    await app.clear("id:plan-name");
    await app.type("id:plan-name", "旅行");
    await app.press("id:plan-icon-book");
    await app.press("id:dialog-submit");
    await app.clock!.runFor(400);
    expect(label(app, "id:plan-plan-1")).toContain("旅行");
    await app.rightClick("id:plan-default");
    expect(app.menu()?.map(item => item.label)).toEqual(["复制方案…", "检查模板更新"]);
    await app.closeMenu();
    const asked: string[] = [];
    let answer = "取消";
    app.onDialog(dialog => { asked.push(`${dialog.title} ${dialog.message}`); return answer; });
    await choose(app, "id:plan-plan-1", "删除方案…");
    expect(asked[0]).toContain("删除「旅行」？");
    expect(asked[0]).toContain("这是正在使用的方案");
    expect(app.count("id:plan-plan-1")).toBe(1);
    answer = "删除";
    await choose(app, "id:plan-plan-1", "删除方案…");
    expect(app.count("id:plan-plan-1")).toBe(0);
    expect(label(app, "id:plan-default")).toContain("当前");
    await choose(app, "id:rule-0", "删除");
    expect(label(app, "id:plan-plan-2")).toBe("默认 - 1，自定义，当前");
    expect(label(app, "id:plan-default")).toBe("默认，内置模板");
    expect(label(app, "id:rule-0")).not.toBe("目标端口 22，端口，直连");
  });

  test("rules: a new plan starts from the chosen source and, left unnamed, is named after it", async () => {
    const app = await rules(platform);
    await app.press("id:plan-new");
    await app.waitFor("id:plan-dialog");
    expect(app.value("id:plan-name")).toBe("");
    await app.press("id:plan-from");
    await app.press("role:option[Clash 配置（订阅）]");
    expect(app.value("id:plan-name")).toBe("");
    await app.press("id:dialog-submit");
    await app.clock!.runFor(400);
    expect(label(app, "id:plan-plan-1")).toBe("Clash 配置 - 1，自定义，当前");
    expect(label(app, "id:rule-0")).toBe("openai.com，域名后缀，AI 服务");
    await app.press("id:plan-new");
    await app.waitFor("id:plan-dialog");
    await app.type("id:plan-name", "从零开始");
    await app.press("id:plan-from");
    await app.press("role:option[空白方案]");
    expect(app.value("id:plan-name")).toBe("从零开始");
    await app.press("id:dialog-submit");
    await app.clock!.runFor(400);
    expect(label(app, "id:plan-plan-2")).toContain("当前");
    expect(app.count("id:rule-0")).toBe(0);
    expect(app.count("id:rule-other-row")).toBe(1);
  });

  test("rules: checking for a template update says how it went in a notice that goes away", async () => {
    const app = await rules(platform);
    await choose(app, "id:plan-default", "检查模板更新");
    await app.waitFor("text:正在检查分流模板的更新…");
    await app.clock!.runFor(1200);
    await app.waitFor("text:分流模板已是最新。");
    await app.clock!.runFor(2500);
    expect(app.count("text:分流模板已是最新。")).toBe(0);
  });

  test("rules: in a narrow window the plan menu still starts a new plan", async () => {
    const app = await open("./App.tsx", { platform, width: 760, height: 820, locale: "zh-CN", clock: {}, colorScheme: "dark", host: { params: { samples: true } } });
    await app.press("label:规则");
    await app.clock!.runFor(600);
    expect(app.count("id:plan-list")).toBe(0);
    await app.press("id:plan-menu");
    expect(app.menu()?.[0]?.label).toBe("新建方案…");
    await app.chooseMenuItem("新建方案…");
    await app.waitFor("id:plan-dialog");
  });

  test("rules: the rule route opens the new rule filled in, the rule going first", async () => {
    const app = await open("../shared/desktop/rules/routeHarness.tsx", { platform, width: 1200, height: 820, locale: "zh-CN", clock: {}, host: { params: { samples: true } } });
    await app.press("id:route-domain");
    await app.waitFor("id:rule-pane");
    expect(app.value("id:rule-value")).toBe("example.org");
    await app.press("id:save-rule");
    await app.clock!.runFor(400);
    expect(label(app, "id:rule-0")).toBe("example.org，域名后缀，节点选择");
    await app.press("id:route-ip");
    await app.waitFor("id:rule-pane");
    expect(app.value("id:rule-value")).toBe("203.0.113.7/32");
    await app.press("id:rule-cancel");
    await app.clock!.runFor(400);
    expect(label(app, "id:rule-0")).toBe("example.org，域名后缀，节点选择");
  });

  test("rules: with no subscription the default plan still works", async () => {
    const app = await rules(platform, { samples: false });
    expect(app.count("id:plan-main-rules")).toBe(0);
    expect(app.texts()).toContain("还没有订阅：方案照样可以编辑，导入订阅后按选中的方案分流。");
    await app.press("id:rules-add");
    await app.waitFor("id:rule-pane");
    await app.press("id:rule-kind");
    await app.press("完整域名");
    await app.type("id:rule-value", "intranet.example");
    await app.press("id:save-rule");
    await app.clock!.runFor(400);
    expect(label(app, `id:rule-${added}`)).toBe("intranet.example，完整域名，节点选择");
  });

  test("rules: networks and chained exits", async () => {
    const app = await rules(platform);
    await app.press(groupsTab);
    await app.clock!.runFor(300);
    expect(app.count("id:network-家里")).toBe(1);
    await app.press("id:add-network");
    await app.waitFor("id:network-dialog");
    await app.press("id:dialog-submit");
    await app.waitFor("text:请填写授权密钥");
    await app.type("id:network-name", "实验室");
    await app.type("id:network-key", "tskey-auth-abc123");
    await app.press("id:dialog-submit");
    await app.clock!.runFor(300);
    expect(label(app, "id:network-实验室")).toContain("正在连接");
    await app.clock!.runFor(1500);
    expect(label(app, "id:network-实验室")).toContain("在线");
    await app.press(`label:规则 · ${templateRules.length}`);
    await app.press("id:rule-1");
    await app.waitFor("id:rule-pane");
    await app.press("label:实验室");
    await app.press("id:page-back");
    await app.clock!.runFor(300);
    expect(label(app, "id:rule-1")).toBe("广告，128,405 条，实验室");
    await app.press(groupsTab);
    app.onDialog(dialog => dialog.title?.includes("实验室") ? "删除" : null);
    await app.rightClick("id:network-实验室");
    await app.chooseMenuItem("删除…");
    await app.clock!.runFor(300);
    expect(app.count("id:network-实验室")).toBe(0);
    await app.press("id:exit-gate");
    await app.waitFor("id:gate-dialog");
    await app.press("id:gate-enabled");
    await app.press("label:日本");
    await app.press("label:韩国");
    await app.press("id:dialog-submit");
    await app.waitFor("text:至少选一个国家");
    await app.press("label:美国");
    await app.press("id:dialog-submit");
    await app.clock!.runFor(400);
    expect(label(app, "id:exit-gate")).toContain("已就绪");
  });

  test("rules: a Tailscale network keeps D68's options, turns off and resets its identity from its menu (D105)", async () => {
    const app = await rules(platform);
    await app.press(groupsTab);
    await app.clock!.runFor(300);
    await app.rightClick("id:network-家里");
    await app.chooseMenuItem("编辑…");
    await app.waitFor("id:network-dialog");
    await app.type("id:network-exit", "nas");
    await app.press("id:network-derp");
    await app.press("id:dialog-submit");
    await app.clock!.runFor(1500);
    expect(label(app, "id:network-家里")).toContain("在线");
    await app.rightClick("id:network-家里");
    await app.chooseMenuItem("停用");
    await app.clock!.runFor(300);
    expect(label(app, "id:network-家里")).toContain("已停用");
    await app.rightClick("id:network-家里");
    await app.chooseMenuItem("启用");
    await app.clock!.runFor(1500);
    expect(label(app, "id:network-家里")).toContain("在线");
    app.onDialog(dialog => dialog.title?.includes("Tailscale") ? "重置" : null);
    await app.rightClick("id:network-家里");
    await app.chooseMenuItem("重置 Tailscale 标识…");
    await app.clock!.runFor(300);
    expect(label(app, "id:network-家里")).toContain("已停用");
    await app.rightClick("id:network-家里");
    await app.chooseMenuItem("编辑…");
    await app.waitFor("id:network-dialog");
    expect(app.value("id:network-exit")).toBe("nas");
    expect(app.value("id:network-key")).toBe("");
    expect(app.accessibility("id:network-derp")?.checked).toBe("true");
  });
}
