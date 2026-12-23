import { host } from "nsh";
import { createFixture, withWarp } from "../shared/api/fixture";
import { start } from "./Root";

start(async () => {
  const api = createFixture();
  const { via, chosenIn } = host.params as { via?: string; chosenIn?: string };
  await withWarp(api, via ? { via } : {});
  if (chosenIn) await api.Home.selectProxy(chosenIn, "WARP 出口");
  await api.Tunnel.connect();
  return api;
});
