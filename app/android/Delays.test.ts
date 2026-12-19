import { expect, test } from "nsh/test";
import { createFixture, withUntestedAndFailed } from "../shared/api/fixture";
import { createBusinessHome } from "../shared/home/business";
import { useBusinessLayer } from "../shared/live";

const settle = (ms = 50) => new Promise<void>(resolve => setTimeout(resolve, ms));

test("a node never tested has no latency, a node whose test failed times out, and global mode never takes the failed one for the fastest", async () => {
  const api = createFixture();
  await withUntestedAndFailed(api);
  await useBusinessLayer(api);
  const home = createBusinessHome();
  const latency = (name: string) => home.nodes().find(node => node.name === name)?.latency;
  await settle();
  expect(home.groups()[0]?.node?.name).toBe("Tokyo 01");
  expect(home.groups()[0]?.node?.latency).toBe(undefined);
  expect(latency("Tokyo 01")).toBe(undefined);
  expect(latency("Singapore 01")).toBe(null);
  expect(latency("Singapore 02")).toBe(88);
  home.setMode("global");
  for (let waited = 0; waited < 40 && home.groups()[0]?.now !== "Singapore 02"; waited++) await settle();
  expect(home.groups()[0]?.name).toBe("GLOBAL");
  expect(home.groups()[0]?.now).toBe("Singapore 02");
  expect(home.groups()[0]?.node?.latency).toBe(88);
});
