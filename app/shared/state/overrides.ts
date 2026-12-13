import { signal } from "nsh";

// Overrides (D28): YAML the user writes, merged over the configuration the routing in use makes.
// The global one applies with the subscription's rules and with a plan alike; a subscription's own
// applies while its rules are in use. Until the routing backend lands (whose Validate is the real
// check), this store keeps them in memory and checks only that the top level is a YAML mapping.

export const GLOBAL = "global";

/** The first problem in `text`, as a 1-based line and its reason; null when it reads as a mapping. */
export function check(text: string): { line: number; reason: "tab" | "mapping" } | null {
  const lines = text.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^\s*\t/.test(line)) return { line: index + 1, reason: "tab" };
    if (!line.trim() || /^\s/.test(line) || line.startsWith("#")) continue;
    if (!/^["']?[+\w.-]+["']?\s*:(\s|$)/.test(line)) return { line: index + 1, reason: "mapping" };
  }
  return null;
}

export function createOverrides() {
  const texts = signal<Record<string, string>>({});
  return {
    /** The text of `scope` (GLOBAL or a subscription's id), empty when it has none. */
    read: (scope: string) => texts()[scope] ?? "",
    has: (scope: string) => !!texts()[scope]?.trim(),
    /** Stores `text` for `scope` (empty removes it); a text that does not check is not stored. */
    write(scope: string, text: string) {
      if (text.trim() && check(text)) return false;
      texts.update(all => {
        const next = { ...all };
        if (text.trim()) next[scope] = text;
        else delete next[scope];
        return next;
      });
      return true;
    },
  };
}

export const overrideStore = createOverrides();
