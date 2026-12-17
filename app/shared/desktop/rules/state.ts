import { batch, signal } from "nsh";
import { createFeedback } from "../../../ui/Feedback";
import { planStore, type Group, type Rule } from "../../state/plans";
import { groupName, ruleName } from "../../fixtures/rules";
import { t } from "./strings";

export type Tab = "rules" | "groups";
export type DesktopGroup = Group & { url?: string; interval?: number };
export type RuleRequest = { index: number | null; prefill?: Partial<Rule> };
export type PlanNaming = "new" | "duplicate" | "rename";

const viewed = signal<string | null>(null);
const tab = signal<Tab>("rules");

export function createRulesPage() {
  const store = planStore;
  const exists = (id: string) => store.plans().some(plan => plan.id === id);
  const shown = () => { const id = viewed(); return id && exists(id) ? id : store.current(); };
  const feedback = createFeedback();
  const rule = signal<RuleRequest | null>(null);
  const group = signal<{ name: string | null } | null>(null);
  const naming = signal<PlanNaming | null>(null);
  const network = signal<{ id: string | null } | null>(null);
  const exit = signal<"warp" | "gate" | null>(null);
  const query = signal("");
  const groupShown = signal<string | null>(null);

  const nameOf = (id: string) => {
    const plan = store.plans().find(item => item.id === id);
    return !plan || plan.builtin ? t.defaultPlan : plan.source?.name ?? plan.name;
  };

  return {
    store, feedback, shown, nameOf, rule, group, naming, network, exit, query, groupShown,
    tab: () => tab(), setTab: (value: Tab) => tab.set(value),
    readOnly: () => store.readOnly(shown()),
    show: (id: string) => viewed.set(id === store.current() ? null : id),
    use(id: string) {
      batch(() => { store.use(id); viewed.set(null); });
    },
    sync: () => store.view(shown() === store.current() ? null : shown()),
    deleteRule(index: number) {
      const removed = store.plan().rules[index];
      if (!removed || removed.kind === "MATCH") return;
      const plan = shown();
      store.removeRule(index);
      feedback.show({ message: t.deleted(ruleName(removed)), seconds: 5, undo: () => {
        if (shown() !== plan) viewed.set(plan);
        store.view(plan === store.current() ? null : plan);
        store.insertRule(index, removed);
      } });
    },
    duplicateRule(index: number) {
      const rule = store.plan().rules[index];
      if (rule && rule.kind !== "MATCH") store.insertRule(index + 1, { ...rule });
    },
    routeRule(index: number, target: string) {
      const rule = store.plan().rules[index];
      if (rule && rule.target !== target) store.updateRule(index, { ...rule, target });
    },
    deleteGroup(name: string) {
      const groups = store.plan().groups;
      const at = groups.findIndex(item => item.name === name);
      if (at < 0 || store.uses(name) > 0) return;
      const removed = groups[at];
      const plan = shown();
      store.removeGroup(name);
      feedback.show({ message: t.deleted(groupName(name)), seconds: 5, undo: () => {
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
