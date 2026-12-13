import { expect, open, test, type App, type Platform } from "nsh/test";
import { subscriptionStrings } from "../strings/subscriptions";

export function subscriptionTests(platform: Platform) {
  const strings = subscriptionStrings.zh;
  const mobile = platform === "android";
  const launch = (params = {}, clipboard = "") => open("./pages/Subscriptions.preview.tsx", {
    platform, width: mobile ? 412 : 1200, height: 900, colorScheme: "dark", clock: {}, host: { params: { ...params, samples: true } }, clipboard,
  });
  async function select(app: App, action: string, trigger = "label:添加") {
    await app.press(trigger);
    await app.wait(350);
    if (mobile) await app.press(`label:${action}`);
    else await app.chooseMenuItem(action);
    await app.wait(380);
  }
  test("sources: loading, grouped list, stale retry and copy", async () => {
    const app = await launch();
    expect(app.texts()).toContain(strings.loading);
    await app.wait(500);
    expect(app.texts()).toContain(strings.provider);
    expect(app.texts()).toContain(strings.warning);
    await app.press("label:立即重试");
    expect(app.texts()).toContain(strings.updating);
    await app.wait(500);
    expect(app.texts().includes(strings.warning)).toBe(false);
    await select(app, strings.copy, "id:more-main");
    expect(app.clipboard()).toBe("https://sub.example.com/s/7f3a");
    if (!mobile) {
      await app.press("label:全部更新");
      expect(app.texts()).toContain(strings.updating);
      await app.wait(500);
    }
  });
  test("sources: empty, invalid link, forbidden import and retry", async () => {
    const app = await launch({ empty: true });
    await app.wait(500);
    expect(app.texts()).toContain(strings.empty);
    await app.press("label:从链接导入");
    await app.wait(400);
    await app.press("label:导入");
    expect(app.texts()).toContain(strings.invalid);
    await app.type("label:订阅链接", "https://sub.example/403");
    await app.press("label:导入");
    expect(app.texts()).toContain(strings.importing);
    await app.wait(500);
    expect(app.texts()).toContain(strings.forbidden);
    await app.clear("label:订阅链接");
    if (mobile) {
      await app.press("label:扫码");
      expect(app.texts().some(text => text.includes("剩余 161.8 GB"))).toBe(true);
      await app.press("label:自动更新 · 每 6 小时");
      await app.press("label:加入节点池");
    }
    else await app.type("label:订阅链接", "https://sub.example/ok");
    await app.type("label:名称", "Demo");
    await app.press("label:导入");
    await app.wait(900);
    expect(app.texts()).toContain("Demo");
  });
  test("sources: provider refresh, copy, local alias and confirmed removal", async () => {
    const app = await launch();
    await app.wait(500);
    const trigger = "label:更多操作，Example Cloud · 专业版";
    await select(app, strings.update, trigger);
    await app.wait(500);
    await select(app, strings.copy, trigger);
    expect(app.clipboard()).toBe("https://cloud.example/s/pro");
    await select(app, strings.rename, trigger);
    await app.clear("label:名称");
    await app.type("label:名称", "Office");
    await app.press("label:保存");
    await app.wait(400);
    app.onDialog(() => strings.delete);
    await select(app, strings.delete, "label:更多操作，Example Cloud · Office");
    expect(app.texts().includes("Example Cloud · Office")).toBe(false);
    expect(app.texts()).toContain("Example Cloud · 基础版");
  });
  test("sources: deep links require confirmation", async () => {
    for (const scheme of ["openweir://import", "clash://install-config"]) {
      const app = await launch({ empty: true, link: `${scheme}?url=https%3A%2F%2Fexample.org%2Fdemo` });
      await app.wait(500);
      expect(app.texts()).toContain(strings.deep);
      expect(app.value("label:订阅链接")).toBe("https://example.org/demo");
      await app.press(scheme.startsWith("clash") ? "label:导入" : "label:取消");
      await app.wait(900);
      expect(app.texts()).toContain(scheme.startsWith("clash") ? strings.saved : strings.empty);
    }
  });
  test("sources: edit, broken update, rename, cancel and confirm delete", async () => {
    const app = await launch();
    await app.wait(500);
    await app.setColorScheme("light");
    await select(app, strings.edit, "id:more-main");
    await app.clear("label:订阅地址");
    await app.press("label:保存");
    expect(app.texts()).toContain(strings.invalid);
    await app.type("label:订阅地址", "https://example.org/404");
    await app.press("label:保存");
    await app.wait(400);
    await select(app, strings.update, "id:more-main");
    await app.wait(500);
    expect(app.texts()).toContain(strings.broken);
    await select(app, strings.rename, "id:more-main");
    await app.clear("label:名称");
    await app.press("label:保存");
    expect(app.texts()).toContain(strings.required);
    await app.type("label:名称", "Renamed");
    await app.press("label:保存");
    await app.wait(400);
    for (const action of [strings.cancel, strings.delete]) {
      app.onDialog(() => action);
      await select(app, strings.delete, "id:more-main");
      expect(app.texts().some(text => text.includes("Renamed"))).toBe(action === strings.cancel);
    }
  });
  test("sources: link menu, node paste and file picker", async () => {
    const app = await launch({}, "ss://demo");
    await app.wait(500);
    await select(app, strings.link);
    await app.press("label:取消");
    await app.wait(400);
    await select(app, strings.text);
    await app.press("label:导入");
    expect(app.texts()).toContain(strings.unsupported);
    if (mobile) {
      await app.press("label:扫码");
      expect(app.texts()).toContain("HK · VLESS");
      await app.press("label:从剪贴板粘贴");
    }
    else await app.type(`label:${strings.lines}`, "ss://demo");
    expect(app.texts()).toContain(strings.recognized(1));
    await app.press("label:导入");
    await app.wait(900);
    expect(app.texts()).toContain(strings.imported);
    app.onPick(() => [{ name: "bad.txt", data: new Uint8Array([42]) }]);
    await select(app, strings.file);
    expect(app.texts()).toContain(strings.unsupported);
    app.onPick(() => [{ name: "sample.txt", data: new TextEncoder().encode("ss://demo") }]);
    await select(app, strings.file);
    expect(app.texts()).toContain("sample.txt · 文件");
  });
  test("sources: per-source settings and repeated failure preserve cached nodes", async () => {
    const app = await launch();
    await app.wait(500);
    await select(app, strings.auto, "id:more-main");
    await select(app, strings.pool, "id:more-main");
    expect(app.texts().some(text => text.includes("24 个节点 · 不加入节点池"))).toBe(true);
    await select(app, strings.edit, "id:more-backup");
    await app.clear("label:订阅地址");
    await app.type("label:订阅地址", "https://example.org/503");
    await app.press("label:保存");
    await app.wait(400);
    await app.press("label:立即重试");
    await app.wait(500);
    expect(app.texts()).toContain(strings.warning);
    expect(app.texts().some(text => text.includes("9 个节点"))).toBe(true);
  });
}
