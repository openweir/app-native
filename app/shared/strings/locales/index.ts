import deDE from "./de-DE";
import esES from "./es-ES";
import frFR from "./fr-FR";
import itIT from "./it-IT";
import jaJP from "./ja-JP";
import koKR from "./ko-KR";
import ptBR from "./pt-BR";
import zhTW from "./zh-TW";

type Pattern = { match: RegExp; names: string[]; text: string; fixed: number; strict: boolean; glue: boolean };
type Catalog = { exact: Map<string, string>; patterns: Pattern[]; seen: Map<string, string> };

const sources: Record<string, Record<string, string>> = {
  "zh-TW": zhTW, "ja-JP": jaJP, "ko-KR": koKR, "de-DE": deDE, "fr-FR": frFR, "es-ES": esES, "it-IT": itIT, "pt-BR": ptBR,
};
const catalogs = new Map<string, Catalog>();
const placeholder = /\{([^{}]+)\}/g;
const numeric = new Set(["count", "n", "total", "minutes", "hours", "seconds", "ms", "percent", "nodeCount"]);
// A number: 3, 12.5, 12,5 or 1,234,567. An address such as 198.51.100.23 is not one.
const number = "(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:[.,]\\d+)?)";
// Values the app shows as they are: addresses, hosts, versions and what the user typed.
const verbatim = new Set(["ip", "host", "address", "email", "version", "query", "protocol", "kernel"]);
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function catalog(lang: string): Catalog | undefined {
  const built = catalogs.get(lang);
  if (built) return built;
  const source = sources[lang];
  if (!source) return undefined;
  const table: Catalog = { exact: new Map(), patterns: [], seen: new Map() };
  for (const [english, text] of Object.entries(source)) {
    const parts = english.split(placeholder);
    if (parts.length === 1) {
      table.exact.set(english, text);
      continue;
    }
    const names = parts.filter((_, index) => index % 2 === 1);
    const literal = parts.filter((_, index) => index % 2 === 0).join("");
    const expression = parts.map((part, index) => index % 2 === 0 ? escape(part) : numeric.has(part) ? number : "([\\s\\S]+?)").join("");
    table.patterns.push({
      match: new RegExp(`^${expression}$`), names, text, fixed: literal.length,
      strict: /\p{L}/u.test(literal) || names.some(name => numeric.has(name)),
      glue: !/\p{L}/u.test(literal),
    });
  }
  table.patterns.sort((a, b) => b.fixed - a.fixed);
  catalogs.set(lang, table);
  return table;
}

function fill(table: Catalog, english: string, depth: number): string {
  const exact = table.exact.get(english);
  if (exact !== undefined) return exact;
  for (const pattern of table.patterns) {
    if (depth > 0 && !pattern.strict) continue;
    const found = pattern.match.exec(english);
    if (!found) continue;
    const values = new Map(pattern.names.map((name, index) => [name, found[index + 1]]));
    let untranslated = false;
    const text = pattern.text.replace(placeholder, (whole, name: string) => {
      const value = values.get(name);
      if (value === undefined) return whole;
      if (verbatim.has(name)) return value;
      const filled = depth < 2 ? fill(table, value, depth + 1) : table.exact.get(value) ?? value;
      if (pattern.glue && /^\d+$/.test(name) && filled === value && /\p{L}/u.test(value)) untranslated = true;
      return filled;
    });
    if (!untranslated) return text;
  }
  return english;
}

/** English UI text in another language: its entry, else the first template that matches, the
 * placeholders filled with the parts of the English they matched, those translated the same way.
 * Inside a placeholder only templates with words of their own or a number apply, so a name
 * that happens to hold a separator stays as it is; a template of only placeholders and
 * separators applies only when the phrases it joins translate too, so it never half-translates. */
export function localize(lang: string, english: string): string {
  const table = catalog(lang);
  if (!table) return english;
  const known = table.seen.get(english);
  if (known !== undefined) return known;
  const result = fill(table, english, 0);
  if (table.seen.size > 2000) table.seen.clear();
  table.seen.set(english, result);
  return result;
}
