import { platform, signal, token, untracked, View } from "nsh";
import { Glyph } from "../../ui/Controls";
import { feel } from "../../ui/feel";
import { BarAction, CardRow, Cell, type Choice, CollapsingPage, ConfirmSheet, FieldCell, glyphs, Group, IconTile, Latency, Toggle } from "../../ui/Mobile";
import { groupName, ruleName } from "../fixtures/rules";
import { templateRules } from "../fixtures/template.generated";
import { kindLook, kindText, ruleSummary, type TileLook } from "../ruleLook";
import { ruleFault } from "../ruleMatch";
import { outbounds, planStore, type Group as PlanGroup, type Rule } from "../state/plans";
import { bilingual } from "../strings/feedback";
import { networkStore } from "../state/networks";
import { zh } from "../zh";
import { targetLabel } from "./Networks";
import { groupIcon, groupUse, removeRule } from "./Rules";

const t = bilingual({
  zh: {
    rule: "规则详情", newRule: "新建规则", group: "策略组", newGroup: "新建策略组", done: "完成", save: "保存",
    match: "匹配", kind: "类型", content: "匹配内容", source: "来源", target: "去往", at: (at: number) => `第 ${at} 条`,
    noResolve: "不解析域名", noResolveNote: "按连接时的 IP 匹配，不为域名查询 DNS",
    removeRule: "删除规则", removeGroup: "删除策略组", removeGroupTitle: (name: string) => `删除「${name}」？`,
    removeNote: "删除后无法撤销。", remove: "删除", cancel: "取消",
    name: "名称", groupKind: "类型", members: "成员", choose: "选择成员", allNodes: "包含所有节点", count: (n: number) => `${n} 项`,
    membersNote: "按顺序显示，第一项是默认选择。包含所有节点时，订阅里的节点排在这些成员之后。",
    inUse: (n: number) => `有 ${n} 条规则或策略组在用它，先改掉它们才能删除。`, nameTaken: "已有同名的策略组", nameEmpty: "请填写名称",
    faults: { empty: "请填写内容", comma: "不能含有逗号或空格", domain: "填写域名，比如 example.com", cidr: "填写地址段，比如 10.0.0.0/8 或 2001:db8::/32",
      country: "填写两个字母的代码，比如 CN 或 JP", port: "填写 1–65535 之间的端口，或 8000-8100 这样的范围" } as Record<string, string>,
    groupKinds: { select: "手动选择", "url-test": "自动测速", fallback: "故障转移", "load-balance": "负载均衡" } as Record<string, string>,
    groupKindNotes: { select: "在节点页里手动选", "url-test": "定时测速，用延迟最低的", fallback: "按顺序用第一个可用的", "load-balance": "把连接分到多个成员" } as Record<string, string>,
  },
  en: {
    rule: "Rule Details", newRule: "New Rule", group: "Group", newGroup: "New Group", done: "Done", save: "Save",
    match: "Match", kind: "Type", content: "Value", source: "Source", target: "Route", at: (at: number) => `Rule ${at}`,
    noResolve: "No DNS Lookup", noResolveNote: "Matches the connection’s IP without looking the domain up",
    removeRule: "Delete Rule", removeGroup: "Delete Group", removeGroupTitle: (name: string) => `Delete “${name}”?`,
    removeNote: "This can't be undone.", remove: "Delete", cancel: "Cancel",
    name: "Name", groupKind: "Type", members: "Members", choose: "Choose Members", allNodes: "Include All Nodes", count: (n: number) => n === 1 ? "1 item" : `${n} items`,
    membersNote: "Shown in order; the first is the default. With all nodes included, the subscription's nodes follow these members.",
    inUse: (n: number) => `${n} rules or groups use it. Change them before deleting it.`, nameTaken: "A group has this name", nameEmpty: "Enter a name",
    faults: { empty: "Enter a value", comma: "No commas or spaces", domain: "Enter a domain, like example.com", cidr: "Enter a range, like 10.0.0.0/8 or 2001:db8::/32",
      country: "Enter a two-letter code, like CN or JP", port: "Enter a port from 1 to 65535, or a range like 8000-8100" } as Record<string, string>,
    groupKinds: { select: "Manual", "url-test": "Fastest", fallback: "Fallback", "load-balance": "Load Balance" } as Record<string, string>,
    groupKindNotes: { select: "Chosen by hand on the node page", "url-test": "Tested regularly; the lowest latency wins", fallback: "The first one that works, in order", "load-balance": "Spreads connections over the members" } as Record<string, string>,
  },
});

const placeholders: Record<string, string> = { "DOMAIN-SUFFIX": "example.com", DOMAIN: "www.example.com", "DOMAIN-KEYWORD": "example", "IP-CIDR": "10.0.0.0/8", GEOIP: "CN", "DST-PORT": "443", "PROCESS-NAME": "app" };
const kinds = ["DOMAIN-SUFFIX", "DOMAIN", "DOMAIN-KEYWORD", "RULE-SET", "IP-CIDR", "GEOIP", "DST-PORT", "PROCESS-NAME"]
  .filter(kind => kind !== "PROCESS-NAME" || !["ios", "android"].includes(platform.os));
const sets = [...new Set(templateRules.filter(rule => rule.kind === "RULE-SET").map(rule => rule.value))];
const android = platform.os === "android";

export interface EditorProps { back: () => void; bottom: number; choose: (request: Choice) => void }

const tileOf = (look: TileLook) => <IconTile path={look.path} tint={token(look.tint)} />;

/** A rule's details, or a new rule: what it matches, where it goes, and deleting it. */
export function RulePage(props: EditorProps & { index: number | null; prefill?: Partial<Rule> | null }) {
  const store = planStore;
  const index = props.index;
  const fresh = index === null;
  const draft = signal<Rule>({ kind: "DOMAIN-SUFFIX", value: "", target: untracked(() => store.plan().groups[0]?.name ?? "DIRECT"), ...props.prefill });
  const rule = () => fresh ? draft() : store.plan().rules[index!] ?? draft();
  const match = () => rule().kind === "MATCH";
  const readOnly = () => store.readOnly();
  const tried = signal(false);
  const fault = () => fresh && tried() ? ruleFault(draft()) : "";
  const targets = () => [...store.plan().groups.map(group => group.name), ...networkStore.targets(), ...outbounds];
  const set = (patch: Partial<Rule>) => draft.update(item => ({ ...item, ...patch }));
  function route(target: string) {
    if (readOnly() || target === rule().target) return;
    feel.select();
    if (fresh) set({ target });
    else store.updateRule(index!, { ...rule(), target });
  }
  function save() {
    tried.set(true);
    if (ruleFault(draft())) return;
    store.addRule({ ...draft(), value: draft().value.trim() }, !!props.prefill);
    props.back();
  }
  const chooseKind = () => props.choose({
    title: t.kind, value: () => draft().kind, options: kinds.map(id => ({ id, label: kindText(id) })),
    choose: id => set({ kind: id, value: id === "RULE-SET" ? sets[0] : draft().kind === "RULE-SET" ? "" : draft().value,
      behavior: id === "RULE-SET" ? templateRules.find(item => item.value === sets[0])?.behavior : undefined, noResolve: undefined }),
  });
  const chooseSet = () => props.choose({
    title: t.source, value: () => draft().value, options: sets.map(id => ({ id, label: ruleName({ kind: "RULE-SET", value: id, target: "" }) })),
    choose: id => set({ value: id, behavior: templateRules.find(item => item.value === id)?.behavior }),
  });
  return <View class="flex-1 bg-background">
    <CollapsingPage title={fresh ? t.newRule : t.rule} back={props.back} bottom={props.bottom}
      actions={fresh ? <BarAction testID="save-rule" label={t.save} onPress={save} /> : undefined}>
      <If when={!fresh}>
        <Group class="mb-5">
          <Cell tile={tileOf(kindLook(rule()))} title={ruleName(rule())} note={match() ? ruleSummary(rule()) : t.at(index! + 1)} />
        </Group>
      </If>
      <If when={!match()}>
        <Group title={t.match} note={fault() ? t.faults[fault()] : undefined}>
          <Cell testID="rule-kind" tile={tileOf(kindLook(rule()))} title={t.kind} value={kindText(rule().kind)} field={fresh}
            onPress={fresh ? chooseKind : undefined} chevron={fresh} />
          <If when={rule().kind === "RULE-SET"} else={
            <If when={fresh} else={<Cell tile={tileOf({ path: glyphs.search, tint: "tile-blue" })} title={t.content} value={rule().value} divider />}>
              <FieldCell label={t.content} value={draft().value} placeholder={placeholders[draft().kind]} mono divider
                keyboardType={draft().kind === "DST-PORT" ? "number-pad" : "url"} onChange={value => set({ value })} onCommit={() => undefined} />
            </If>
          }>
            <Cell tile={tileOf({ path: glyphs.link, tint: "tile-blue" })} title={t.source} value={ruleName(rule())} field={fresh} divider
              onPress={fresh ? chooseSet : undefined} chevron={fresh} />
          </If>
          <If when={!fresh && rule().noResolve}>
            <Cell tile={tileOf({ path: glyphs.globe, tint: "tile-gray" })} title={t.noResolve} note={t.noResolveNote} divider />
          </If>
        </Group>
      </If>
      <Group title={t.target}>
        <Each of={targets()} key={id => id}>{(id, at) => {
          const use = () => groupUse(id());
          return <CardRow flat check title={targetLabel(id())} detail={use().detail === id() ? undefined : use().detail} divider={at() > 0} chosen={rule().target === id()}
            disabled={readOnly()} onPress={() => route(id())}
            leading={<Glyph path={groupIcon(id(), use().kind)} size={22} weight={1.5} color={token("muted-foreground")} />}
            trailing={use().latency !== undefined ? <Latency value={use().latency} timeout={zh.timeout} size={15} /> : undefined} />;
        }}</Each>
      </Group>
      <If when={!fresh && !match() && !readOnly()}>
        <Group>
          <Cell testID="delete-rule" title={t.removeRule} destructive tile={<IconTile path={glyphs.trash} tint={token("tile-red")} />}
            onPress={() => { removeRule(index!); props.back(); }} />
        </Group>
      </If>
    </CollapsingPage>
  </View>;
}

export function GroupPage(props: EditorProps & { name: string | null }) {
  const store = planStore;
  const existing = props.name === null ? null : store.plan().groups.find(group => group.name === props.name) ?? null;
  const draft = signal<PlanGroup>(existing ? { ...existing, options: [...existing.options] } : { name: "", key: "", type: "select", options: [store.plan().groups[0]?.name ?? "DIRECT", "DIRECT"], nodes: true });
  const remove = signal(false);
  const uses = () => existing ? store.uses(existing.name) : 0;
  const problem = () => {
    const name = draft().name.trim();
    if (!name) return t.nameEmpty;
    if (name !== existing?.name && store.plan().groups.some(group => group.name === name)) return t.nameTaken;
    return "";
  };
  const candidates = () => [...store.plan().groups.map(group => group.name).filter(name => name !== existing?.name), ...outbounds];
  function save() {
    if (problem()) return;
    const group = { ...draft(), name: draft().name.trim(), key: existing?.key ?? draft().name.trim() };
    if (existing) store.updateGroup(existing.name, group);
    else store.addGroup(group);
    props.back();
  }
  const set = (patch: Partial<PlanGroup>) => draft.update(group => ({ ...group, ...patch }));
  return <View class="flex-1 bg-background">
    <CollapsingPage title={existing ? groupName(existing.name) : t.newGroup} back={props.back} bottom={props.bottom} actions={<BarAction label={t.done} onPress={save} dimmed={!!problem()} />}>
      <Group note={draft().name.trim() ? (problem() || undefined) : undefined}>
        <FieldCell label={t.name} value={draft().name} placeholder={t.newGroup} onChange={value => set({ name: value })} />
        <Cell title={t.groupKind} value={t.groupKinds[draft().type] ?? draft().type} chevron field divider onPress={() => props.choose({
          title: t.groupKind, value: () => draft().type, note: () => t.groupKindNotes[draft().type] ?? "",
          options: Object.keys(t.groupKinds).map(id => ({ id, label: t.groupKinds[id] })),
          choose: id => set({ type: id }),
        })} />
      </Group>
      <Group title={t.members} note={t.membersNote}>
        <Cell title={t.choose} value={t.count(draft().options.length)} chevron field onPress={() => props.choose({
          title: t.members, value: () => "", options: candidates().map(id => ({ id, label: groupName(id) })),
          selected: id => draft().options.includes(id),
          choose: id => set({ options: draft().options.includes(id) ? draft().options.filter(item => item !== id) : [...draft().options, id] }),
        })} />
        <Cell title={t.allNodes} divider trailing={<Toggle checked={draft().nodes} label={t.allNodes} onChange={value => set({ nodes: value })} />} />
      </Group>
      <If when={existing}>
        <Group note={uses() ? t.inUse(uses()) : undefined}>
          <Cell title={t.removeGroup} destructive disabled={uses() > 0} onPress={() => remove.set(true)} />
        </Group>
      </If>
    </CollapsingPage>
    <ConfirmSheet open={remove()} title={t.removeGroupTitle(existing ? groupName(existing.name) : "")} message={t.removeNote} icon={glyphs.trash} destructive
      confirm={t.remove} cancel={t.cancel} onClose={() => remove.set(false)}
      onConfirm={() => { remove.set(false); if (existing) store.removeGroup(existing.name); props.back(); }} />
  </View>;
}
