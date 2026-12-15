import { utf8Size } from "../traffic";
import { computed, signal, effect } from "nsh";
import type { Plans } from "../api/types";
import { business, whenLive } from "../live";
import { samples } from "../samples";
import { subscriptionGroups, subscriptionRules } from "../fixtures/rules";
import { templateGroups, templateRules, templateVersion } from "../fixtures/template.generated";
import type { TemplateGroup, TemplateRule } from "../fixtures/template.generated";
import { shown } from "../strings/feedback";
import { subscriptionStrings } from "../strings/subscriptions";
import { profileView } from "./subscriptions";

// 我的方案 (D24, D28): plans the user edits. Each starts as a copy of the bundled routing template;
// the default plan can always go back to it. Rules match top to bottom and MATCH (其他流量) stays
// last.
//
// One plan routes everything (D189): a single choice, which choosing, pooling, importing or updating a
// subscription never changes. A subscription that brings rules has them extracted into a plan of its
// own when it is fetched: an ordinary plan that routes any pool, but read only (its next fetch would
// undo an edit), so it is copied to be changed.

export type Group = TemplateGroup & {
  members?: { name?: { mode: string; pattern: string }; nodes?: { source: string; name: string }[]; node_order?: { name: string; after: number }[]; regions?: string[]; sources?: string[]; exclude?: { mode: string; pattern: string } };
  settings?: Record<string, unknown>;
};
export type Rule = TemplateRule;
export interface Plan { id: string; name: string; builtin: boolean; groups: Group[]; rules: Rule[];
  /** When it last changed, in seconds (D63); a fresh 默认 has its template's date. */ updated?: number;
  /** The subscription its rules were extracted from (D189), by its name now; null for the others. */ source?: { id: string; name: string } | null;
  /** Extracted from a subscription and refreshed with it (D189): it is shown, used and copied, not edited. */ readOnly?: boolean }

/** The outbounds a rule or a group can name besides the plan's groups. */
export const outbounds = ["DIRECT", "REJECT"];

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The samples' extracted plan (D189): the rules and groups the sample subscription Clash 配置 brings,
 * fetched two hours ago as its card says. Its name is the subscription's, in the app's language. */
function sampleExtracted(): Plan {
  const name = () => subscriptionStrings[shown()].names[0];
  return {
    id: "main-rules", get name() { return name(); }, builtin: false, readOnly: true, updated: Math.floor(Date.now() / 1000) - 2 * 3600,
    source: { id: "main", get name() { return name(); } },
    groups: subscriptionGroups.map(group => ({ ...group, options: [...group.options] })),
    rules: subscriptionRules.map(([line, target]) => {
      const [kind, value = "", option] = line.split(",");
      return option === "no-resolve" ? { kind, value, target, noResolve: true } : { kind, value, target };
    }),
  };
}

/** Where a check for a newer routing template stands (D35). */
export type TemplateCheck = "idle" | "checking" | "latest" | "updated" | "failed";

export function createPlans() {
  // The routing template in use: the bundled one until a check brings a newer one.
  const template = signal({ version: templateVersion as { version: number; generated: string }, groups: templateGroups, rules: templateRules });
  const check = signal<TemplateCheck>("idle");
  const fresh = (): Plan => ({ id: "default", name: "", builtin: true, groups: copy(template().groups), rules: copy(template().rules) });
  const plans = signal<Plan[]>(samples ? [fresh(), sampleExtracted()] : [fresh()]);
  // What routes the traffic (D189): one plan for every subscription, 默认 until another is chosen. The
  // business layer keeps it (`selected`, as it lists it); the samples, `chosen`.
  const chosen = signal("default");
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
    // A fetch extracts a subscription's rules into its plan again; importing, renaming or deleting one
    // adds, renames or drops that plan (D189): the plans are read again when the subscriptions change.
    const fetched = computed(() => profileView().rows.map(row => `${row.id}\t${row.name}\t${row.updatedAt}`).join("\n"));
    effect(() => { fetched(); enqueue(); });
    return enqueue();
  });
  function create(name: string, source: string) {
    const sources = sourcesOf();
    return enqueue(async api => api.usePlan(await api.create(name, source), sources));
  }
  const current = () => {
    const live = selected();
    if (business() && live) return live;
    const id = chosen();
    return plans().some(item => item.id === id) ? id : "default";
  };
  const setCurrent = (id: string) => chosen.set(id);
  let made = 0;
  // The plan a plan's page shows and edits (D49); the one in use otherwise.
  const viewing = signal<string | null>(null);
  const target = () => viewing() ?? current();
  const plan = () => plans().find(item => item.id === target()) ?? plans()[0];
  /** Whether a plan (the one shown and edited, unless another is named) is a subscription's: read only (D189). */
  const readOnly = (id = target()) => !!plans().find(item => item.id === id)?.readOnly;
  const now = () => Math.floor(Date.now() / 1000);
  function edit(change: (plan: Plan) => Plan) {
    if (readOnly()) return;
    plans.update(list => list.map(item => item.id === target() ? { ...change(item), updated: now() } : item));
    if (business()) {
      const item = plan();
      const document = JSON.stringify(item);
      enqueue(api => api.update(item.id, document));
    }
  }
  const last = () => plan().rules.length - 1;

  return {
    plans: () => plans(),
    error: () => error(),
    refresh: () => enqueue(),
    current,
    plan,
    readOnly,
    /** Follow the subscriptions in use (from the profiles): choosing a plan keeps them in use. */
    follow(sources: () => string[]) { sourcesOf = sources; },
    /** Route every subscription with a plan (D189), keeping the ones in use. */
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
    /** When a plan last changed (D63): its own edits; a subscription's, when it was last fetched (D189);
     * else its template's date. */
    updatedOf: (item: Plan) => item.updated ?? (item.source && profileView().rows.find(row => row.id === item.source!.id)?.updatedAt)
      ?? Math.floor(Date.parse(template().version.generated) / 1000),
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
    /** A copy of the plan shown, the user's own: a subscription's too, which is how one is changed (D189). */
    duplicate(name: string) {
      if (business()) return create(name, plan().id);
      const id = `plan-${++made}`;
      plans.update(list => [...list, { ...copy(plan()), id, name, builtin: false, source: null, readOnly: false, updated: now() }]);
      setCurrent(id);
    },
    rename(name: string) {
      edit(item => item.builtin ? item : { ...item, name });
    },
    removePlan() {
      if (readOnly() || plan().builtin) return;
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
      if (readOnly()) return;
      if (business()) return enqueue(api => api.restore());
      plans.update(list => list.map(item => item.builtin ? fresh() : item));
    },
    /** Only 默认, as the template has it, used everywhere (抹掉所有内容和设置). */
    erase() {
      plans.set([fresh()]);
      chosen.set("default");
    },
  };
}

export type PlanStore = ReturnType<typeof createPlans>;
export const planStore = createPlans();
