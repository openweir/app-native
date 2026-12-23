import { expect, test } from "nsh/test";
import { createFixture } from "../shared/api/fixture";
import { useBusinessLayer } from "../shared/live";
import { blankNetwork, createNetworks } from "../shared/state/networks";

const settle = (ms = 50) => new Promise<void>(resolve => setTimeout(resolve, ms));

test("WARP turned on while disconnected registers once the tunnel connects, not before", async () => {
  const base = createFixture();
  let registrations = 0;
  await useBusinessLayer({ ...base, Networks: { ...base.Networks, async registerWarp(via, protocol, reset) {
    registrations++;
    return base.Networks.registerWarp(via, protocol, reset);
  } } });
  const networks = createNetworks();
  await settle();
  const { via, protocol } = networks.warp();
  networks.setWarp({ enabled: true, via, protocol });
  await settle();
  expect(registrations).toBe(0);
  expect(networks.failure("warp")).toBe(null);
  expect(networks.warp().registered).toBe(undefined);
  await base.Tunnel.connect();
  for (let waited = 0; waited < 40 && !networks.warp().registered; waited++) await settle();
  expect(registrations > 0).toBe(true);
  expect(networks.warp().registered?.device).toBe("7c1e08");
});

test("a rule names an exit or a network by the id the core knows, however it is called", async () => {
  await useBusinessLayer(createFixture());
  const networks = createNetworks();
  await settle();
  const { via, protocol } = networks.warp();
  networks.setWarp({ enabled: true, via, protocol });
  const id = networks.add({ ...blankNetwork("tailscale", "phone"), name: "Home" });
  expect(networks.targets()).toEqual([`mesh:${id}`]);
  expect(networks.targets("egress:warp")).toEqual([`mesh:${id}`, "egress:warp"]);
  expect(networks.networkAt(`mesh:${id}`)).toBe("Home");
  expect(networks.networkAt("egress:warp")).toBe(undefined);
  networks.remove(id);
  expect(createNetworks().add({ ...blankNetwork("tailscale", "phone"), name: "Work" })).not.toBe(id);
});
