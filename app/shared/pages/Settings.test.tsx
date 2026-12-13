import { expect, open, test } from "nsh/test";
import type { Platform } from "../../ui/FormControls";

export function settingsTests(platform: Platform) {
  const mobile = platform === "android";
  test("settings: scroll to release notes in a compact light window", async () => {
    const app = await open("./pages/Settings.preview.tsx", { platform, locale: "en-US", clock: {},
      width: mobile ? 360 : 640, height: 780, colorScheme: "light", host: { params: { samples: true } } });
    await app.clock!.runFor(400);
    await app.scroll("id:settings-scroll", 2500);
    await app.clock!.runFor(400);
    await app.press("Release notes");
    await app.clock!.runFor(400);
    expect(app.texts()).toContain("Improved connection recovery and backup import.");
    await app.press("Done");
  });
  const launch = (scenario = "ready") => open("./pages/Settings.preview.tsx", { platform, locale: "zh-CN", clock: {},
    width: mobile ? 412 : 1000, height: mobile ? 2400 : 1300, colorScheme: "dark", host: { params: { scenario, samples: true } } });
  test("settings: retry, change appearance and language", async () => {
    const app = await launch("error");
    expect(app.texts()).toContain("正在加载…");
    await app.clock!.runFor(400);
    await app.press("重试");
    await app.clock!.runFor(400);
    const menu = mobile || platform === "windows";
    if (menu) await app.press("label:外观");
    await app.press("text:浅色");
    expect(app.texts()).toContain(menu ? "浅色  ▾" : "浅色");
    await app.press("label:语言");
    await app.press("text:English");
    expect(app.texts()).toContain("Settings");
  });
  test("settings: connection options and validation", async () => {
    const app = await launch();
    await app.clock!.runFor(400);
    if (!mobile) {
      await app.press("连接");
      if (platform === "macos") {
        expect(app.texts()).not.toContain("系统代理");
        await app.press("label:包含所有网络");
      } else {
        await app.press("label:TUN 模式");
        expect(app.texts()).toContain("连接后只开放混合端口");
        await app.press("label:系统代理");
      }
      await app.clear("label:混合端口");
      await app.type("label:混合端口", "70000");
      await app.keyboard.press("Enter");
      expect(app.texts()).toContain("请输入 1–65535 之间的整数");
      await app.clear("label:混合端口");
      await app.type("label:混合端口", "8080");
      await app.keyboard.press("Enter");
      expect(app.texts()).not.toContain("请输入 1–65535 之间的整数");
      await app.press("label:允许局域网连接");
      expect(app.texts()).toContain("同一网络的设备可以使用混合端口");
    } else {
      await app.press("label:开机自动连接");
      expect(app.texts()).toContain("始终开启的 VPN");
    }
    await app.press("label:延迟测试");
    await app.press("text:TCP 握手");
    expect(app.texts()).toContain("自动选择节点的组仍用 HTTP 测速");
  });
  test("settings: file write failure, dismissal, retry and cloud session", async () => {
    const app = await launch("backupError");
    await app.clock!.runFor(400);
    if (!mobile) await app.press("高级");
    await app.press("导出…");
    await app.clock!.runFor(3000);
    expect(app.texts()).toContain("操作失败，请重试");
    await app.press("关闭提示");
    await app.press("导出…");
    await app.clock!.runFor(400);
    expect(app.texts()).toContain("备份成功");
    if (platform === "macos") return;
    app.onDialog(() => "退出登录");
    await app.press("退出登录");
    await app.clock!.runFor(400);
    await app.press("登录…");
    await app.clock!.runFor(400);
    expect(app.texts()).toContain("退出登录");
  });
  test("settings: licences, report privacy, clear and software update", async () => {
    const app = await launch("reports");
    await app.clock!.runFor(400);
    await app.press("查看…");
    await app.clock!.runFor(400);
    expect(app.texts()).toContain("NSH · Apache-2.0");
    await app.press("完成");
    await app.clock!.runFor(400);
    app.onDialog(dialog => dialog.buttons[1]);
    for (const action of ["导出诊断信息", "导出报告", "清除报告"]) {
      await app.press(action);
      await app.clock!.runFor(400);
      expect(app.dialogs().at(-1)?.title).toBe(`${action}？`);
    }
    expect(app.texts()).toContain("暂无可导出的崩溃报告");
    if (platform === "linux") {
      await app.press("打开「软件」");
      await app.clock!.runFor(400);
      expect(app.texts()).toContain("已完成模拟操作");
    } else {
      await app.press("检查更新");
      await app.clock!.runFor(400);
      await app.press("立即更新");
      await app.clock!.runFor(400);
      expect(app.texts()).toContain("已是最新版本");
    }
  });
  test("settings: app routing or desktop service controls", async () => {
    const app = await launch();
    await app.clock!.runFor(400);
    if (mobile) {
      await app.press("管理应用");
      await app.clock!.runFor(400);
      await app.press("选中的除外");
      await app.type("搜索应用", "Camera");
      expect(app.texts()).toContain("没有匹配的应用");
      await app.press("label:显示系统应用");
      await app.press("label:Camera");
      await app.press("完成");
      await app.clock!.runFor(400);
      expect(app.texts()).toContain("选中的除外");
      return;
    }
    await app.press("label:登录时打开");
    await app.press("label:关闭窗口后在后台运行");
    await app.press("高级");
    app.onDialog(dialog => dialog.buttons[1]);
    if (platform !== "macos") {
      await app.press("重启服务");
      await app.clock!.runFor(400);
      expect(app.dialogs()[0].title).toBe("重启服务？");
    }
    if (platform !== "linux") {
      await app.press(platform === "macos" ? "停用扩展" : "移除服务");
      await app.clock!.runFor(400);
      expect(app.texts()).toContain("未启用");
      await app.press("启用");
      await app.clock!.runFor(400);
      expect(app.texts()).toContain("运行中");
    }
  });
  test("settings: cloud backup, merge, old file and destructive replacement", async () => {
    const app = await launch("empty");
    await app.clock!.runFor(400);
    if (!mobile) await app.press("高级");
    expect(app.texts()).toContain("暂无云端备份");
    await app.press("立即备份");
    expect(app.texts()).toContain("正在处理…");
    await app.clock!.runFor(400);
    expect(app.texts()).toContain("备份成功");
    await app.press("从云端恢复");
    await app.clock!.runFor(400);
    await app.press("取消");
    await app.clock!.runFor(400);
    await app.press("从文件恢复");
    await app.clock!.runFor(800);
    await app.press("label:恢复");
    await app.clock!.runFor(500);
    expect(app.texts()).toContain("已恢复备份");
    await app.press("导入旧版备份文件");
    await app.clock!.runFor(800);
    expect(app.texts()).toContain("openweir-legacy.json");
    await app.press("替换");
    app.onDialog(() => "替换");
    await app.press("label:恢复");
    await app.clock!.runFor(500);
    expect(app.dialogs()[0].title).toBe("替换？");
    expect(app.texts()).toContain("已恢复备份");
    app.onDialog(() => "删除云端备份");
    await app.press("删除云端备份");
    await app.clock!.runFor(400);
    expect(app.texts()).toContain("暂无云端备份");
  });
  test("settings: preview modes, failure and recovery", async () => {
    const app = await launch();
    await app.clock!.runFor(400);
    await app.press("预览");
    await app.clock!.runFor(400);
    await app.press("全局");
    await app.press("断开");
    await app.press("快速连接");
    await app.press("连接失败");
    await app.press("改用 香港 01");
    expect(app.texts()).toContain("OpenWeir · 已保护 · 香港 01");
    await app.press("完成");
  });
}
