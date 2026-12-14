import { utf8Size } from "../traffic";
import { signal, effect } from "nsh";
import type { Plans } from "../api/types";
import { business, whenLive } from "../live";
import { templateGroups, templateRules, templateVersion } from "../fixtures/template.generated";
import type { TemplateGroup, TemplateRule } from "../fixtures/template.generated";

// 我的方案 (D24, D28): plans the user edits. Each starts as a copy of the bundled routing template;
// the default plan can always go back to it. Rules match top to bottom and MATCH (其他流量) stays
// last.

/** The routing choice that is the subscription's own rules rather than a plan. */
export const SUBSCRIPTION = "subscription";

export type Group = TemplateGroup & {
  members?: { name?: { mode: string; pattern: string }; nodes?: { source: string; name: string }[]; regions?: string[]; sources?: string[]; exclude?: { mode: string; pattern: string } };
  settings?: Record<string, unknown>;
};
export type Rule = TemplateRule;
export interface Plan { id: string; name: string; builtin: boolean; groups: Group[]; rules: Rule[];
  /** When it last changed, in seconds (D63); a fresh 默认 has its template's date. */ updated?: number }

/** The outbounds a rule or a group can name besides the plan's groups. */
export const outbounds = ["DIRECT", "REJECT"];

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
/** Where a check for a newer routing template stands (D35). */
export type TemplateCheck = "idle" | "checking" | "latest" | "updated" | "failed";

export function createPlans() {
  // The routing template in use: the bundled one until a check brings a newer one.
  const template = signal({ version: templateVersion as { version: number; generated: string }, groups: templateGroups, rules: templateRules });
  const check = signal<TemplateCheck>("idle");
  const fresh = (): Plan => ({ id: "default", name: "", builtin: true, groups: copy(template().groups), rules: copy(template().rules) });
  const plans = signal<Plan[]>([fresh()]);
  // What routes the traffic, remembered per subscription (D43): a plan's id, or "subscription" for the
  // subscription's own rules. One never set uses 默认, as does one whose own rules are chosen but that
  // brings none (pasted nodes).
  let subscriptionOf: () => { key: string; rules: boolean; title: string } | undefined = () => undefined;
  const choices = signal<Record<string, string>>({});
  const selected = signal<string | null>(null);
  const error = signal("");
  let sourcesOf = (): string[] => [];
  let pending = Promise.resolve();
  let revision = 0;
  function enqueue(write?: (api: Plans) => Promise<void>) {
    const api = business()?.Plans;
    if (!api) return;
    const ticket = ++revision;
    pending = pending.then(async () => {
      if (write) {
        error.set("");
        try { await write(api); } catch (reason) { error.set(String(reason)); }
      }
      if (ticket !== revision) return;
      const data = JSON.parse(await api.list()) as { plans: Plan[]; current: string; template: Plan; version?: { version: number; generated: string } };
      if (ticket !== revision) return;
      template.set({ version: data.version ?? templateVersion, groups: data.template.groups, rules: data.template.rules });
      plans.set(data.plans);
      selected.set(data.current);
    }).catch(reason => { error.set(String(reason)); });
    return pending;
  }
  whenLive(() => {
    effect(() => { subscriptionOf()?.key; enqueue(); });
    return enqueue();
  });
  function create(name: string, source: string) {
    const sources = sourcesOf();
    return enqueue(async api => api.usePlan(await api.create(name, source), sources));
  }
  const current = () => {
    const live = selected();
    if (business() && live) return live;
    const subscription = subscriptionOf();
    // On the business layer the kernel routes a subscription by its own rules until a plan is chosen
    // for it (D163); the samples start on 默认.
    const id = choices()[subscription?.key ?? ""] ?? (business() && subscription?.rules ? SUBSCRIPTION : "default");
    if (id === SUBSCRIPTION) return subscription?.rules ? id : "default";
    return plans().some(item => item.id === id) ? id : "default";
  };
  const setCurrent = (id: string) => choices.update(map => ({ ...map, [subscriptionOf()?.key ?? ""]: id }));
  let made = 0;
  // The plan a plan's page shows and edits (D49); the one in use otherwise.
  const viewing = signal<string | null>(null);
  const target = () => viewing() ?? current();
  const plan = () => plans().find(item => item.id === target()) ?? plans()[0];
  const usingSubscription = () => target() === SUBSCRIPTION;
  const now = () => Math.floor(Date.now() / 1000);
  function edit(change: (plan: Plan) => Plan) {
    plans.update(list => list.map(item => item.id === target() ? { ...change(item), updated: now() } : item));
    if (business() && !usingSubscription()) {
      const item = plan();
      const document = JSON.stringify(item);
      enqueue(api => api.update(item.id, document));
    }
  }
  const last = () => plan().rules.length - 1;

  return {
    plans: () => plans(),
    error: () => error(),
    loaded: () => selected() !== null,
    refresh: () => enqueue(),
    current,
    plan,
    usingSubscription,
    /** Follow the subscription in use: its key, whether it brings rules, its name (from the profiles). */
    follow(subscription: () => { key: string; rules: boolean; title: string } | undefined, sources = () => [] as string[]) { sourcesOf = sources; subscriptionOf = subscription; choices.update(map => ({ ...map })); },
    /** Whether the subscription in use brings its own rules, and its name. */
    ownRules: () => !!subscriptionOf()?.rules,
    subscriptionName: () => subscriptionOf()?.title ?? "",
    /** Route with the subscription's own rules, or with a plan: for the subscription in use. */
    use(id: string, sources = sourcesOf()) {
      if (!business()) return setCurrent(id);
      return enqueue(api => api.usePlan(id, sources));
    },
    /** The default plan differs from the bundled template. */
    modified: () => {
      const base = plans().find(item => item.builtin);
      return !!base && JSON.stringify([base.groups, base.rules]) !== JSON.stringify([template().groups, template().rules]);
    },
    /** The routing template's date (MM-DD) and where a check for a newer one stands. */
    templateDate: () => template().version.generated.slice(5, 10),
    /** When a plan last changed (D63): its own edits, else its template's date. */
    updatedOf: (item: Plan) => item.updated ?? Math.floor(Date.parse(template().version.generated) / 1000),
    /** How big a plan is: its groups and rules as the app keeps them. */
    sizeOf: (item: Plan) => utf8Size(JSON.stringify({ groups: item.groups, rules: item.rules })),
    templateCheck: () => check(),
    /** Look for a newer routing template, by hand (D35). A newer one replaces the default plan when it is
     * unchanged; an edited default keeps its edits, and 恢复默认 brings the new template. */
    async checkTemplate() {
      if (check() === "checking") return;
      check.set("checking");
      const api = business();
      if (api) {
        error.set("");
        try {
          const result = await api.Profiles.checkTemplate(true);
          await enqueue();
          check.set(result === "up to date" ? "latest" : "updated");
        } catch (reason) { error.set(String(reason)); check.set("failed"); }
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 900));
      check.set("latest");
    },

    // Rules: index-based, MATCH pinned last.
    /** A new rule above MATCH, or first, where nothing before it can catch its traffic. */
    addRule(rule: Rule, first = false) {
      edit(item => ({ ...item, rules: first ? [rule, ...item.rules]
        : [...item.rules.slice(0, -1), rule, item.rules[item.rules.length - 1]] }));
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
    /** Moves a group to where another one is: the order groups are listed in (the node page, D39). */
    moveGroup(name: string, to: string) {
      edit(item => {
        const groups = [...item.groups];
        const from = groups.findIndex(group => group.name === name);
        const at = groups.findIndex(group => group.name === to);
        if (from < 0 || at < 0 || from === at) return item;
        const [moved] = groups.splice(from, 1);
        groups.splice(at, 0, moved);
        return { ...item, groups };
      });
    },
    addGroup(group: Group) {
      edit(item => ({ ...item, groups: [...item.groups, group] }));
    },
    updateGroup(name: string, group: Group) {
      const rename = (value: string) => value === name ? group.name : value;
      edit(item => ({
        ...item,
        groups: item.groups.map(old => old.name === name ? { ...old, ...group } : { ...old, options: old.options.map(rename) }),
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
      if (business()) return create(name, "");
      const id = `plan-${++made}`;
      plans.update(list => [...list, { ...fresh(), id, name, builtin: false, updated: now() }]);
      setCurrent(id);
    },
    duplicate(name: string) {
      if (business()) return create(name, plan().id);
      const id = `plan-${++made}`;
      plans.update(list => [...list, { ...copy(plan()), id, name, builtin: false, updated: now() }]);
      setCurrent(id);
    },
    rename(name: string) {
      edit(item => item.builtin ? item : { ...item, name });
    },
    removePlan() {
      if (usingSubscription() || plan().builtin) return;
      const gone = target();
      if (business()) { viewing.set(null); return enqueue(api => api.delete(gone)); }
      if (current() === gone) setCurrent("default");
      viewing.set(null);
      plans.update(list => list.filter(item => item.id !== gone));
    },
    /** Show and edit a plan on its page (null: the one in use again). */
    view: (id: string | null) => viewing.set(id),
    /** A plan's rules, for its card. */
    rulesOf: (id: string) => plans().find(item => item.id === id)?.rules ?? [],
    /** The default plan back to the bundled template. */
    reset() {
      if (business()) return enqueue(api => api.restore());
      plans.update(list => list.map(item => item.builtin ? fresh() : item));
    },
    /** Only 默认, as the template has it, used everywhere (抹掉所有内容和设置). */
    erase() {
      plans.set([fresh()]);
      choices.set({});
    },
  };
}

export type PlanStore = ReturnType<typeof createPlans>;
export const planStore = createPlans();
