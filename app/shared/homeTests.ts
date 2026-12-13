import { expect, open, test, type Platform } from "nsh/test";
import { zh } from "./zh";

export function homeTests(platform: Platform) {
  const launch = () => open("./App.tsx", { width: platform === "android" ? 412 : 1360, height: 860, platform, clock: {}, colorScheme: "dark" });
  test("mode and speed testing are available only while connected", async () => {
    const app = await launch();
    async function checkControls(connected: boolean) {
      for (const mode of Object.values(zh.modes)) {
        expect(app.accessibility(`label:${mode}`)?.disabled).toBe(!connected);
      }
      if (platform === "android") {
        await app.press(`label:${zh.nodes}`);
        await app.clock!.runFor(500);
      }
      expect(app.texts().includes(zh.test)).toBe(connected);
      if (platform === "android") {
        await app.press(`label:${zh.back}`);
        await app.clock!.runFor(500);
      }
    }
    await checkControls(false);
    await app.press("id:connect");
    await app.clock!.runFor(1000);
    await checkControls(true);
    await app.press("id:connect");
    await app.clock!.runFor(600);
    await checkControls(false);
  });
  test("home renders and connects, cancels and disconnects", async () => {
    const app = await launch();
    expect(app.texts()).toContain(zh.title.off);
    await app.press("id:connect");
    expect(app.texts()).toContain(zh.title.connecting);
    await app.press("id:connect");
    await app.clock!.runFor(1000);
    expect(app.texts()).toContain(zh.title.off);
    await app.press("id:connect");
    await app.clock!.runFor(1000);
    expect(app.layout("id:connect")?.clipped).toBe(false);
    expect(app.accessibility("id:connect")?.label).toBe(`${zh.title.on}，${zh.action.on}`);
    expect(app.texts()).toContain(zh.title.on);
    expect(app.texts()).toContain(`${zh.session} 5.2 GB`);
    await app.press("id:connect");
    expect(app.texts()).toContain(zh.title.disconnecting);
    await app.clock!.runFor(600);
    expect(app.texts()).toContain(zh.title.off);
  });
  test("switches modes without dropping the connection", async () => {
    const app = await launch();
    await app.setColorScheme("light");
    await app.press("id:connect");
    await app.clock!.runFor(1000);
    await app.press(`label:${zh.modes.global}`);
    expect(app.accessibility(`label:${zh.modes.global}`)?.checked).toBe("true");
    expect(app.texts()).toContain(zh.title.on);
    await app.press(`label:${zh.modes.direct}`);
    expect(app.texts()).toContain(zh.direct);
    await app.press(`label:${zh.modes.smart}`);
    expect(app.texts()).toContain(zh.title.on);
  });
  test("filters nodes, retries a timeout and recovers on a different exit", async () => {
    const app = await launch();
    await app.press("id:connect");
    await app.clock!.runFor(1000);
    await app.press(`label:${zh.modes.global}`);
    if (platform === "android") {
      await app.press(`label:${zh.change}`);
      await app.clock!.runFor(500);
    }
    await app.press(`label:${zh.filter}，${zh.regions[3]}`);
    await app.press(`text:${zh.cities[3]} 01`);
    await app.clock!.runFor(1000);
    expect(app.texts()).toContain(zh.title.failed);
    await app.press(`label:${zh.action.failed}`);
    await app.clock!.runFor(1000);
    expect(app.texts()).toContain(zh.title.failed);
    await app.press("id:connect");
    await app.clock!.runFor(1000);
    expect(app.texts()).toContain(zh.title.on);
  });
}
