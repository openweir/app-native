import { expect, test } from "nsh/test";
import { createFixture, withNestedAuto } from "../shared/api/fixture";
import { createBusinessHome } from "../shared/home/business";
import { useBusinessLayer } from "../shared/live";

const settle = (ms = 50) => new Promise<void>(resolve => setTimeout(resolve, ms));

test("global mode on an automatic group keeps that choice and shows the node it ends on: through a group, before a pick, and after measuring", async () => {
  const api = createFixture();
  await withNestedAuto(api);
  await useBusinessLayer(api);
  const home = createBusinessHome();
  const global = () => home.groups().find(group => group.name === "GLOBAL");
  await settle();
  home.setMode("global");
  for (let waited = 0; waited < 10; waited++) await settle();
  expect(global()?.now).toBe("Auto");
  expect(global()?.node?.name).toBe("Singapore 01");
  expect(global()?.node?.latency).toBe(undefined);
  expect(global()?.node?.region.point.length).toBe(2);

  await api.Home.selectProxy("Auto", "");
  home.setMode("smart");
  await settle();
  home.setMode("global");
  for (let waited = 0; waited < 10; waited++) await settle();
  expect(global()?.now).toBe("Auto");
  expect(global()?.node).toBe(null);

  await home.testDelays();
  await settle();
  expect(global()?.now).toBe("Auto");
  expect(global()?.node?.name).toBe("Singapore 01");
  expect(global()?.node?.latency).toBe(64);
  expect(global()?.node?.region.code).toBe("SG");
});
