import { computed, effect, Scroll, signal, untracked, View, type JSX } from "nsh";
import type { MenuItem } from "nsh/desktop";
import { Button, FieldRow, MenuButton, Notice, Page, RadioList, Row, Section, SelectRow, SwitchRow, os, type Crumb } from "../../../ui/Desktop";
import type { Skin } from "../../../ui/skin";
import type { Node } from "../../fixtures/home";
import { groupName, ruleName, templateRules } from "../../fixtures/rules";
import type { LiveGroup, LiveRegion } from "../../home/business";
import { nodeLabel } from "../../home/label";
import { errorText } from "../../live";
import { groupKinds, groupUse, kindText, ruleSummary } from "../../ruleLook";
import { ruleFault } from "../../ruleMatch";
import type { HomeState } from "../../state";
import type { Rule } from "../../state/plans";
import { common, say } from "../../strings/feedback";
import { zh } from "../../zh";
import { GroupDetail } from "../LiveServers";
import { ruleProblem, targetName } from "./dialogs";
import { ruleTargets } from "./RulesView";
import type { RulesPage } from "./state";
import { t } from "./strings";

const sets = [...new Set(templateRules.filter(rule => rule.kind === "RULE-SET").map(rule => rule.value))];
const kinds = ["DOMAIN-SUFFIX", "DOMAIN", "DOMAIN-KEYWORD", "RULE-SET", "IP-CIDR", "GEOIP", "DST-PORT", "PROCESS-NAME"];
const placeholders: Record<string, string> = { "DOMAIN-SUFFIX": "example.com", DOMAIN: "www.example.com", "DOMAIN-KEYWORD": "example", "IP-CIDR": "10.0.0.0/8",
  GEOIP: "CN", "DST-PORT": "443", "PROCESS-NAME": "Telegram" };
const resolvable = (rule: Rule) => rule.kind === "IP-CIDR" || rule.kind === "GEOIP" || (rule.kind === "RULE-SET" && rule.behavior === "ipcidr");

function Columns(props: { children: JSX.Element }) {
  const wide = signal(true);
  return <Scroll class="flex-1">
    <View class={wide() ? "flex-row items-start" : ""} onLayout={({ bounds }) => wide.set(bounds.size.width >= 720)}
      style={{ gap: os === "windows" ? 24 : 20, paddingHorizontal: os === "windows" ? 32 : 20, paddingTop: os === "windows" ? 8 : 14, paddingBottom: 28 }}>
      {props.children}
    </View>
  </Scroll>;
}

const column = "flex-1 min-w-0";
const targetNote = (id: string) => {
  const use = groupUse(id);
  const latency = use.latency === undefined ? "" : use.latency === null ? zh.timeout : `${use.latency} ms`;
  return [use.detail === id ? "" : use.detail, latency].filter(Boolean).join(" · ") || undefined;
};

/** A rule's details or a new rule, over the whole page: what it matches beside where it goes. */
export function RulePane(props: { page: RulesPage; back: Crumb }) {
  const page = props.page;
  const store = page.store;
  const request = () => page.rule();
  const fresh = () => request()?.index === null;
  const index = () => request()?.index ?? 0;
  const draft = signal<Rule>({ kind: "DOMAIN-SUFFIX", value: "", target: "DIRECT" });
  const tried = signal(false);
  effect(() => {
    const next = request();
    if (!next) return;
    untracked(() => {
      tried.set(false);
      draft.set({ kind: "DOMAIN-SUFFIX", value: "", target: store.plan().groups[0]?.name ?? "DIRECT", ...next.prefill } as Rule);
    });
  });
  const rule = () => fresh() ? draft() : store.plan().rules[index()] ?? draft();
  const match = () => rule().kind === "MATCH";
  const fault = () => fresh() && tried() ? ruleProblem(draft()) : "";
  const set = (patch: Partial<Rule>) => draft.update(item => ({ ...item, ...patch }));
  const close = () => page.rule.set(null);
  function route(target: string) {
    if (fresh()) set({ target });
    else page.routeRule(index(), target);
  }
  function save() {
    tried.set(true);
    if (ruleFault(draft())) return;
    const next: Rule = { ...draft(), value: draft().value.trim() };
    if (!resolvable(next)) delete next.noResolve;
    store.addRule(next, !!request()?.first);
    close();
  }
  const chooseKind = (kind: string) => set({ kind, value: kind === "RULE-SET" ? sets[0] : draft().kind === "RULE-SET" ? "" : draft().value,
    behavior: kind === "RULE-SET" ? templateRules.find(item => item.value === sets[0])?.behavior : undefined, noResolve: undefined });
  const more = (): MenuItem[] => [
    { label: t.copyRule, onSelect: () => { page.duplicateRule(index()); close(); } },
    { type: "separator" },
    { label: t.deleteRule, destructive: true, onSelect: () => { const at = index(); close(); page.deleteRule(at); } },
  ];
  return <Page id="rule-pane" title={fresh() ? t.addRule : ruleName(rule())} subtitle={fresh() ? undefined : match() ? ruleSummary(rule()) : t.at(index() + 1)}
    parents={[props.back]} width="full" fixed
    actions={<If when={fresh()} else={<If when={!match()}><MenuButton iconOnly id="rule-more" label={t.more(ruleName(rule()))} items={more} /></If>}>
      <Button id="rule-cancel" label={t.cancel} onPress={close} />
      <Button id="save-rule" variant="primary" label={t.save} onPress={save} />
    </If>}>
    <Columns>
      <View class={column}>
        <Section title={t.match} list>
          <If when={!match()} else={<Row title={ruleName(rule())} subtitle={t.lastNote} />}>
            <If when={fresh()} else={<>
              <Row id="rule-kind" title={t.kind} value={kindText(rule().kind)} />
              <Row id="rule-content" title={rule().kind === "RULE-SET" ? t.source : t.content} value={rule().kind === "RULE-SET" ? ruleName(rule()) : rule().value} />
              <If when={rule().noResolve}><Row title={t.noResolve} subtitle={t.noResolveNote} /></If>
            </>}>
              <SelectRow id="rule-kind" title={t.kind} value={draft().kind} options={kinds.map(kind => ({ value: kind, label: kindText(kind) }))} onChange={chooseKind} />
              <If when={draft().kind === "RULE-SET"} else={
                <FieldRow id="rule-value" title={t.content} value={draft().value} placeholder={placeholders[draft().kind]} width={220}
                  invalid={!!fault()} error={fault() || undefined} onChange={value => set({ value })} onSubmit={save} />
              }>
                <SelectRow id="rule-set" title={t.source} value={draft().value} options={sets.map(id => ({ value: id, label: ruleName({ kind: "RULE-SET", value: id, target: "" }) }))}
                  onChange={id => set({ value: id, behavior: templateRules.find(item => item.value === id)?.behavior })} />
              </If>
              <If when={resolvable(draft())}>
                <SwitchRow id="rule-no-resolve" title={t.noResolve} subtitle={t.noResolveNote} checked={!!draft().noResolve}
                  onChange={on => set({ noResolve: on || undefined })} />
              </If>
            </If>
          </If>
        </Section>
      </View>
      <View class={column}>
        <Section title={t.route} list>
          <RadioList id="rule-targets" label={t.route} value={rule().target} onChange={route}
            options={ruleTargets(page).map(id => ({ value: id, label: targetName(id), note: targetNote(id) }))} />
        </Section>
      </View>
    </Columns>
  </Page>;
}

/** A group's details over the whole page: its members as the node panel lists them, chosen in place, and
 * its settings a press away. A group the kernel doesn't run yet shows as the plan describes it. */
export function GroupPane(props: { page: RulesPage; home: HomeState; skin: Skin; back: Crumb }) {
  const page = props.page;
  const store = page.store;
  const home = props.home;
  const name = () => page.groupShown() ?? "";
  const used = () => store.plan().rules.filter(rule => rule.target === name()).length;
  const live = (group: string) => home.groups().find(item => item.name === group);
  const picks = signal<Record<string, { now: string; follow: string | null }>>({});
  function planned(group: string, depth = 0): LiveGroup | undefined {
    const found = store.plan().groups.find(item => item.name === group);
    if (!found) return undefined;
    const pool = home.nodes();
    const picked = picks()[group];
    const first = found.type !== "select" ? fastest(pool)?.name : found.key === "Proxy" || !found.options[0] ? home.node().name : found.options[0];
    const now = picked?.now ?? first ?? "";
    const node = pool.find(item => item.name === now) ?? (depth < 4 ? planned(now, depth + 1)?.node : null) ?? null;
    const regions = new Map<string, LiveRegion>();
    if (found.nodes) for (const item of pool) {
      const row: LiveRegion = regions.get(item.region.code) ?? { region: item.region, nodes: [], via: null, own: true };
      row.nodes.push(item);
      regions.set(item.region.code, row);
    }
    return { name: group, kind: groupKinds[found.type] ?? found.type, now, selectable: found.type === "select", regions: [...regions.values()],
      others: found.options, node, follow: picked?.follow ?? null };
  }
  const member = (group: string) => live(group) ?? planned(group);
  const shown = computed(() => member(name()));
  const fail = (error: unknown) => page.feedback.show({ message: errorText(error), error: true });
  function pick(next: { now: string; follow: string | null }, call: (group: LiveGroup) => Promise<void>) {
    const group = shown();
    if (!group?.selectable) return;
    if (live(group.name)) void call(group).catch(fail);
    else picks.update(all => ({ ...all, [group.name]: next }));
  }
  const choose = (proxy: string) => {
    if (shown()?.now !== proxy || shown()?.follow != null) pick({ now: proxy, follow: null }, group => home.selectIn(group.name, proxy));
  };
  const chooseRegion = (row: LiveRegion) => {
    if (!home.regionChosenIn(shown()!, row)) pick({ now: fastest(row.nodes)?.name ?? "", follow: row.region.code }, group => home.chooseRegionIn(group, row));
  };
  const chooseLone = (row: LiveRegion) => {
    if (!home.loneChosenIn(shown()!, row)) pick({ now: row.nodes[0].name, follow: null }, group => home.chooseLoneIn(group, row));
  };
  return <Page id="group-pane" title={groupName(name())} subtitle={t.groupLineUsed(groupUse(name()).detail, used())} parents={[props.back]} width="form"
    actions={<Button id="group-edit" icon="pencil" label={t.editGroup} onPress={() => page.group.set({ name: name() })} />}
    footer={<Notice state={page.feedback} undo={say(common.undo)} dismiss={say(common.dismiss)} />}>
    <If when={shown()}>{group =>
      <GroupDetail skin={props.skin} home={home} group={group()} member={member} label={id => nodeLabel(groupName(id))}
        choose={choose} chooseRegion={chooseRegion} chooseLone={chooseLone} />
    }</If>
  </Page>;
}

const fastest = (pool: Node[]) => [...pool].sort((a, b) => (a.latency ?? Infinity) - (b.latency ?? Infinity))[0];
