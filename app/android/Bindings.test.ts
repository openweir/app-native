import { expect, test } from "nsh/test";

// The real `openweir` module, linked into Android's headless runner (no business layer started):
// a patch or an edit that leaves fields out gets past decoding and fails only on the missing
// business layer. Before 1332adf the bindings required every field ("`patch`: `language` is
// missing"), which the shared fixture business layer hid (D152, D155).
const failure = async (call: () => Promise<unknown>) => {
  try { await call(); return ""; } catch (error) { return String((error as Error)?.message ?? error); }
};

test("a partial settings patch reaches the business layer through the real bindings", async () => {
  const { Settings } = await import("openweir");
  const message = await failure(() => Settings.update({ tunnelSettings: "{}" }));
  expect(message.includes("missing")).toBe(false);
  expect(message).toContain("unavailable");
  const appearance = await failure(() => Settings.update({ appearance: "dark" }));
  expect(appearance.includes("missing")).toBe(false);
});

test("a partial profile edit reaches the business layer through the real bindings", async () => {
  const { Profiles } = await import("openweir");
  const message = await failure(() => Profiles.edit("profile", { name: "Renamed" }));
  expect(message.includes("missing")).toBe(false);
  expect(message).toContain("unavailable");
});

test("routing plan selection reaches the business layer through the real bindings", async () => {
  const { Plans } = await import("openweir");
  const message = await failure(() => Plans.usePlan("default", ["first", "second"]));
  expect(message).toContain("unavailable");
});
