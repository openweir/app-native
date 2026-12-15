import { batch, signal } from "nsh";
import { createFeedback } from "../../../ui/Feedback";
import { planStore, type Group, type Rule } from "../../state/plans";
import { groupName, ruleName } from "../../fixtures/rules";
import { t } from "./strings";

// What the 规则 page keeps while it shows: the plan it shows (the one in use unless the user picked
// another in the list), the tab, which form is open, and the one notice (an undo). The plan shown is
// module-level, so 规则 comes back on the same plan after a look at another entry.

export type Tab = "rules" | "groups";
/** A group as the desktop's form edits it: the template's fields, and a url-test's address and interval. */
export type DesktopGroup = Group & { url?: string; interval?: number };
export type RuleRequest = { index: number | null; prefill?: Partial<Rule> };
export type PlanNaming = "new" | "duplicate" | "rename";

const viewed = signal<string | null>(null);
const tab = signal<Tab>("rules");

export function createRulesPage() {
  const store = planStore;
  const exists = (id: string) => store.plans().some(plan => plan.id === id);
  /** The plan the page shows: the one picked in the list, else the one in use. */
  const shown = () => { const id = viewed(); return id && exists(id) ? id : store.current(); };
  const feedback = createFeedback();
  const rule = signal<RuleRequest | null>(null);
  const group = signal<{ name: string | null } | null>(null);
  const naming = signal<PlanNaming | null>(null);
  const network = signal<{ id: string | null } | null>(null);
  const exit = signal<"warp" | "gate" | null>(null);

  /** A plan's name as the page writes it: 默认, a subscription's plan by the subscription's name (D189),
   * or the user's. */
  const nameOf = (id: string) => {
    const plan = store.plans().find(item => item.id === id);
    return !plan || plan.builtin ? t.defaultPlan : plan.source?.name ?? plan.name;
  };

  return {
    store, feedback, shown, nameOf, rule, group, naming, network, exit,
    tab: () => tab(), setTab: (value: Tab) => tab.set(value),
    /** The plan shown is a subscription's (D189): read only. */
    readOnly: () => store.readOnly(shown()),
    /** Shows a plan (the list's selection), and edits go to it. */
    show: (id: string) => viewed.set(id === store.current() ? null : id),
    /** Routes every subscription with a plan (D189) and shows it. */
    use(id: string) {
      batch(() => { store.use(id); viewed.set(null); });
    },
    /** The plan the store edits follows the one shown. */
    sync: () => store.view(shown() === store.current() ? null : shown()),
    /** Deletes a rule, with 撤销 for 8 seconds (D39: deleting a rule is not confirmed). */
    deleteRule(index: number) {
      const removed = store.plan().rules[index];
      if (!removed || removed.kind === "MATCH") return;
      const plan = shown();
      store.removeRule(index);
      feedback.show({ message: t.deletedRule(ruleName(removed)), undo: () => {
        if (shown() !== plan) viewed.set(plan);
        store.view(plan === store.current() ? null : plan);
        store.addRule(removed, true);
        store.moveRule(0, index);
      } });
    },
    /** Deletes a group no rule or group uses, with 撤销. */
    deleteGroup(name: string) {
      const groups = store.plan().groups;
      const at = groups.findIndex(item => item.name === name);
      if (at < 0 || store.uses(name) > 0) return;
      const removed = groups[at];
      const plan = shown();
      store.removeGroup(name);
      feedback.show({ message: t.deletedGroup(groupName(name)), undo: () => {
        if (shown() !== plan) viewed.set(plan);
        store.view(plan === store.current() ? null : plan);
        store.addGroup(removed);
        const after = store.plan().groups[at];
        if (after && after.name !== removed.name) store.moveGroup(removed.name, after.name);
      } });
    },
  };
}

export type RulesPage = ReturnType<typeof createRulesPage>;
