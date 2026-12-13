import { effect, signal, Text, token, View } from "nsh";
import { Button, Input } from "nsh/base";
import { Glyph } from "../../ui/Controls";
import { Cell, type Choice, ConfirmSheet, FieldCell, FormSheet, glyphs, Group } from "../../ui/Mobile";
import {
  baseGroups, groupDefault, groupName, matchHost, ruleDetail, ruleName, subscriptionGroups, subscriptionRuleCount, subscriptionRules, templateVersion,
} from "../fixtures/rules";
import type { Rule } from "../state/plans";
import { planStore, SUBSCRIPTION } from "../state/plans";
import { bilingual } from "../strings/feedback";

// The parts of 路由 that route (the iOS 规则 board): what routes the traffic is chosen at the top: the
// subscription's own rules (read-only) or one of 我的方案's plans (D24, D28): the default plan, a
// copy of the bundled routing template that can go back to it, and plans the user makes. A plan's
// rules match top to bottom with a host to test against; its rules and policy groups open in
// editors (PlanEditor), and a long press moves or deletes a rule.

const t = bilingual({
  zh: {
    title: "分流", routing: "分流", plan: "方案", subscription: "订阅自带", mine: "我的方案", defaultPlan: "默认", rules: "规则", groups: "策略组",
    search: "搜索规则，或输入网址测试分流", hit: (host: string) => `${host} 会命中`, goes: (target: string) => `去往 ${target}`,
    order: "规则从上到下匹配，命中第一条就停止。点规则可以修改、移动或删除。",
    builtin: (date: string) => `内置模板 ${date}`, edited: "已修改", custom: (rules: number) => `${rules} 条规则`, readOnly: "只读",
    base: "基础", services: "服务", groupsNote: "每组默认用第一项；在首页的节点页里切换。",
    using: "使用订阅「Clash 配置」自带的规则 · 只读", groupCount: (count: number) => `策略组 · ${count} 个`,
    ruleCount: (count: number) => `规则 · ${count} 条`, more: (count: number) => `还有 ${count} 条`, members: (count: number) => `${count} 个成员`,
    add: "添加", newRule: "新建规则", newGroup: "新建策略组", newPlan: "新建方案…", duplicate: "复制方案…", rename: "重命名…",
    reset: "恢复默认", remove: "删除方案", edit: "编辑", up: "上移", down: "下移", top: "移到最前", removeRule: "删除",
    planName: "方案名称", namePlaceholder: "比如：工作、出差", newTitle: "新建方案", duplicateTitle: "复制方案", renameTitle: "重命名方案",
    newNote: "新方案从内置路由模板开始。", resetTitle: "恢复默认方案？", resetNote: "默认方案会回到内置路由模板，你做的修改会丢失。",
    removeTitle: (name: string) => `删除「${name}」？`, removeNote: "删除后改用默认方案。", cancel: "取消", copyName: (name: string) => `${name} 副本`,
  },
  en: {
    title: "Rules", routing: "Rules", plan: "Plan", subscription: "Subscription's Rules", mine: "My Plans", defaultPlan: "Default", rules: "Rules", groups: "Groups",
    search: "Search rules, or enter a website to test", hit: (host: string) => `${host} matches`, goes: (target: string) => `Goes to ${target}`,
    order: "Rules match from the top; the first one that matches wins. Tap a rule to change, move or delete it.",
    builtin: (date: string) => `Built-in template ${date}`, edited: "Edited", custom: (rules: number) => `${rules} rules`, readOnly: "Read only",
    base: "Base", services: "Services", groupsNote: "Each group uses its first choice; switch it on the home screen's node page.",
    using: "Using the rules that come with “Clash 配置” · read only", groupCount: (count: number) => `Groups · ${count}`,
    ruleCount: (count: number) => `Rules · ${count}`, more: (count: number) => `${count} more`, members: (count: number) => `${count} members`,
    add: "Add", newRule: "New Rule", newGroup: "New Group", newPlan: "New Plan…", duplicate: "Duplicate Plan…", rename: "Rename…",
    reset: "Restore Default", remove: "Delete Plan", edit: "Edit", up: "Move Up", down: "Move Down", top: "Move to Top", removeRule: "Delete",
    planName: "Plan Name", namePlaceholder: "For example, Work or Travel", newTitle: "New Plan", duplicateTitle: "Duplicate Plan", renameTitle: "Rename Plan",
    newNote: "A new plan starts from the built-in routing template.", resetTitle: "Restore the Default Plan?", resetNote: "The default plan goes back to the built-in routing template and your changes are lost.",
    removeTitle: (name: string) => `Delete “${name}”?`, removeNote: "The default plan is used instead.", cancel: "Cancel", copyName: (name: string) => `${name} Copy`,
  },
});

/** The words 路由 shares with these parts (segment labels, + labels). */
export const routingText = t;

/** 方案: what routes the traffic, chosen on a list page (默认 first, the user's plans, then the
 * subscription's own rules), with the plan actions as rows there and their sheets here. */
export function PlanRow(props: { choose: (request: Choice) => void }) {
  const store = planStore;
  const naming = signal<"new" | "duplicate" | "rename" | null>(null);
  const confirming = signal<"reset" | "remove" | null>(null);
  const subscription = () => store.usingSubscription();
  const planName = () => store.plan().builtin ? t.defaultPlan : store.plan().name;
  function chooseRouting() {
    props.choose({
      title: t.plan, value: () => store.current(),
      options: () => [
        ...store.plans().map(plan => ({ id: plan.id, label: plan.builtin ? t.defaultPlan : plan.name,
          note: plan.builtin ? (store.modified() ? t.edited : t.builtin(templateVersion.generated.slice(5, 10))) : t.custom(plan.rules.length) })),
        { id: SUBSCRIPTION, label: t.subscription, note: t.readOnly },
      ],
      choose: id => store.use(id),
      actions: () => [
        { label: t.newPlan, onPress: () => naming.set("new") },
        ...(subscription() ? [] : [{ label: t.duplicate, onPress: () => naming.set("duplicate") }]),
        ...(!subscription() && !store.plan().builtin ? [{ label: t.rename, onPress: () => naming.set("rename") }] : []),
        ...(!subscription() && store.plan().builtin && store.modified() ? [{ label: t.reset, onPress: () => confirming.set("reset") }] : []),
        ...(!subscription() && !store.plan().builtin ? [{ label: t.remove, destructive: true, onPress: () => confirming.set("remove") }] : []),
      ],
    });
  }
  return <>
    <Group class="mb-4">
      <Cell title={t.plan} value={subscription() ? t.subscription : planName()} chevron onPress={chooseRouting} />
    </Group>
    <PlanNameSheet mode={naming()} close={() => naming.set(null)} />
    <ConfirmSheet open={confirming() === "reset"} title={t.resetTitle} message={t.resetNote} icon={glyphs.refresh} destructive
      confirm={t.reset} cancel={t.cancel} onClose={() => confirming.set(null)} onConfirm={() => { confirming.set(null); store.reset(); }} />
    <ConfirmSheet open={confirming() === "remove"} title={t.removeTitle(planName())} message={t.removeNote} icon={glyphs.trash} destructive
      confirm={t.remove} cancel={t.cancel} onClose={() => confirming.set(null)} onConfirm={() => { confirming.set(null); store.removePlan(); }} />
  </>;
}

/** The plan's rules, top to bottom, with one field that searches them or tests a website. */
export function RulesSection(props: { openRule: (index: number) => void }) {
  const store = planStore;
  const query = signal("");
  const rules = () => store.plan().rules;
  const host = () => {
    const value = query().trim().toLowerCase().replace(/^[a-z]+:\/\//, "").split(/[/?#]/)[0].replace(/:\d+$/, "");
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(value) ? value : "";
  };
  const result = () => host() ? matchHost(host(), rules()) : null;
  const shown = () => rules().map((rule, index) => ({ rule, index })).filter(({ rule }) => !!host() ||
    `${ruleName(rule)}${rule.value}${groupName(rule.target)}`.toLowerCase().includes(query().trim().toLowerCase()));
  return <If when={!store.usingSubscription()} else={
    <Group title={t.ruleCount(subscriptionRuleCount)} note={t.more(subscriptionRuleCount - subscriptionRules.length)}>
      <Each of={[...subscriptionRules]}>{(rule, index) =>
        <View class="flex-row items-center gap-3 px-4 min-h-11">
          <If when={index() > 0}><View class="absolute top-0 right-0 left-4 h-[0.5px] bg-separator" /></If>
          <Text class="flex-1 text-foreground text-[15px] font-mono line-clamp-1">{rule()[0]}</Text>
          <Text class="text-muted-foreground text-[15px]">{rule()[1]}</Text>
        </View>
      }</Each>
    </Group>
  }>
    <View class="mx-4 mb-5 h-9 rounded-full bg-field flex-row items-center pl-3 gap-2">
      <Glyph path={glyphs.search} size={17} weight={2.2} color={token("muted-foreground")} />
      <Input class="flex-1 h-9 text-foreground text-[17px]" accessibilityLabel={t.search} placeholder={t.search}
        keyboardType="url" autoCapitalize="none" value={query()} onChange={({ value }) => query.set(value)} />
    </View>
    <If when={result()}>
      <Group title={t.hit(host())}>
        <Cell title={ruleName(result()!)} value={t.goes(groupName(result()!.target))} chevron onPress={() => props.openRule(rules().indexOf(result()!))} />
      </Group>
    </If>
    <Group title={t.ruleCount(rules().length)} note={t.order}>
      <Each of={shown()}>{(item, index) => <RuleRow rule={item().rule} first={index() === 0} hit={result() === item().rule}
        onPress={() => props.openRule(item().index)} />}</Each>
    </Group>
  </If>;
}

/** The plan's policy groups: the template's base ones, then one per service or kind of traffic. */
export function GroupsSection(props: { openGroup: (name: string) => void }) {
  const store = planStore;
  const base = () => store.plan().groups.filter(group => baseGroups.includes(group.key));
  const services = () => store.plan().groups.filter(group => !baseGroups.includes(group.key));
  return <If when={!store.usingSubscription()} else={
    <Group title={t.groupCount(subscriptionGroups.length)}>
      <Each of={subscriptionGroups}>{(group, index) =>
        <Cell title={group().name} value={`${group().kind} · ${t.members(group().members)}`} divider={index() > 0} />
      }</Each>
    </Group>
  }>
    <Group title={t.base}>
      <Each of={base()}>{(group, index) => <Cell title={groupName(group().name)} value={groupDefault(group())} chevron divider={index() > 0}
        onPress={() => props.openGroup(group().name)} />}</Each>
    </Group>
    <Group title={t.services} note={t.groupsNote}>
      <Each of={services()}>{(group, index) => <Cell title={groupName(group().name)} value={groupDefault(group())} chevron divider={index() > 0}
        onPress={() => props.openGroup(group().name)} />}</Each>
    </Group>
  </If>;
}

function RuleRow(props: { rule: Rule; first: boolean; hit: boolean; onPress: () => void }) {
  return <Button accessibilityLabel={`${ruleName(props.rule)}，${groupName(props.rule.target)}`} onPress={props.onPress}
    class="flex-row items-center gap-3 px-4 py-2.5 min-h-11 active:bg-foreground/5" classList={{ "bg-chip-on": props.hit }}>
    <If when={!props.first}><View class="absolute top-0 right-0 left-4 h-[0.5px] bg-separator" /></If>
    <View class="flex-1 gap-0.5">
      <Text class="text-foreground text-[17px] line-clamp-1">{ruleName(props.rule)}</Text>
      <Text class="text-muted-foreground text-[13px] line-clamp-1">{ruleDetail(props.rule)}</Text>
    </View>
    <Text class="text-muted-foreground text-[15px] line-clamp-1 shrink-0 max-w-[45%]">{groupName(props.rule.target)}</Text>
  </Button>;
}

/** The name of a plan being made, copied or renamed. */
function PlanNameSheet(props: { mode: "new" | "duplicate" | "rename" | null; close: () => void }) {
  const store = planStore;
  const name = signal("");
  const title = () => props.mode === "duplicate" ? t.duplicateTitle : props.mode === "rename" ? t.renameTitle : t.newTitle;
  // Each opening starts from the plan's name (rename), a copy's name or nothing.
  effect(() => {
    if (props.mode === "rename") name.set(store.plan().name);
    else if (props.mode === "duplicate") name.set(t.copyName(store.plan().builtin ? t.defaultPlan : store.plan().name));
    else if (props.mode === "new") name.set("");
  });
  function confirm() {
    const value = name().trim();
    if (!value) return;
    if (props.mode === "new") store.newPlan(value);
    else if (props.mode === "duplicate") store.duplicate(value);
    else store.rename(value);
    props.close();
  }
  return <FormSheet open={props.mode !== null} title={title()} onClose={props.close} onConfirm={confirm} canConfirm={!!name().trim()}>
    <View class="px-4 pt-2">
      <Group class="mx-0" note={props.mode === "new" ? t.newNote : undefined}>
        <FieldCell label={t.planName} value={name()} placeholder={t.namePlaceholder} onChange={value => name.set(value)} />
      </Group>
    </View>
  </FormSheet>;
}
