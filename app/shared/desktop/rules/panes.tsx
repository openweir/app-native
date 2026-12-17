import { effect, Scroll, signal, untracked, View, type JSX } from "nsh";
import type { MenuItem } from "nsh/desktop";
import { Button, FieldRow, Icon, Label, MenuButton, Page, RadioList, Row, Section, SelectRow, SwitchRow, os, type Crumb } from "../../../ui/Desktop";
import { nodes as sampleNodes, type Node } from "../../fixtures/home";
import { groupName, ruleName, templateRules } from "../../fixtures/rules";
import { nodeLabel } from "../../home/label";
import { groupUse, kindText, routingHome, ruleSummary } from "../../ruleLook";
import { ruleFault } from "../../ruleMatch";
import type { Rule } from "../../state/plans";
import { zh } from "../../zh";
import { ruleProblem, targetName } from "./dialogs";
import { ruleTargets } from "./RulesView";
import type { RulesPage } from "./state";
import { t } from "./strings";

const sets = [...new Set(templateRules.filter(rule => rule.kind === "RULE-SET").map(rule => rule.value))];
const kinds = ["DOMAIN-SUFFIX", "DOMAIN", "DOMAIN-KEYWORD", "RULE-SET", "IP-CIDR", "GEOIP", "DST-PORT", "PROCESS-NAME"];
const placeholders: Record<string, string> = { "DOMAIN-SUFFIX": "example.com", DOMAIN: "www.example.com", "DOMAIN-KEYWORD": "example", "IP-CIDR": "10.0.0.0/8",
  GEOIP: "CN", "DST-PORT": "443", "PROCESS-NAME": "Telegram" };
const resolvable = (rule: Rule) => rule.kind === "IP-CIDR" || rule.kind === "GEOIP" || (rule.kind === "RULE-SET" && rule.behavior === "ipcidr");

/** A latency in the colors the node panel uses for it. */
function Delay(props: { value: number | null | undefined }) {
  const tone = () => props.value === null || (props.value ?? 0) > 300 ? "destructive" : (props.value ?? 0) >= 100 ? "warning" : "success";
  return <If when={props.value !== undefined}><Label size="small" tone={tone()}>{props.value === null ? zh.timeout : `${props.value} ms`}</Label></If>;
}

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
  const locked = () => page.readOnly();
  const fault = () => fresh() && tried() ? ruleProblem(draft()) : "";
  const set = (patch: Partial<Rule>) => draft.update(item => ({ ...item, ...patch }));
  const close = () => page.rule.set(null);
  function route(target: string) {
    if (locked()) return;
    if (fresh()) set({ target });
    else page.routeRule(index(), target);
  }
  function save() {
    tried.set(true);
    if (ruleFault(draft())) return;
    const next: Rule = { ...draft(), value: draft().value.trim() };
    if (!resolvable(next)) delete next.noResolve;
    store.addRule(next, !!request()?.prefill);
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
    actions={<If when={fresh()} else={<If when={!match() && !locked()}><MenuButton iconOnly id="rule-more" label={t.more(ruleName(rule()))} items={more} /></If>}>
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
          <RadioList id="rule-targets" label={t.route} value={rule().target} disabled={locked()} onChange={route}
            options={ruleTargets(page).map(id => ({ value: id, label: targetName(id), note: targetNote(id) }))} />
        </Section>
      </View>
    </Columns>
  </Page>;
}

/** A group's details over the whole page: its members, as the node panel lists them, beside its settings. */
export function GroupPane(props: { page: RulesPage; back: Crumb }) {
  const page = props.page;
  const store = page.store;
  const name = () => page.groupShown() ?? "";
  const group = () => store.plan().groups.find(item => item.name === name());
  const live = () => routingHome()?.groups().find(item => item.name === name());
  const used = () => store.plan().rules.filter(rule => rule.target === name()).length;
  const open = signal<Record<string, boolean>>({});
  const picked = signal<string | null>(null);
  const nodes = (): Node[] => routingHome()?.nodes() ?? sampleNodes;
  const others = (): string[] => live()?.others ?? group()?.options ?? [];
  const regions = () => {
    const current = live();
    if (current) return current.regions.map(row => ({ code: row.region.code, name: row.region.name, nodes: row.nodes }));
    if (!group()?.nodes) return [];
    const rows = new Map<string, { code: string; name: string; nodes: Node[] }>();
    for (const node of nodes()) {
      const row = rows.get(node.region.code) ?? { code: node.region.code, name: node.region.name, nodes: [] };
      row.nodes.push(node);
      rows.set(node.region.code, row);
    }
    return [...rows.values()];
  };
  const fastest = () => [...nodes()].sort((a, b) => (a.latency ?? Infinity) - (b.latency ?? Infinity))[0]?.name;
  const chosen = () => live()?.now ?? picked() ?? (group()?.type === "select" ? others()[0] : fastest());
  function choose(member: string) {
    const current = live();
    if (current) {
      if (current.selectable && current.now !== member) void routingHome()!.selectIn(current.name, member).catch(() => {});
      return;
    }
    if (group()?.type === "select") picked.set(member);
  }
  const showRules = () => { page.query.set(groupName(name())); page.setTab("rules"); page.groupShown.set(null); };
  const edit = () => page.group.set({ name: name() });
  const more = (): MenuItem[] => [
    { label: t.edit, disabled: page.readOnly(), onSelect: edit },
    { type: "separator" },
    { label: store.uses(name()) ? t.deleteInUse(store.uses(name())) : t.deleteGroup, destructive: true, disabled: page.readOnly() || store.uses(name()) > 0,
      onSelect: () => { const gone = name(); page.groupShown.set(null); page.deleteGroup(gone); } },
  ];
  const membersLine = () => {
    const shown = group();
    if (!shown) return "";
    const names = shown.options.map(groupName);
    const list = names.length > 3 ? t.andMore(t.list(names.slice(0, 3)), names.length) : t.list(names);
    return shown.nodes ? (list ? t.list([list, t.nodes]) : t.nodes) : list;
  };
  const check = (on: boolean) => <View style={{ width: 16 }}><If when={on}><Icon name="check" size={14} tone="accent" /></If></View>;
  return <Page id="group-pane" title={groupName(name())} subtitle={t.groupLineUsed(groupUse(name()).detail, used())} parents={[props.back]} width="full" fixed
    actions={<MenuButton iconOnly id="group-more" label={t.groupMore(groupName(name()))} items={more} />}>
    <Columns>
      <View class={column}>
        <Section title={t.members} id="group-members" list>
          <Each of={others()} key={other => other}>{other => {
            const use = () => groupUse(other());
            return <Row id={`member-${other()}`} title={targetName(other())} subtitle={use().detail === other() ? undefined : use().detail}
              onPress={() => choose(other())}><Delay value={use().latency} />{check(chosen() === other())}</Row>;
          }}</Each>
          <Each of={regions()} key={row => row.code}>{row => <>
            <Row id={`region-${row().code}`} title={row().name} subtitle={t.nodeCount(row().nodes.length)}
              onPress={() => open.update(all => ({ ...all, [row().code]: !all[row().code] }))}>
              <Icon name={open()[row().code] ? "chevronDown" : "chevronRight"} size={13} tone="muted" />
            </Row>
            <If when={open()[row().code]}>
              <Each of={row().nodes} key={node => node.name}>{node =>
                <Row id={`node-${node().name}`} nested title={nodeLabel(node().name)} subtitle={node().protocol}
                  onPress={() => choose(node().name)}><Delay value={node().latency} />{check(chosen() === node().name)}</Row>
              }</Each>
            </If>
          </>}</Each>
        </Section>
      </View>
      <View class={column}>
        <Section title={t.settings} id="group-settings" list>
          <Row id="group-kind" title={t.groupKind} value={t.groupKinds[group()?.type ?? "select"] ?? group()?.type} chevron disabled={page.readOnly()} onPress={edit} />
          <Row id="group-members-edit" title={t.groupMembers} value={membersLine()} chevron disabled={page.readOnly()} onPress={edit} />
          <Row id="group-used" title={t.usedBy} value={t.usedCount(used())} chevron onPress={showRules} />
        </Section>
      </View>
    </Columns>
  </Page>;
}
