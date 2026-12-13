import { expect, open, test, type App, type Platform } from "nsh/test";
import { accountStrings } from "../strings/account";

export function accountTests(platform: Platform) {
  const strings = accountStrings.zh;
  const launch = (empty = true, fail = false) => open("./pages/Account.preview.tsx", {
    platform, width: platform === "android" ? 412 : 1200, height: 960, clock: {}, host: { params: { empty, fail, samples: true } },
  });
  async function pick(app: App, name: string) {
    await app.wait(500);
    await app.press(`label:${name}`);
    expect(app.texts()).toContain(strings.verifying);
    await app.wait(500);
  }
  async function login(app: App) {
    await app.type("label:邮箱", "user@example.com");
    await app.type("id:field-密码", "example");
    await app.press("label:登录");
    await app.wait(500);
  }
  test("account: usage, switch, security links, add and sign-out confirmation", async () => {
    const app = await launch(false);
    expect(app.texts()).toContain("2026-12-28");
    expect(app.texts()).toContain("2 / 3 台在线");
    await app.press("label:刷新");
    expect(app.texts()).toContain(strings.refreshing);
    await app.wait(500);
    expect(app.count("label:使用 基础版 · 试用")).toBe(0);
    await app.press("label:使用 基础版");
    expect(app.texts()).toContain("2026-12-18");
    for (const label of [strings.profile, strings.passwordSettings, strings.sessions]) await app.press(`label:${label}`);
    expect(app.openedUrls().length).toBe(3);
    await app.press("label:添加服务商");
    await app.wait(500);
    expect(app.enabled("label:Example Cloud")).toBe(false);
    await app.press("label:取消");
    app.onDialog(() => strings.cancel);
    await app.press("label:退出登录");
    expect(app.texts()).toContain(strings.current);
    app.onDialog(() => strings.logout);
    await app.press("label:退出登录");
    expect(app.texts()).toContain(strings.loading);
  });
  test("account: directory failure, retry, search, manual validation and web-only provider", async () => {
    const app = await launch(true, true);
    expect(app.texts()).toContain(strings.loading);
    await app.wait(500);
    expect(app.texts()).toContain(strings.failed);
    await app.press("label:验证服务商");
    await app.wait(500);
    expect(app.texts()).toContain(strings.invalid);
    await app.press("label:重试");
    await app.wait(500);
    await app.type(`label:${strings.search}`, "zzz");
    expect(app.texts()).toContain(strings.none);
    await app.type("label:服务商地址", "https://sample.example");
    await app.press("label:验证服务商");
    await app.wait(500);
    expect(app.texts()).toContain(strings.web);
    await app.press(`label:${strings.link}`);
    await app.wait(500);
    expect(app.texts()).toContain("订阅链接");
  });
  test("account: password, authenticator errors and single choice", async () => {
    const app = await launch();
    await app.setColorScheme("dark");
    await pick(app, "Example Cloud");
    await app.press("label:显示密码");
    await app.press("label:隐藏密码");
    await app.press("label:忘记密码");
    expect(app.openedUrls()).toContain("https://cloud.example/forgot");
    await app.press("label:登录");
    expect(app.texts()).toContain(strings.badEmail);
    await app.type("label:邮箱", "user@example.com");
    await app.press("label:登录");
    await app.wait(500);
    expect(app.texts()).toContain(strings.badPassword);
    await app.type("id:field-密码", "example");
    await app.press("label:登录");
    expect(app.texts()).toContain(strings.busy);
    await app.wait(500);
    await app.press("label:验证");
    await app.wait(500);
    expect(app.texts()).toContain(strings.badCode);
    await app.type("label:验证码", "482913");
    await app.press("label:验证");
    await app.wait(500);
    expect(app.texts()).toContain(strings.choose);
    await app.press("label:使用 基础版");
    await app.press("label:使用");
    expect(app.texts()).toContain("基础版 · 流量已用 94%");
  });
  test("account: email code, resend, recovery and later", async () => {
    const app = await launch();
    await pick(app, "Example Cloud");
    await app.press("label:邮箱验证码");
    await app.type("label:邮箱", "fail@example.com");
    await app.press("label:发送验证码");
    await app.wait(500);
    expect(app.texts()).toContain(strings.sendFailed);
    await app.clear("label:邮箱");
    await app.type("label:邮箱", "user@example.com");
    await app.press("label:发送验证码");
    await app.wait(500);
    expect(app.texts()).toContain(strings.sent);
    expect(app.enabled("label:重新发送 (60)")).toBe(false);
    await app.wait(60000);
    await app.press("label:重新发送");
    await app.wait(500);
    await app.press("label:登录");
    await app.wait(500);
    expect(app.texts()).toContain(strings.badCode);
    await app.type("label:验证码", "483920");
    await app.press("label:登录");
    await app.wait(500);
    await app.press("label:改用恢复码");
    await app.press("label:验证");
    await app.wait(500);
    expect(app.texts()).toContain(strings.badRecovery);
    await app.type("label:恢复码", "example-recovery");
    await app.press("label:验证");
    await app.wait(500);
    await app.press("label:稍后");
    expect(app.texts()).toContain(strings.security);
  });
  test("account: one usable subscription skips selection, empty account refreshes", async () => {
    for (const provider of ["示例服务商", "Example Net"]) {
      const app = await launch();
      await pick(app, provider);
      await login(app);
      if (provider === "Example Net") {
        expect(app.texts()).toContain(strings.empty);
        await app.press("label:刷新");
        await app.wait(500);
      }
      expect(app.texts()).toContain(strings.current);
    }
  });
  test("account: browser failure, back and cancel clear credentials", async () => {
    const app = await launch();
    await pick(app, "Example Cloud");
    await app.failOpenUrls("https://cloud.example/*");
    await app.press("label:忘记密码");
    expect(app.texts()).toContain(strings.openFailed);
    await login(app);
    await app.press("label:上一步");
    expect(app.value("id:field-密码")).toBe("");
    await app.press("label:上一步");
    await pick(app, "示例服务商");
    expect(app.value("label:邮箱")).toBe("");
    await app.press("label:取消");
    expect(app.texts()).toContain(strings.loading);
  });
}
