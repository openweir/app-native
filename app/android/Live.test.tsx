import { expect, open, test } from "nsh/test";
import { languages } from "../shared/strings/feedback";
import { localize } from "../shared/strings/locales";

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
  await press(app, "text:备份与同步");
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

const drive = "role:switch >> nth=0";
const openBackups = async (params: Record<string, unknown> = {}, locale = "zh-CN") => {
  const app = await launch({ tab: settingsTab, ...params }, {}, locale);
  await press(app, "id:settings-backup");
  return app;
};
const backedUp = (app: App) => app.accessibility(drive)?.checked === "true";

test("the cloud backup is Google Drive's: turned on, backed up, restored from and turned off", async () => {
  const app = await openBackups();
  expect(app.accessibility(drive)?.label).toBe("Google Drive 备份");
  expect(backedUp(app)).toBe(false);
  await app.press(drive);
  await app.waitFor("text:云端备份已开启");
  expect(backedUp(app)).toBe(true);
  expect(app.texts()).toContain("还没有备份");
  await press(app, "text:立即备份");
  await app.waitFor("text:备份成功");
  expect(app.texts().some(text => text.startsWith("上次备份："))).toBe(true);
  await press(app, "text:从 Google Drive 恢复…");
  await app.waitFor("text:从备份恢复");
  await app.press("id:confirm-sheet-confirm");
  await app.waitFor("text:已恢复备份");
  await app.back();
  await app.clock!.runFor(500);
  expect(app.texts()).toContain("Google Drive");
  await press(app, "id:settings-backup");
  app.onDialog(() => "取消");
  await press(app, drive);
  expect(backedUp(app)).toBe(true);
  app.onDialog(() => "退出登录");
  await app.press(drive);
  await app.waitFor("text:云端备份已关闭");
  expect(backedUp(app)).toBe(false);
  expect(app.texts()).not.toContain("立即备份");
});

test("a Google sign-in that is declined says so and leaves the backup off", async () => {
  const app = await openBackups({ declineGoogle: true });
  await app.press(drive);
  await app.waitFor("text:access declined");
  expect(backedUp(app)).toBe(false);
  expect(app.texts()).not.toContain("立即备份");
});

test("every language names Google Drive and never iCloud", async () => {
  for (const { id } of languages) {
    const say = (chinese: string, english: string) => id === "zh-CN" ? chinese : localize(id, english);
    const app = await openBackups({}, id);
    await app.press(drive);
    await app.waitFor(`text:${say("云端备份已开启", "Cloud backup is on")}`);
    expect(app.texts()).toContain(say("Google Drive 备份", "Google Drive Backup"));
    expect(app.texts()).toContain(say("从 Google Drive 恢复…", "Restore from Google Drive…"));
    expect(app.texts().filter(text => /icloud/i.test(text))).toEqual([]);
    await app.back();
    await app.clock!.runFor(500);
    expect(app.texts()).toContain(localize(id, "Google Drive"));
    expect(app.texts().filter(text => /icloud/i.test(text))).toEqual([]);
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
