import { expect, open, test } from "nsh/test";

// The bar is the system's own and takes no press here.
const settingsTab = 5;
const launch = async (params: Record<string, unknown> = {}) => {
  const app = await open("./Fixture.tsx", { platform: "android", width: 412, height: 844, safeArea: { top: 24, bottom: 24, left: 0, right: 0 },
    locale: "zh-CN", clock: {}, colorScheme: "light", host: { params } });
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
