import { host } from "nsh";
import { createFixture, withHeldFiles, withWarp } from "../shared/api/fixture";
import { start } from "./Root";

start(async () => {
  const api = createFixture();
  const { via, chosenIn, heldFiles, shareStays } = host.params as { via?: string; chosenIn?: string; heldFiles?: boolean; shareStays?: boolean };
  if (heldFiles) withHeldFiles(api);
  if (shareStays) {
    const update = api.Settings.update;
    await update({ tunnelSettings: JSON.stringify({ proxy: { share: true, user: "ann" } }) });
    api.Settings.update = async patch => {
      if (patch.tunnelSettings == null) return update(patch);
      await new Promise(resolve => setTimeout(resolve, 1000));
      throw "inbound_failed";
    };
  }
  await withWarp(api, via ? { via } : {});
  if (chosenIn) await api.Home.selectProxy(chosenIn, "WARP 出口");
  await api.Tunnel.connect();
  return api;
});
