import { expect, open, test } from "nsh/test";
import { languages } from "../shared/strings/feedback";
import { localize } from "../shared/strings/locales";
import { subscriptionStrings } from "../shared/strings/subscriptions";

// The bar is the system's own and takes no press here.
const settingsTab = 5;
const launch = async (params: Record<string, unknown> = {}, handlers: Record<string, unknown> = {}, locale = "zh-CN") => {
  const app = await open("./Fixture.tsx", { platform: "android", width: 412, height: 844, safeArea: { top: 24, bottom: 24, left: 0, right: 0 },
    locale, clock: {}, colorScheme: "light", host: { params, handlers } });
  await app.clock!.runFor(600);
  return app;
};
type App = Awaited<ReturnType<typeof launch>>;
const press = async (app: App, target: string) => {
  await app.press(target);
  await app.clock!.runFor(500);
};
const chosen = "label:WARP 出口，经由 自动选择";

test("WARP stands under a group's nodes and is chosen there", async () => {
  const app = await launch();
  await press(app, "id:nodes");
  await press(app, "text:Netflix");
  expect(app.accessibility(chosen)?.selected).toBe(false);
  await press(app, chosen);
  expect(app.accessibility(chosen)?.selected).toBe(true);
  await app.back();
  await app.clock!.runFor(500);
  expect(app.texts()).toContain("手选 · WARP 出口");
});

test("WARP's page checks it and leads to the groups that use it", async () => {
  const app = await launch({ tab: settingsTab, chosenIn: "Netflix" });
  await press(app, "id:exit-warp");
  for (const text of ["自动选择", "正在使用", "Netflix", "检测连接", "重新注册"]) expect(app.texts()).toContain(text);
  await press(app, "id:warp-check");
  expect(app.texts()).toContain("203.0.113.24 · Tokyo");
  expect(app.texts()).toContain("96 ms");
  await press(app, "label:Netflix");
  expect(app.accessibility(chosen)?.selected).toBe(true);
});

test("WARP's page says how to use it while no group does", async () => {
  const app = await launch({ tab: settingsTab });
  await press(app, "id:exit-warp");
  expect(app.texts()).toContain("在策略组或全局模式里选 WARP 后显示在这里");
});

test("the group WARP goes through shows it greyed with the reason, and global mode offers it below the nodes", async () => {
  const app = await launch({ via: "proxy" });
  await press(app, "id:nodes");
  await press(app, "text:Proxy");
  expect(app.accessibility("label:WARP 出口，WARP 经由这个策略组连接，不能在这里选")?.disabled).toBe(true);
  for (let page = 0; page < 2; page++) {
    await app.back();
    await app.clock!.runFor(500);
  }
  await press(app, "label:全局");
  await app.clock!.runFor(1000);
  await press(app, "id:nodes");
  await press(app, "label:WARP 出口，经由 节点选择");
  expect(app.accessibility("label:WARP 出口，经由 节点选择")?.selected).toBe(true);
});

const launchExports = async (share: (path: string) => null | Promise<null>) => {
  const app = await launch({ tab: settingsTab }, { "share-file": (data: unknown) => share((data as { path: string }).path) });
  app.onDialog(() => "导出诊断信息");
  await press(app, "text:诊断");
  return app;
};
const openLogs = async (app: App) => {
  await press(app, "label:记录连接与日志");
  await press(app, "text:查看连接与日志");
  await press(app, "label:日志");
};

test("diagnostics and the log go to the share sheet", async () => {
  const shared: string[] = [];
  const app = await launchExports(path => { shared.push(path); return null; });
  await app.press("text:导出诊断信息…");
  await app.waitUntil(() => shared.length === 1);
  await app.clock!.runFor(500);
  expect(app.texts()).not.toContain("正在处理…");
  await openLogs(app);
  await app.press("label:导出…");
  await app.waitUntil(() => shared.length === 2);
  await app.clock!.runFor(500);
  for (const [index, name] of [/\/openweir-diagnostics-[\d-]+\.json$/, /\/openweir-[\d-]+\.log$/].entries()) {
    expect(shared[index]).toMatch(name);
  }
  expect(app.texts().some(text => text.includes("已导出"))).toBe(false);
});

test("an export the share sheet refuses says so", async () => {
  const failed = "操作失败，请重试";
  const app = await launchExports(() => { throw new Error("no share sheet"); });
  await app.press("text:导出诊断信息…");
  await app.waitFor(`text:${failed}`);
  await press(app, "label:关闭提示");
  await openLogs(app);
  await app.press("label:导出…");
  await app.waitFor(`text:${failed}`);
});

test("a second press while the log is being shared shares nothing more", async () => {
  let shares = 0;
  let finish = () => {};
  const app = await launchExports(() => {
    shares++;
    return new Promise(resolve => { finish = () => resolve(null); });
  });
  await openLogs(app);
  // A press lasts until the share sheet has answered.
  const first = app.press("label:导出…");
  await new Promise(resolve => setTimeout(resolve, 200));
  const second = app.press("label:导出…");
  await new Promise(resolve => setTimeout(resolve, 200));
  finish();
  await Promise.all([first, second]);
  expect(shares).toBe(1);
});

const held = (app: App) => JSON.parse(app.storage().held ?? "[]") as string[];

test("a picked backup is let go when its sheet is closed, and once it is restored", async () => {
  const app = await launch({ tab: settingsTab, heldFiles: true });
  await press(app, "id:settings-backup");
  app.onPick(() => [{ name: "openweir.owbak", data: new Uint8Array(1) }]);
  await press(app, "text:从文件恢复…");
  await app.waitFor("text:从备份恢复");
  expect(held(app)).toEqual(["/tmp/picked/1/openweir.owbak"]);
  await press(app, "label:取消");
  await app.waitUntil(() => !held(app).length);
  await press(app, "text:从文件恢复…");
  await app.waitFor("text:从备份恢复");
  expect(held(app).length).toBe(1);
  await app.press("id:confirm-sheet-confirm");
  await app.waitFor("text:已恢复备份");
  expect(held(app)).toEqual([]);
});

test("VPN 与隐私 asks for the missing VPN permission until it is allowed", async () => {
  const app = await launch({ tab: settingsTab }, { "vpn-permission": null });
  await press(app, "text:VPN 与隐私");
  expect(app.texts()).toContain("未允许");
  await press(app, "id:privacy-allow");
  expect(app.texts()).toContain("正在请求…");
  await app.host.send("vpn-permission", { state: "denied" });
  expect(app.texts()).toContain("未允许");
  await press(app, "id:privacy-allow");
  await app.host.send("vpn-permission", { state: "allowed" });
  expect(app.texts()).toContain("已允许");
  expect(app.count("id:privacy-allow")).toBe(0);
  expect(app.host.posts().filter(post => post.name === "vpn-permission").length).toBe(2);
});

test("a reset keeps the login of a shared proxy that could not be closed", async () => {
  const app = await launch({ tab: settingsTab, shareStays: true });
  await press(app, "text:还原 >> nth=0");
  await press(app, "text:还原所有设置 >> nth=0");
  await press(app, "id:confirm-sheet-confirm");
  await app.clock!.runFor(3000);
  expect(app.texts().some(text => text.includes("inbound_failed"))).toBe(true);
  await app.back();
  await app.clock!.runFor(500);
  await press(app, "text:代理 >> nth=0");
  await press(app, "text:代理共享 >> nth=1");
  expect(app.value("label:用户名")).toBe("ann");
});

test("backups are files alone, with no cloud to turn on, in every language", async () => {
  for (const { id } of languages) {
    const say = (chinese: string, english: string) => id === "zh-CN" ? chinese : localize(id, english);
    const app = await launch({ tab: settingsTab }, {}, id);
    expect(app.texts()).toContain(say("备份", "Backups"));
    await press(app, "id:settings-backup");
    expect(app.texts()).toContain(say("导出到文件…", "Export to File…"));
    expect(app.texts()).toContain(say("从文件恢复…", "Restore from File…"));
    expect(app.count("role:switch")).toBe(0);
    expect(app.texts().filter(text => /icloud|google/i.test(text))).toEqual([]);
  }
});

const subscriptionsTab = 4;
const scanning = (scanCode: (words: unknown) => string | null) => launch({ tab: subscriptionsTab }, { scanCode });

test("a scanned link opens the add page and a scanned node the nodes page", async () => {
  const link = "https://panel.example.com/s/k3";
  let app = await scanning(() => link);
  await press(app, "text:扫码导入");
  await app.waitFor("id:link-url");
  expect(app.value("id:link-url")).toBe(link);
  app = await scanning(() => "trojan://secret@tokyo.example.com:443#Tokyo");
  await press(app, "text:扫码导入");
  await app.waitFor("text:已识别 1 个节点");
  app = await scanning(() => `clash://install-config?url=${encodeURIComponent(link)}&name=K3`);
  await press(app, "text:扫码导入");
  await app.waitFor("id:link-url");
  expect(app.value("id:link-url")).toBe(link);
});

test("a scanned code with nothing to import says so where it was scanned", async () => {
  const app = await scanning(() => "WIFI:S:Home;T:WPA;P:secret;;");
  await press(app, "text:扫码导入");
  await app.waitFor("text:二维码里没有订阅链接或节点");
  expect(app.count("id:link-url")).toBe(0);
  expect(app.texts().some(text => text.includes("WIFI:"))).toBe(false);
  await press(app, "text:添加订阅");
  await app.waitFor("id:link-url");
  await press(app, "text:扫码导入");
  await app.waitFor("text:二维码里没有订阅链接或节点");
  expect(app.value("id:link-url")).toBe("");
});

for (const [device, width, height] of [["phone", 412, 844], ["tablet", 1280, 800]] as const)
  test(`a valid link the core can't import says the core's reason, not that the link is invalid (${device})`, async () => {
    const app = await launch({ tab: 4 });
    await app.setViewport(width, height);
    await app.clock!.runFor(300);
    await press(app, "id:add-subscription");
    await app.type("id:link-url", "https://sub.example.org/s/refused");
    await press(app, "id:import-link");
    expect(app.count("id:link-url")).toBe(1);
    expect(app.texts()).toContain("download refused");
    expect(app.texts()).not.toContain(subscriptionStrings.zh.invalid);
  });

test("leaving the scanner changes nothing, and one that can't open says so instead of filling in a sample", async () => {
  let app = await scanning(() => null);
  await press(app, "text:扫码导入");
  expect(app.texts()).not.toContain("操作失败，请重试");
  expect(app.texts()).toContain("扫码导入");
  app = await scanning(() => { throw new Error("no scanner"); });
  await press(app, "text:扫码导入");
  await app.waitFor("text:操作失败，请重试");
  expect(app.texts().some(text => text.includes("example.com/s/qr"))).toBe(false);
});

test("the scanner is told its words in the app's language", async () => {
  for (const { id } of languages) {
    let words: Record<string, string> = {};
    const app = await launch({ tab: subscriptionsTab }, { scanCode: (value: unknown) => { words = value as Record<string, string>; return null; } }, id);
    await press(app, `text:${id === "zh-CN" ? "扫码导入" : localize(id, "Import from QR Code")}`);
    expect(Object.keys(words).sort()).toEqual(["close", "hint", "noCamera", "notFound", "notFoundHint", "ok", "photos", "title", "torch"]);
    if (id !== "zh-CN" && id !== "en-US") expect(words.hint).not.toBe("Hold the QR code inside the frame to scan it");
  }
});
