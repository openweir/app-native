import { expect, test } from "nsh/test";
import { traySpeedDisplay } from "../shared/desktop/traySpeedDisplay";

const rates = { up: 3584, down: 11264 };

test("tray: speeds stay upload first in both rows and the tooltip", () => {
  const win = traySpeedDisplay("windows", rates, true);
  const linux = traySpeedDisplay("linux", rates, true);
  expect(win.tooltipSuffix).toBe("\n↑ 3.5 KB/s\n↓ 11 KB/s");
  expect(linux.tooltipSuffix).toBe(win.tooltipSuffix);
  expect(linux.title?.[0].text).toBe(win.tooltipSuffix.slice(1));
  expect(win.title).toBe(undefined);
  expect(linux.icon).toBe(undefined);
  const rendered = decodeURIComponent(win.icon!);
  expect(rendered.includes('viewBox="0 0 16 16"')).toBe(true);
  const paths = rendered.split("<path ");
  expect(paths.length).toBe(3);
  const more = traySpeedDisplay("windows", { ...rates, up: 123456 }, true);
  const updated = decodeURIComponent(more.icon!).split("<path ");
  expect(updated[1] !== paths[1]).toBe(true);
  expect(updated[2]).toBe(paths[2]);
});

test("tray: turning the speed view off returns the normal icon and clears both rows", () => {
  for (const platform of ["windows", "linux", "macos"] as const) {
    const hidden = traySpeedDisplay(platform, rates, false);
    expect(hidden.icon).toBe(undefined);
    expect(hidden.title).toBe(undefined);
    expect(hidden.tooltipSuffix).toBe("");
  }
});
