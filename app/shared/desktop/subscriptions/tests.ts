import { expect, open, test, type App, type Platform } from "nsh/test";
import { homeStrings } from "../../zh";

export const launch = (platform: Platform, params: Record<string, unknown> = {}, options: { urlScheme?: string; clipboard?: string } = {}) => open("./App.tsx", {
  platform, width: 1200, height: 820, locale: "zh-CN", clock: {}, colorScheme: "dark", host: { params: { samples: true, ...params } }, ...options,
});
async function show(app: App) {
  await app.press("label:订阅 >> nth=0");
  await app.clock!.runFor(600);
  await app.waitFor("id:subscriptions-page");
}
const name = (app: App, selector: string) => app.accessibility(selector)?.name ?? "";

export function subscriptionsTests(platform: Platform) {
  // The single-line editor fills the row between its two one-point borders.
  const inputHeight = platform === "macos" ? 34 : 50;
  const keys = platform === "macos" ? { link: "mod+n", text: "mod+shift+v" } : { link: "ctrl+l", text: "ctrl+shift+v" };

  test("subscriptions: the page opens from the sidebar", async () => {
    const app = await launch(platform);
    await app.press("label:订阅");
    await app.clock!.runFor(600);
    expect(app.count("id:subscriptions-page")).toBe(1);
  });

  test("subscriptions: 添加 opens a page with every way in, and 取消 goes back", async () => {
    const app = await launch(platform);
    await show(app);
    await app.press("id:add-subscription");
    await app.waitFor("id:add-page");
    for (const id of ["link-url", "link-name", "add-provider", "add-file", "add-nodes", "add-ss", "add-trusttunnel"]) expect(app.count(`id:${id}`)).toBe(1);
    expect(app.value("id:link-name")).toBe("");
    await app.press("id:add-nodes");
    await app.waitFor("id:nodes-dialog");
    await app.press("id:nodes-dialog >> role:button[取消]");
    await app.waitFor("id:nodes-dialog", { state: "gone" });
    await app.press("id:add-cancel");
    await app.waitFor("id:subscriptions-page");
    await app.keyboard.press(keys.link);
    await app.waitFor("id:add-page");
    await app.keyboard.press(keys.text);
    await app.waitFor("id:nodes-dialog");
  });

  test("subscriptions: the add page checks the link, says why it fails, and imports", async () => {
    const app = await launch(platform);
    await show(app);
    await app.keyboard.press(keys.link);
    await app.waitFor("id:add-page");
    expect(app.layout("id:link-url")!.height).toBe(inputHeight);
    await app.clear("id:link-url");
    await app.type("id:link-url", "not a link");
    expect(app.layout("id:link-url")!.height).toBe(inputHeight);
    expect(app.layout("id:link-name")!.height).toBe(inputHeight);
    await app.press("id:import-link");
    await app.waitFor("text:请输入有效的订阅链接，以 https:// 开头");
    await app.clear("id:link-url");
    await app.type("id:link-url", "https://sub.example.com/s/403");
    await app.press("id:import-link");
    await app.waitFor("text:无法导入，链接可能已过期或被重置");
    await app.clear("id:link-url");
    await app.type("id:link-url", "https://work.example.com/s/9");
    await app.type("id:link-name", "工作");
    await app.press("id:import-link");
    await app.waitFor("id:subscriptions-page");
    await app.waitFor("id:source-external-1");
    expect(name(app, "id:source-external-1")).toContain("工作");
  });

  test("subscriptions: a subscription's Tailscale, ZeroTier and EasyTier nodes are skipped with one notice each (D205)", async () => {
    const app = await launch(platform);
    await show(app);
    await app.keyboard.press(keys.link);
    await app.waitFor("id:add-page");
    await app.type("id:link-url", "https://work.example.com/s/mesh");
    await app.press("id:import-link");
    await app.waitFor("id:source-external-1");
    await app.rightClick("id:source-external-1");
    await app.chooseMenuItem("详细信息");
    await app.waitFor("id:source-mesh");
    const notice = "Tailscale、ZeroTier 和 EasyTier 只能在「组网」中添加，订阅里的这个节点已跳过";
    expect(app.texts()).toContain(`家里 · ${notice}\n公司 · ${notice}`);
  });

  test("subscriptions: 导入节点 recognises share links and saves them as a subscription", async () => {
    const app = await launch(platform);
    await show(app);
    await app.keyboard.press(keys.text);
    await app.press("id:dialog-submit");
    await app.waitFor("text:粘贴至少一个节点链接，一行一个");
    await app.type("id:nodes-text", "vless://a@hk.example.net:443#%E9%A6%99%E6%B8%AF%2005\ntrojan://b@jp.example.net:443#%E4%B8%9C%E4%BA%AC%2004");
    await app.waitFor("text:已识别 2 个节点");
    await app.press("id:dialog-submit");
    await app.waitFor("id:nodes-dialog", { state: "gone" });
    expect(name(app, "id:source-external-1")).toContain("导入的节点");
  });

  test("subscriptions: 编辑名称和地址… from a row's menu renames it and changes its address", async () => {
    const app = await launch(platform);
    await show(app);
    await app.rightClick("id:source-main");
    await app.chooseMenuItem("编辑名称和地址…");
    await app.waitFor("id:edit-dialog");
    expect(app.value("id:edit-url")).toBe("https://sub.example.com/s/7f3a");
    await app.clear("id:edit-name");
    await app.press("id:dialog-submit");
    await app.waitFor("text:请输入名称");
    await app.type("id:edit-name", "工作订阅");
    await app.press("id:dialog-submit");
    await app.waitFor("id:edit-dialog", { state: "gone" });
    expect(name(app, "id:source-main")).toContain("工作订阅");
    await app.rightClick("id:source-main");
    await app.chooseMenuItem("编辑名称和地址…");
    await app.clear("id:edit-url");
    await app.type("id:edit-url", "https://sub.example.com/s/next");
    await app.press("id:dialog-submit");
    await app.waitFor("id:edit-dialog", { state: "gone" });
    await app.rightClick("id:source-main");
    await app.chooseMenuItem("编辑名称和地址…");
    await app.waitUntil(() => app.value("id:edit-url") === "https://sub.example.com/s/next");
  });

  test("subscriptions: a row's right-click menu lists its actions, switches the pool and copies the link", async () => {
    const app = await launch(platform, {}, { clipboard: "" });
    await show(app);
    await app.rightClick("id:source-main");
    expect((app.menu() ?? []).map(item => item.label)).toEqual(["测速", "更新", "详细信息", "复制订阅链接", "编辑名称和地址…", "编辑覆写…", "使用它的规则", "加入节点池", "删除…"]);
    await app.chooseMenuItem("复制订阅链接");
    await app.waitFor("text:已复制订阅链接");
    expect(app.clipboard()).toBe("https://sub.example.com/s/7f3a");
    await app.rightClick("id:source-nas");
    expect((app.menu() ?? []).map(item => item.label)).not.toContain("更新");
    expect((app.menu() ?? []).find(item => item.label === "加入节点池")?.checked).toBe(false);
    await app.chooseMenuItem("加入节点池");
    expect(name(app, "id:source-nas")).not.toContain("不加入节点池");
    await app.rightClick("id:source-main");
    await app.chooseMenuItem("详细信息");
    await app.waitFor("id:source-page");
  });

  test("subscriptions: 删除… asks first, and 取消 keeps it", async () => {
    const app = await launch(platform);
    await show(app);
    let answer = "取消";
    app.onDialog(() => answer);
    await app.rightClick("id:source-backup");
    await app.chooseMenuItem("删除…");
    expect(app.dialogs().at(-1)?.title).toBe("删除「备用订阅」？");
    expect(app.count("id:source-backup")).toBe(1);
    answer = "删除";
    await app.rightClick("id:source-backup");
    await app.chooseMenuItem("删除…");
    await app.waitFor("id:source-backup", { state: "gone" });
  });

  test("subscriptions: a click uses a subscription and checks it; while combining, clicks switch several on", async () => {
    const app = await launch(platform);
    await show(app);
    const settle = () => app.clock!.runFor(600);
    expect(name(app, "id:plan-cloud.example-0")).toContain("正在使用");
    await app.press("id:source-main");
    await settle();
    expect(name(app, "id:source-main")).toContain("正在使用");
    expect(name(app, "id:plan-cloud.example-0")).not.toContain("正在使用");
    await app.press("id:combine");
    await app.press("id:plan-cloud.example-0");
    await settle();
    expect(name(app, "id:source-main")).toContain("正在使用");
    expect(name(app, "id:plan-cloud.example-0")).toContain("正在使用");
    await app.press("id:plan-cloud.example-0");
    await settle();
    await app.press("id:source-main");
    await settle();
    expect(name(app, "id:source-main")).toContain("正在使用");
  });

  test("subscriptions: nodes sort by latency, unmeasured last, and the switch turns it off", async () => {
    const app = await launch(platform);
    await show(app);
    await app.press("id:plan-cloud.example-0-nodes");
    await app.waitFor("id:node-provider:Example Cloud:0-7");
    expect(name(app, "id:node-provider:Example Cloud:0-6")).toContain("186");
    expect(name(app, "id:node-provider:Example Cloud:0-7")).toContain("超时");
    await app.press("id:sort-latency");
    await app.waitUntil(() => name(app, "id:node-provider:Example Cloud:0-6").includes("超时"));
  });

  test("subscriptions: a row's chevron lists every node, and its menu tests, updates and opens its details", async () => {
    const app = await launch(platform);
    await show(app);
    expect(app.count("id:node-source:main-0")).toBe(0);
    await app.press("id:source-main-nodes");
    await app.waitFor("id:node-source:main-0");
    expect(app.accessibility("id:source-main-nodes")?.expanded).toBe(true);
    await app.waitFor("id:node-source:main-23");
    await app.rightClick("id:source-main");
    expect(app.menu()?.slice(0, 3).map(item => item.label)).toEqual(["测速", "更新", "详细信息"]);
    await app.chooseMenuItem("详细信息");
    await app.waitFor("id:source-page");
    await app.press("id:node-source:main-0");
    await app.waitFor("id:node-page");
  });

  test("subscriptions: a subscription's node keeps its edits on this device, is marked, and restores the subscription's settings", async () => {
    const app = await launch(platform);
    await show(app);
    await app.press("id:plan-cloud.example-0-nodes");
    const row = "id:node-provider:Example Cloud:0-0";
    await app.press(row);
    await app.waitFor("id:node-page");
    await app.waitUntil(() => app.value("id:node-server") === "hk-01.example.net");
    expect(app.texts().some(text => /^这个节点来自订阅「.+」。修改保存在本机，订阅更新后仍然有效。$/.test(text))).toBe(true);
    expect(app.count("id:node-name >> role:textbox")).toBe(0);
    expect(app.count("id:delete-node")).toBe(0);
    expect(app.count("id:restore-node")).toBe(0);
    expect(app.enabled("id:save-node")).toBe(false);
    await app.press("label:显示密码");
    await app.waitFor("label:隐藏密码");
    await app.clear("id:node-server");
    await app.type("id:node-server", "hk-edit.example.net");
    await app.press("id:save-node");
    await app.waitFor(row);
    expect(name(app, row)).toContain("已修改");
    await app.press(row);
    await app.waitUntil(() => app.value("id:node-server") === "hk-edit.example.net");
    const asked: string[] = [];
    let answer = "取消";
    app.onDialog(dialog => { asked.push(`${dialog.title} ${dialog.message}`); return answer; });
    await app.press("id:restore-node");
    expect(asked[0]).toContain("还原为订阅中的设置？");
    expect(asked[0]).toContain("你在本机做的修改会丢失。");
    expect(app.value("id:node-server")).toBe("hk-edit.example.net");
    answer = "还原";
    await app.press("id:restore-node");
    await app.waitFor("text:已还原为订阅中的设置");
    expect(name(app, row)).not.toContain("已修改");
    await app.press(row);
    await app.waitUntil(() => app.value("id:node-server") === "hk-01.example.net");
    expect(app.count("id:restore-node")).toBe(0);
  });

  test("subscriptions: adding a node leaves out Tailscale, ZeroTier and EasyTier, which come in through 组网 (D205)", async () => {
    const app = await launch(platform);
    await show(app);
    await app.press("id:add-subscription");
    await app.waitFor("id:add-ss");
    for (const kind of ["tailscale", "zerotier", "easytier"]) expect(app.count(`id:add-${kind}`)).toBe(0);
  });

  test("subscriptions: the node form keeps shared fields when the protocol changes, and checks the port", async () => {
    const app = await launch(platform);
    await show(app);
    await app.press("id:add-subscription");
    await app.press("id:add-ss");
    await app.waitFor("id:node-page");
    await app.type("id:node-field-password", "example-password");
    await app.press("id:node-protocol");
    await app.press("role:option[Trojan]");
    expect(app.value("id:node-field-password")).toBe("example-password");
    await app.type("id:node-name", "香港 家里");
    await app.type("id:node-server", "hk.example.net");
    await app.clear("id:node-port");
    await app.type("id:node-port", "70000");
    await app.waitFor("text:端口应在 1 到 65535 之间");
    expect(app.enabled("id:save-node")).toBe(false);
    await app.clear("id:node-port");
    await app.type("id:node-port", "443");
    await app.press("id:save-node");
    await app.waitFor("id:source-manual");
  });

  test("subscriptions: a node's IP version is automatic until chosen, and the choice is kept", async () => {
    const app = await launch(platform);
    await show(app);
    await app.press("id:add-subscription");
    await app.press("id:add-trojan");
    await app.waitFor("id:node-field-ip-version >> text:自动");
    await app.type("id:node-name", "家里");
    await app.type("id:node-server", "home.example.net");
    await app.type("id:node-field-password", "example-password");
    await app.press("id:node-field-ip-version");
    await app.press("role:option[IPv4]");
    await app.press("id:save-node");
    await app.press("id:source-manual-nodes");
    await app.press("id:node-source:manual-0");
    await app.waitFor("id:node-field-ip-version >> text:IPv4");
  });

  test("subscriptions: a hand-added node opens for editing, saves its changes and deletes after asking", async () => {
    const app = await launch(platform);
    await show(app);
    await app.press("id:add-subscription");
    await app.press("id:add-trojan");
    await app.type("id:node-name", "家里");
    await app.type("id:node-server", "home.example.net");
    await app.type("id:node-field-password", "example-password");
    await app.press("id:save-node");
    await app.press("id:source-manual-nodes");
    await app.press("id:node-source:manual-0");
    await app.waitFor("id:node-page");
    await app.waitUntil(() => app.value("id:node-server") === "home.example.net");
    expect(app.enabled("id:save-node")).toBe(false);
    await app.clear("id:node-name");
    await app.type("id:node-name", "家里 2");
    await app.press("id:save-node");
    await app.waitFor("id:node-source:manual-0");
    expect(name(app, "id:node-source:manual-0")).toContain("家里 2");
    let answer = "取消";
    app.onDialog(() => answer);
    await app.press("id:node-source:manual-0");
    await app.press("id:delete-node");
    expect(app.dialogs().at(-1)?.title).toBe("删除节点「家里 2」？");
    expect(app.count("id:node-page")).toBe(1);
    answer = "删除";
    await app.press("id:delete-node");
    await app.waitFor("id:source-manual", { state: "gone" });
  });

  test("subscriptions: a second hand-added node with the same name is refused and the form stays", async () => {
    const app = await launch(platform);
    await show(app);
    for (let round = 0; round < 2; round++) {
      await app.press("id:add-subscription");
      await app.press("id:add-trojan");
      await app.type("id:node-name", "家里");
      await app.type("id:node-server", "home.example.net");
      await app.type("id:node-field-password", "example-password");
      await app.press("id:save-node");
    }
    await app.waitFor("text:已有同名节点");
    expect(app.count("id:node-page")).toBe(1);
  });

  test("subscriptions: 添加节点 opens a blank form of that protocol and saves into 手动添加的节点", async () => {
    const app = await launch(platform);
    await show(app);
    await app.press("id:add-subscription");
    await app.press("id:add-vless");
    await app.waitFor("id:node-page");
    expect(app.enabled("id:save-node")).toBe(false);
    await app.type("id:node-name", "家里");
    await app.type("id:node-server", "home.example.net");
    await app.type("id:node-field-uuid", "6f1c2d3e-8a4b-4c5d-9e6f-1a2b3c4d5e6f");
    await app.press("id:save-node");
    await app.waitFor("id:source-manual");
    expect(name(app, "id:source-manual")).toContain("手动添加的节点");
  });

  test("subscriptions: 编辑覆写 names the line in error and saves once it checks", async () => {
    const app = await launch(platform);
    await show(app);
    await app.press("id:edit-global");
    await app.waitFor("id:override-dialog");
    await app.type("id:override-text", "dns: {}\nproxies [香港 01]");
    await app.waitFor("text:proxies [香港 01]", { timeout: 15000 });
    await app.press("id:dialog-submit");
    await app.waitFor("text:第 2 行：缺少「:」，应写成「键: 值」");
    await app.clear("id:override-text");
    await app.type("id:override-text", "dns: {}\nproxies: []");
    await app.waitFor("text:proxies: []", { timeout: 15000 });
    await app.press("id:dialog-submit");
    await app.waitFor("id:override-dialog", { state: "gone" });
    await app.waitFor("text:两种分流方式都生效 · 已设置");
  });

  test("subscriptions: a provider's page shows its plans, and 退出登录 asks first", async () => {
    const app = await launch(platform);
    await show(app);
    await app.press("id:account-cloud.example");
    await app.waitFor("id:provider-page");
    await app.waitFor("id:provider-plans");
    expect(name(app, "id:provider-plan-2")).toContain("基础版 · 试用");
    app.onDialog(dialog => dialog.title === "退出「Example Cloud」？" ? "退出登录" : null);
    await app.press("id:sign-out");
    await app.waitFor("id:subscriptions-page");
    expect(app.count("id:provider-cloud.example")).toBe(0);
  });

  test("subscriptions: a provider's current plan updates now, and has no automatic updates of its own", async () => {
    const app = await launch(platform);
    await show(app);
    await app.press("id:account-cloud.example");
    await app.waitFor("id:provider-updates >> text:2小时前");
    await app.press("id:provider-update");
    await app.waitFor("id:provider-updates >> text:刚刚");
    expect(app.count("id:provider-auto")).toBe(0);
    expect(app.count("id:provider-interval")).toBe(0);
  });

  test("subscriptions: with nothing yet, the empty page signs in to a provider and picks a plan", async () => {
    const app = await launch(platform, { samples: false });
    await show(app);
    await app.waitFor("id:providers-empty");
    expect(app.count("id:empty-add")).toBe(1);
    expect(app.count("id:empty-trojan")).toBe(1);
    expect(app.count("id:update-all")).toBe(0);
    await app.press("id:empty-sign-in");
    await app.waitFor("id:sign-in-page");
    await app.waitFor("id:directory-north.example.org");
    await app.press("id:directory-north.example.org");
    await app.type("id:sign-in-email", "user@example.com");
    expect(app.layout("id:sign-in-email")!.height).toBe(inputHeight);
    expect(app.layout("id:sign-in-secret")!.height).toBe(inputHeight);
    await app.type("id:sign-in-secret", "wrong");
    await app.press("id:sign-in-submit");
    await app.waitFor("text:邮箱或密码不正确，还可以再试 4 次");
    await app.clear("id:sign-in-secret");
    await app.type("id:sign-in-secret", "example");
    await app.press("id:sign-in-submit");
    await app.waitFor("id:provider-north.example.org");
  });

  test("subscriptions: sign-in says how many tries are left, then stops the password after too many", async () => {
    const app = await launch(platform);
    await show(app);
    await app.press("id:add-subscription");
    await app.press("id:add-provider");
    await app.waitFor("id:directory-cloud.example");
    expect(app.enabled("id:directory-cloud.example")).toBe(false);
    await app.press("id:directory-panel.example.com");
    await app.type("id:sign-in-email", "user@example.com");
    for (const left of [4, 3, 2, 1]) {
      await app.clear("id:sign-in-secret");
      await app.type("id:sign-in-secret", "wrong");
      await app.press("id:sign-in-submit");
      await app.waitFor(`text:邮箱或密码不正确，还可以再试 ${left} 次`);
    }
    await app.clear("id:sign-in-secret");
    await app.type("id:sign-in-secret", "wrong");
    await app.press("id:sign-in-submit");
    await app.waitFor("text:尝试次数过多，请稍后再试，或改用邮箱验证码登录");
    expect(app.enabled("id:sign-in-submit")).toBe(false);
    await app.press("label:邮箱验证码");
    await app.press("id:send-code");
    await app.waitFor("text:验证码已发到这个邮箱，10 分钟内有效");
    await app.type("id:sign-in-secret", "000000");
    await app.press("id:sign-in-submit");
    await app.waitFor("text:验证码不正确或已过期");
    await app.clear("id:sign-in-secret");
    await app.type("id:sign-in-secret", "483920");
    await app.press("id:sign-in-submit");
    await app.waitFor("id:provider-panel.example.com");
  });

  test("subscriptions: the home's first-use card opens the add page empty, and the provider directory", async () => {
    const app = await launch(platform, { samples: false }, { clipboard: "" });
    await app.press("role:button[导入订阅]");
    await app.waitFor("id:add-page");
    expect(app.value("id:link-url")).toBe("");
    await app.press("id:add-cancel");
    await app.press("label:首页 >> nth=0");
    await app.press("role:button[登录服务商]");
    await app.waitFor("id:sign-in-page");
    await app.waitFor("id:directory-north.example.org");
  });

  test("subscriptions: a link from the URL scheme opens the add page filled in", async () => {
    const app = await launch(platform, {}, { urlScheme: "openweir://install-config?url=https%3A%2F%2Fsub.example.com%2Fs%2Fqr&name=%E5%B7%A5%E4%BD%9C" });
    await app.waitFor("id:add-page");
    expect(app.value("id:link-url")).toBe("https://sub.example.com/s/qr");
    expect(app.value("id:link-name")).toBe("工作");
    await app.waitFor("text:/^已识别：Clash 配置/");
    await app.press("id:add-cancel");
    await app.openWithUrl("openweir://provider?url=https%3A%2F%2Fpanel.example.com");
    await app.waitFor("id:sign-in-page");
    await app.waitFor("id:sign-in-email");
  });

  test("links: a link connects at once but asks before it disconnects", async () => {
    const app = await launch(platform);
    await app.clock!.runFor(300);
    await app.openWithUrl("openweir://connect");
    await app.waitFor(`text:${homeStrings.zh.title.on}`);
    const asked: string[] = [];
    app.onDialog(dialog => { asked.push(dialog.title ?? ""); return "取消"; });
    await app.openWithUrl("openweir://disconnect");
    await app.clock!.runFor(500);
    expect(app.texts()).toContain(homeStrings.zh.title.on);
    app.onDialog(dialog => { asked.push(dialog.title ?? ""); return "断开"; });
    await app.openWithUrl("openweir://toggle");
    await app.waitFor(`text:${homeStrings.zh.title.off}`);
    expect(asked).toEqual(["断开 OpenWeir？", "断开 OpenWeir？"]);
  });
}
