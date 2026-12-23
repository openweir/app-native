import { cleanup, computed, effect, lifecycle, signal, untracked } from "nsh";

/** Text saved when its field is left, or its page or the app, which report no blur.
 * `clean` gives the text as it is saved, or null to refuse it; a refused text stays in the field. */
export function createDraft(kept: () => string, clean: (text: string) => string | null, save: (text: string) => void) {
  const current = computed(kept);
  const text = signal(untracked(current));
  const refused = signal(false);
  effect(() => { text.set(current()); refused.set(false); });
  function commit() {
    const before = untracked(kept);
    const usable = clean(untracked(text));
    refused.set(usable === null);
    if (usable === before) text.set(before);
    else if (usable !== null) save(usable);
  }
  effect(() => { if (lifecycle() === "background") untracked(commit); });
  cleanup(commit);
  return {
    value: () => text(),
    refused: () => refused(),
    change(next: string) { text.set(next); refused.set(false); },
    commit,
  };
}
