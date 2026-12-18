import type { Plan } from "./plans";

export const templateSource = "template";

/** A copy's name: the original's, then the first number no plan has taken, alike in every language. */
export function copyName(name: string, taken: string[]) {
  for (let n = 1; ; n++) if (!taken.includes(`${name} - ${n}`)) return `${name} - ${n}`;
}
export const blankSource = ":blank";

export function blankOf(template: Plan): Plan {
  const fallback = template.rules[template.rules.length - 1];
  const kept = new Set<string>();
  const keep = (name: string) => {
    const group = template.groups.find(item => item.name === name);
    if (!group || kept.has(name)) return;
    kept.add(name);
    group.options.forEach(keep);
  };
  keep(fallback.target);
  const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
  return { ...copy(template), groups: copy(template.groups.filter(group => kept.has(group.name))), rules: [copy(fallback)] };
}
