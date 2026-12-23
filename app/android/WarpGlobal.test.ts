import { expect, test } from "nsh/test";
import { createFixture, withWarp } from "../shared/api/fixture";
import { createBusinessHome } from "../shared/home/business";
import { useBusinessLayer } from "../shared/live";

const settle = (ms = 50) => new Promise<void>(resolve => setTimeout(resolve, ms));

test("global mode with nothing chosen settles on an ordinary node, however fast WARP is", async () => {
  const api = createFixture();
  await withWarp(api);
  await api.Home.selectProxy("GLOBAL", "DIRECT");
  await useBusinessLayer(api);
  const home = createBusinessHome();
  const global = () => home.groups().find(item => item.name === "GLOBAL");
  await settle();
  home.setMode("global");
  for (let waited = 0; waited < 40 && global()?.now === "DIRECT"; waited++) await settle();
  expect(global()?.now).toBe("Singapore 01");
  expect(global()?.warp?.node.latency).toBe(41);
});
