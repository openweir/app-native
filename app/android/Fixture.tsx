import { host } from "nsh";
import { createFixture, withHeldFiles, withWarp } from "../shared/api/fixture";
import { start } from "./Root";

start(async () => {
  const api = createFixture();
  const { via, chosenIn, heldFiles } = host.params as { via?: string; chosenIn?: string; heldFiles?: boolean };
  if (heldFiles) withHeldFiles(api);
  await withWarp(api, via ? { via } : {});
  if (chosenIn) await api.Home.selectProxy(chosenIn, "WARP 出口");
  await api.Tunnel.connect();
  return api;
});
