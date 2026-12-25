import { expect, test } from "nsh/test";
import { createFixture } from "../shared/api/fixture";
import type { LogLevel } from "../shared/api/types";
import { useBusinessLayer } from "../shared/live";
import { createDiagnostics } from "../shared/state/diagnostics";

test("resetting the diagnostics gives the core its log level back", async () => {
  const api = createFixture();
  const levels: LogLevel[] = [];
  api.Activity.setLogLevel = async level => { levels.push(level); };
  await useBusinessLayer(api);
  const store = createDiagnostics();
  store.setLevel("debug");
  store.reset();
  expect(store.level()).toBe("info");
  expect(levels).toEqual(["debug", "info"]);
});
