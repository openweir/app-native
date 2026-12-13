import { expect, open, test } from "nsh/test";
import type { Platform } from "../../ui/FormControls";

export function activityTests(platform: Platform) {
  test("activity: compact light detail opens and dismisses in English", async () => {
    const app = await open("./pages/Activity.preview.tsx", { platform, locale: "en-US", clock: {},
      width: platform === "android" ? 360 : 640, height: 780, colorScheme: "light", host: { params: { samples: true } } });
    await app.clock!.runFor(400);
    await app.press("video.example.com:443");
    await app.clock!.runFor(400);
    expect(app.texts()).toContain("Started");
    await app.press("Done");
    await app.clock!.runFor(400);
    expect(app.texts()).not.toContain("Started");
    await app.press("Logs");
    await app.press("label:Minimum level");
    await app.press("text:Error");
    await app.type("Search logs", "missing");
    expect(app.texts()).toContain("No matches");
  });
  const launch = (scenario = "ready") => open("./pages/Activity.preview.tsx", { platform, locale: "zh-CN", clock: {},
    width: platform === "android" ? 412 : 1100, height: 860, colorScheme: "dark", host: { params: { scenario, samples: true } } });
  test("activity: load, retry, filter, sort, search and reset", async () => {
    const app = await launch("error");
    expect(app.texts()).toContain("正在加载…");
    await app.clock!.runFor(400);
    expect(app.texts()).toContain("无法读取活动");
    await app.press("重试");
    await app.clock!.runFor(400);
    await app.press("UDP");
    expect(app.texts()).not.toContain("video.example.com:443");
    await app.press("TCP");
    expect(app.texts()).not.toContain("stun.example.org:3478");
    await app.press("全部");
    const sort = platform === "android" ? "排序" : "速率";
    await app.press(`${sort} ↓`);
    expect(app.texts()).toContain(`${sort} ↑`);
    await app.type("搜索主机、进程或规则", "missing");
    expect(app.texts()).toContain("没有匹配的结果");
    await app.clear("搜索主机、进程或规则");
    await app.type("搜索主机、进程或规则", "chatgpt");
    expect(app.texts()).toContain("api.example.com:443");
  });
  test("activity: cancel and confirm single and bulk close", async () => {
    const app = await launch();
    await app.clock!.runFor(450);
    await app.press("video.example.com:443");
    await app.clock!.runFor(400);
    expect(app.texts()).toContain("203.0.113.44:443");
    await app.press("关闭连接");
    expect(app.dialogs()[0].title).toBe("关闭此连接？");
    expect(app.texts()).toContain("关闭连接");
    app.onDialog(dialog => dialog.buttons[1]);
    await app.press("关闭连接");
    await app.clock!.runFor(450);
    expect(app.texts()).not.toContain("video.example.com:443");
    app.onDialog(() => "取消");
    await app.press("全部关闭");
    expect(app.texts()).toContain("连接 · 4");
    app.onDialog(() => "全部关闭");
    await app.press("全部关闭");
    expect(app.texts()).toContain("暂无连接");
    await app.clock!.runFor(2200);
    expect(app.texts()).not.toContain("已关闭全部连接");
  });
  test("activity: empty connections and logs", async () => {
    const app = await launch("empty");
    await app.clock!.runFor(300);
    expect(app.texts()).toContain("暂无连接");
    await app.press("日志");
    expect(app.texts()).toContain("暂无日志");
  });
  test("logs: pause, buffer, resume, filter, copy, export and undo", async () => {
    const app = await launch();
    await app.setColorScheme("light");
    await app.clock!.runFor(400);
    await app.press("日志");
    await app.press("暂停");
    await app.clock!.runFor(6200);
    expect(app.texts()).toContain("已暂停 · 新记录 · 2");
    await app.press("继续");
    expect(app.texts()).toContain("TCP video.example.com:443");
    await app.press("label:最低日志级别");
    await app.press("text:调试");
    expect(app.texts()).toContain("*** 密码=***");
    expect(app.texts()).toContain("DNS cache hit");
    await app.type("搜索日志", "503");
    expect(app.texts()).not.toContain("DNS cache hit");
    await app.press("复制");
    expect(app.texts()).toContain("已复制日志");
    await app.press("导出…");
    expect(app.texts()).toContain("已导出");
    await app.clear("搜索日志");
    await app.press("清空");
    expect(app.texts()).toContain("暂无日志");
    await app.press("撤销");
    expect(app.texts()).toContain("DNS cache hit");
    await app.press("清空");
    await app.clock!.runFor(8100);
    expect(app.texts()).not.toContain("撤销");
  });
}
