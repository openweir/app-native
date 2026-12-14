import { expect, open, test } from "nsh/test";
import { cities } from "./fixtures/home";
import { homeStrings } from "./zh";

// The phone shell's flows (PhoneShell), the same on iOS and Android: tests open it with the samples.
export function phoneTests(platform: "ios" | "android") {
  const zh = homeStrings.zh;
  const en = homeStrings.en;
  const launch = (locale = "zh-CN") => open("./App.tsx", { platform, width: platform === "ios" ? 390 : 412, height: 844,
    safeArea: { top: platform === "ios" ? 54 : 24, bottom: platform === "ios" ? 34 : 24, left: 0, right: 0 },
    locale, clock: {}, colorScheme: "light", host: { params: { samples: true } } });

  test("globe pushes nodes; back and a global node return to the same home", async () => {
    const app = await launch();
    await app.press(`id:nodes`);
    await app.clock!.runFor(500);
    // Two levels (D66): the policy groups, then a group's page with its regions and nodes.
    expect(app.texts()).toContain(zh.groups[0]);
    await app.back();
    await app.clock!.runFor(500);
    // Global mode routes through one node, chosen on GLOBAL's page (D20, D33, D66).
    await app.press(`label:${zh.modes.global}`);
    await app.press(`id:nodes`);
    await app.clock!.runFor(500);
    await app.press("text:GLOBAL");
    await app.clock!.runFor(500);
    await app.press(`label:${zh.filterBy(zh.regions[0])}`);
    await app.press(`text:${cities[0]} 01 >> nth=0`);
    await app.clock!.runFor(500);
    await app.back();
    await app.clock!.runFor(500);
    expect(app.texts()).toContain(`${cities[0]} 01`);
    expect(app.layout("id:connect")?.clipped).toBe(false);
  });

  test("modes and speed tests work whether or not connected (D25)", async () => {
    const app = await launch();
    for (const mode of Object.values(zh.modes)) expect(app.accessibility(`label:${mode}`)?.disabled).toBe(false);
    await app.press(`id:nodes`);
    await app.clock!.runFor(500);
    expect(app.accessibility(`label:${zh.test}`)?.disabled).not.toBe(true);
  });

  test("cancel, change mode, select a timeout and recover", async () => {
    const app = await launch();
    await app.press("id:connect");
    await app.press("id:connect");
    await app.clock!.runFor(1000);
    expect(app.texts()).toContain(zh.title.off);
    await app.press("id:connect");
    await app.clock!.runFor(1000);
    await app.press(`label:${zh.modes.global}`);
    await app.press(`id:nodes`);
    await app.clock!.runFor(500);
    await app.press("text:GLOBAL");
    await app.clock!.runFor(500);
    await app.press(`label:${zh.filterBy(zh.regions[3])}`);
    await app.press(`text:${cities[3]} 01`);
    // A choice returns to the groups (D51), then back goes home.
    await app.clock!.runFor(500);
    await app.back();
    await app.clock!.runFor(1000);
    // A node that times out leaves the tunnel unprotected and says which node and why (D21).
    expect(app.texts().some(text => text.includes(zh.unreachable(`${cities[3]} 01`)))).toBe(true);
    expect(app.texts().some(text => text.includes(zh.noReply))).toBe(true);
  });

  test("the home follows the language: English on an English device", async () => {
    const app = await launch("en-US");
    await app.waitFor(`text:${en.action.off}`);
    expect(app.texts()).toContain(en.title.off);
    expect(app.texts()).not.toContain(zh.action.off);
  });

  test("without the samples the app starts empty and offers a way in", async () => {
    const app = await open("./App.tsx", { platform, width: 390, height: 844, locale: "zh-CN", clock: {} });
    await app.waitFor(`text:${zh.firstTitle}`);
    expect(app.shows("id:sign-in")).toBe(true);
    expect(app.shows("id:import")).toBe(true);
  });
}
