import { longRate, shortRate } from "../traffic";

type Rates = { up: number; down: number };

// The Windows notification area is a square, often only 16 physical pixels.
// Draw whole-pixel strokes so the result is independent of the installed fonts.
const glyphs: Record<string, number[]> = {
  "0": [7, 5, 5, 5, 7], "1": [2, 6, 2, 2, 7], "2": [7, 1, 7, 4, 7],
  "3": [7, 1, 7, 1, 7], "4": [5, 5, 7, 1, 1], "5": [7, 4, 7, 1, 7],
  "6": [7, 4, 7, 5, 7], "7": [7, 1, 2, 2, 2], "8": [7, 5, 7, 5, 7],
  "9": [7, 5, 7, 1, 7], K: [5, 5, 6, 5, 5], M: [5, 7, 7, 5, 5], G: [7, 4, 5, 5, 7],
  "↑": [2, 7, 2, 2, 2], "↓": [2, 2, 2, 7, 2],
};

function row(bytes: number, arrow: "↑" | "↓", y: number) {
  const compact = bytes >= 999.5 * 1024 ** 2 ? Math.min(999, Math.round(bytes / 1024 ** 3)) + "G" : shortRate(bytes);
  const digits = compact.replace(".", "");
  // Three-digit rates use the arrow's cell. Order and colors remain fixed.
  const cells = digits.length < 4 ? arrow + digits.padStart(3) : digits;
  let path = "";
  for (let i = 0; i < cells.length; i++) {
    const rows = glyphs[cells[i]];
    if (!rows) continue;
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 3; c++) {
        if (rows[r] & (4 >> c)) path += `M${i * 4 + c + 1} ${y + r}h1v1h-1z`;
      }
    }
  }
  if (compact.includes(".")) path += `M8 ${y + 5}h1v1h-1z`;
  return path;
}

function speedIcon({ up, down }: Rates) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><rect width="16" height="16" rx="2" fill="#162336"/><path fill="#FFDA92" d="${row(up, "↑", 2)}"/><path fill="#9DE4FF" d="${row(down, "↓", 9)}"/></svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

export function traySpeedDisplay(os: "windows" | "linux" | "macos", rates: Rates, visible: boolean) {
  const show = visible && os !== "macos";
  const lines = show ? `↑ ${longRate(rates.up)}\n↓ ${longRate(rates.down)}` : "";
  return {
    icon: show && os === "windows" ? speedIcon(rates) : undefined,
    title: show && os === "linux" ? [{ text: lines }] : undefined,
    tooltipSuffix: show ? "\n" + lines : "",
  };
}
