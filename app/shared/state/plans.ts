import { signal } from "nsh";
import { templateGroups, templateRules } from "../fixtures/template.generated";
import type { TemplateGroup, TemplateRule } from "../fixtures/template.generated";

// 我的方案 (D24, D28): plans the user edits. Each starts as a copy of the bundled routing template;
// the default plan can always go back to it. Rules match top to bottom and MATCH (其他流量) stays
// last. Until the routing backend lands, this store keeps the plans in memory.

/** The routing choice that is the subscription's own rules rather than a plan. */
export const SUBSCRIPTION = "subscription";

export type Group = TemplateGroup;
export type Rule = TemplateRule;
export interface Plan { id: string; name: string; builtin: boolean; groups: Group[]; rules: Rule[] }

/** The outbounds a rule or a group can name besides the plan's groups. */
export const outbounds = ["DIRECT", "REJECT"];

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const fresh = (): Plan => ({ id: "default", name: "", builtin: true, groups: copy(templateGroups), rules: copy(templateRules) });

export function createPlans() {
  const plans = signal<Plan[]>([fresh()]);
  /** What routes the traffic: a plan's id, or "subscription" for the subscription's own rules. */
  const current = signal("default");
  let made = 0;
  const plan = () => plans().find(item => item.id === current()) ?? plans()[0];
  const usingSubscription = () => current() === SUBSCRIPTION;
  function edit(change: (plan: Plan) => Plan) {
    plans.update(list => list.map(item => item.id === current() ? change(item) : item));
  }
  const last = () => plan().rules.length - 1;

  return {
    plans: () => plans(),
    current,
    plan,
    usingSubscription,
    /** Route with the subscription's own rules, or with a plan. */
    use: (id: string) => current.set(id),
    /** The default plan differs from the bundled template. */
    modified: () => {
      const base = plans().find(item => item.builtin);
      return !!base && JSON.stringify([base.groups, base.rules]) !== JSON.stringify([templateGroups, templateRules]);
    },

    // Rules: index-based, MATCH pinned last.
    addRule(rule: Rule) {
      edit(item => ({ ...item, rules: [...item.rules.slice(0, -1), rule, item.rules[item.rules.length - 1]] }));
    },
    updateRule(index: number, rule: Rule) {
      edit(item => ({ ...item, rules: item.rules.map((old, at) => at === index ? (old.kind === "MATCH" ? { ...old, target: rule.target } : rule) : old) }));
    },
    removeRule(index: number) {
      if (index >= last()) return;
      edit(item => ({ ...item, rules: item.rules.filter((_, at) => at !== index) }));
    },
    moveRule(from: number, to: number) {
      const end = last() - 1;
      const target = Math.max(0, Math.min(end, to));
      if (from > end || from === target) return;
      edit(item => {
        const rules = [...item.rules];
        const [moved] = rules.splice(from, 1);
        rules.splice(target, 0, moved);
        return { ...item, rules };
      });
    },

    // Groups: by name; a rename follows into the rules and the other groups that name it.
    addGroup(group: Group) {
      edit(item => ({ ...item, groups: [...item.groups, group] }));
    },
    updateGroup(name: string, group: Group) {
      const rename = (value: string) => value === name ? group.name : value;
      edit(item => ({
        ...item,
        groups: item.groups.map(old => old.name === name ? group : { ...old, options: old.options.map(rename) }),
        rules: item.rules.map(rule => ({ ...rule, target: rename(rule.target) })),
      }));
    },
    /** How many rules and groups name a group: a group in use is not removed. */
    uses(name: string) {
      return plan().rules.filter(rule => rule.target === name).length + plan().groups.filter(group => group.options.includes(name)).length;
    },
    removeGroup(name: string) {
      edit(item => ({ ...item, groups: item.groups.filter(group => group.name !== name) }));
    },

    // Plans.
    newPlan(name: string) {
      const id = `plan-${++made}`;
      plans.update(list => [...list, { ...fresh(), id, name, builtin: false }]);
      current.set(id);
    },
    duplicate(name: string) {
      const id = `plan-${++made}`;
      plans.update(list => [...list, { ...copy(plan()), id, name, builtin: false }]);
      current.set(id);
    },
    rename(name: string) {
      edit(item => item.builtin ? item : { ...item, name });
    },
    removePlan() {
      if (usingSubscription() || plan().builtin) return;
      const gone = current();
      current.set("default");
      plans.update(list => list.filter(item => item.id !== gone));
    },
    /** The default plan back to the bundled template. */
    reset() {
      plans.update(list => list.map(item => item.builtin ? fresh() : item));
    },
  };
}

export type PlanStore = ReturnType<typeof createPlans>;
export const planStore = createPlans();
