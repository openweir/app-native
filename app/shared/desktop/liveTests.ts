import { expect, open, test, type Platform } from "nsh/test";
import { activityWords } from "./activity/strings";

// The desktop app on a business layer (D160–D164): the desktops' fixture (fixture.ts, opened by each
// app's Fixture.tsx) stands in for the `openweir` module, so these run the wiring the app runs against
// the service, headless.

const launch = (platform: Platform, params: Record<string, unknown> = {}) => open("./Fixture.tsx", {
  platform, width: 1200, height: 820, locale: "zh-CN", clock: {}, colorScheme: "light", host: { params },
});
const label = (app: Awaited<ReturnType<typeof launch>>, selector: string) => app.accessibility(selector)?.label ?? "";

export function liveTests(platform: Platform) {
  test("live: the home connects through the business layer and 规则 shows the kernel's groups and rules", async () => {
    const app = await launch(platform);
    await app.clock!.runFor(600);
    // The fixture's provider brings a profile: the home offers to connect, no first-use card.
    expect(app.count("id:first-use")).toBe(0);
    await app.press("id:connect");
    await app.clock!.runFor(1200);
    await app.press("label:规则");
    await app.clock!.runFor(600);
    // On the business layer the kernel routes by the subscription's own rules: that plan is in use.
    expect(label(app, "id:plan-subscription")).toContain("当前");
    expect(app.count("text:DOMAIN-SUFFIX,example.org")).toBe(1);
    expect(app.count("text:MATCH")).toBeGreaterThan(0);
    // The tester asks the kernel.
    await app.type("id:rule-tester", "www.example.org");
    await app.clock!.runFor(600);
    expect(app.texts().some(text => text.startsWith("www.example.org 匹配第 1 条"))).toBe(true);
    await app.clear("id:rule-tester");
    await app.type("id:rule-tester", "10.1.2.3");
    await app.clock!.runFor(600);
    expect(app.texts().some(text => text.startsWith("10.1.2.3 匹配第 2 条") && text.endsWith("直连"))).toBe(true);
    // 策略组: the running kernel's groups (its main group, Proxy).
    await app.press("label:策略组");
    await app.clock!.runFor(400);
    expect(app.texts()).toContain("Proxy");
  });

  test("live: disconnected, the kernel has no rules to list and the tester points at none", async () => {
    const app = await launch(platform);
    await app.clock!.runFor(600);
    await app.press("label:规则");
    await app.clock!.runFor(600);
    expect(app.count("text:DOMAIN-SUFFIX,example.org")).toBe(0);
    await app.type("id:rule-tester", "www.example.org");
    await app.clock!.runFor(600);
    expect(app.texts().some(text => text.includes("匹配第"))).toBe(false);
  });

  test("live: 组网 says what the kernel reports, and nothing while it doesn't run (D164)", async () => {
    const app = await launch(platform, { networks: true });
    await app.clock!.runFor(600);
    await app.press("label:规则 >> nth=0");
    await app.clock!.runFor(400);
    await app.press("label:策略组");
    await app.clock!.runFor(400);
    // Disconnected: the kernel runs no network.
    expect(label(app, "id:network-家里")).toContain("已停用");
    await app.press("label:首页 >> nth=0");
    await app.press("id:connect");
    await app.clock!.runFor(6000);
    await app.press("label:规则 >> nth=0");
    await app.clock!.runFor(400);
    expect(label(app, "id:network-家里")).toContain("在线");
    expect(label(app, "id:network-家里")).toContain("100.101.102.103");
  });

  test("live: a 组网 network waiting for its sign-in offers it, and goes online once signed in (D164)", async () => {
    const app = await launch(platform, { networks: true, meshLogin: true, connected: true });
    await app.clock!.runFor(600);
    await app.press("label:规则 >> nth=0");
    await app.clock!.runFor(400);
    await app.press("label:策略组");
    await app.clock!.runFor(5600);
    expect(label(app, "id:network-家里")).toContain("等待登录");
    await app.press("id:network-家里-action");
    await app.clock!.runFor(5600);
    expect(label(app, "id:network-家里")).toContain("在线");
    expect(app.count("id:network-家里-action")).toBe(0);
  });

  test("live: 活动 lists the business layer's connections and log", async () => {
    const app = await launch(platform, { connected: true });
    await app.clock!.runFor(600);
    await app.press("label:活动");
    await app.press("id:activity-recording");
    await app.clock!.runFor(600);
    await app.waitFor("text:example.org");
    expect(app.count("id:activity-table")).toBe(1);
    await app.press(`label:${activityWords.zh.logs}`);
    await app.clock!.runFor(400);
    expect(app.texts().some(text => text.includes("Connected"))).toBe(true);
    expect(app.texts()).not.toContain(activityWords.zh.offTitle);
  });

  test("live: 设置 keeps the close behaviour in the business layer and says what the desktop can't do yet", async () => {
    const app = await launch(platform);
    await app.clock!.runFor(600);
    await app.press("label:设置");
    await app.clock!.runFor(800);
    // The kernel's version is the business layer's; macOS says the service runs here, the others on 高级.
    if (platform === "macos") {
      expect(app.texts()).toContain("服务运行中");
      expect(app.texts()).toContain("fixture");
    } else expect(app.texts().some(text => text.includes("内核 fixture"))).toBe(true);
    // The fixture's closeAction is hide: the window stays in the tray.
    if (platform === "linux") {
      expect(app.accessibility("id:settings-background")?.checked).toBe("true");
      await app.press("id:settings-background");
    } else {
      await app.press("id:settings-closing");
      await app.press("退出 OpenWeir");
    }
    await app.clock!.runFor(600);
    // The tray icon is the desktop's own preference, kept in the business layer's desktopSettings.
    const tray = app.accessibility("id:settings-tray")?.checked;
    await app.press("id:settings-tray");
    await app.clock!.runFor(600);
    expect(app.accessibility("id:settings-tray")?.checked).toBe(tray === "true" ? "false" : "true");
    if (platform === "linux") expect(app.accessibility("id:settings-background")?.checked).toBe("false");
    else expect(app.texts()).toContain("退出 OpenWeir");
  });
}
