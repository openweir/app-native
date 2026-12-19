import { expect, test } from "nsh/test";
import { createFixture, withGlobalAuto } from "../shared/api/fixture";
import { createBusinessHome } from "../shared/home/business";
import { useBusinessLayer } from "../shared/live";

const settle = (ms = 50) => new Promise<void>(resolve => setTimeout(resolve, ms));

test("global mode with the automatic group chosen follows it to the node it uses, with that node's region and latency", async () => {
  const api = createFixture();
  await withGlobalAuto(api);
  await useBusinessLayer(api);
  const home = createBusinessHome();
  const global = () => home.groups().find(group => group.name === "GLOBAL");
  await settle();
  home.setMode("global");
  for (let waited = 0; waited < 40 && global()?.now !== "Singapore 01"; waited++) await settle();
  expect(home.globalAuto()).toBe("Auto");
  await home.selectIn("GLOBAL", "Auto");
  await settle();
  const node = global()?.node;
  expect(node?.name).toBe("Tokyo 01");
  expect(node?.latency).toBe(147);
  expect(node?.region.code).toBe("JP");
  expect(node?.region.point.length).toBe(2);
});
