import { signal, Text, token, untracked, View } from "nsh";
import type { JSX, TouchProps } from "nsh/types";
import { Button, Input } from "nsh/base";
import { Glyph } from "../../ui/Controls";
import { BarAction, Cell, type Choice, CollapsingPage, ConfirmSheet, createDragOrder, DragHandle, DragSlot, FieldCell, glyphs, Group, InfoButton, SwipeRow } from "../../ui/Mobile";
import {
  baseGroups, groupDefault, groupName, matchHost, ruleDetail, ruleName, subscriptionGroups, subscriptionRuleCount, subscriptionRules,
} from "../fixtures/rules";
import { business } from "../live";
import { liveGroups, liveRules, ownRulesState, rulesComputed } from "../state/kernelRules";
import type { Rule } from "../state/plans";
import { planStore, SUBSCRIPTION } from "../state/plans";
import { bilingual } from "../strings/feedback";
import { utf8Size } from "../traffic";

// The parts of 路由 that route (the iOS 规则 board): what routes the traffic is chosen at the top: the
// subscription's own rules (read-only) or one of 我的方案's plans (D24, D28): the default plan, a
// copy of the bundled routing template that can go back to it, and plans the user makes. A plan's
// rules match top to bottom with a host to test against; its rules and policy groups open in
// editors (PlanEditor), and a long press moves or deletes a rule.

const t = bilingual({
  zh: {
    title: "分流", routing: "分流", plan: "分流规则", planGroup: "分流方案", fromSubscription: "来自订阅", subscriptionTag: "订阅", file: { updated: "更新", size: "大小" }, inUse: "当前", use: "使用", plansHint: "点方案即改用它；点箭头展开它的规则，点 ⓘ 编辑。", own: (name: string) => `${name} 自带`, subscription: "订阅自带", mine: "我的方案", defaultPlan: "默认", rules: "规则", groups: "策略组",
    search: "搜索规则，或输入网址测试分流", hit: (host: string) => `${host} 会命中`, goes: (target: string) => `去往 ${target}`,
    order: "规则从上到下匹配，命中第一条就停止。按住前面的 ≡ 拖动可以调整顺序；点规则可以修改或删除。", grip: "拖动以调整顺序",
    builtin: (date: string) => `内置模板 ${date}`, checkTemplate: "检查模板更新", checking: "正在检查…", templateNote: "默认方案基于内置分流模板，新建方案也从它开始。", templateChecking: "正在检查分流模板的更新…", templateLatest: "分流模板已是最新。", templateUpdated: (date: string) => `分流模板已更新到 ${date}。`, templateFailed: "暂时无法检查，请稍后再试。", edited: "已修改", custom: (rules: number) => `${rules} 条规则`, readOnly: "只读",
    base: "基础", services: "服务", groupsNote: "每组默认用第一项；在首页的节点页里切换。",
    using: "使用订阅「Clash 配置」自带的规则 · 只读", groupCount: (count: number) => `策略组 · ${count} 个`,
    ruleCount: (count: number) => `规则 · ${count} 条`, more: (count: number) => `还有 ${count} 条`, members: (count: number) => `${count} 个成员`,
    ownStopped: "连接后列出", ownStoppedNote: "订阅自带的规则以运行中的内核为准，断开时不列出。", ownUnlisted: "这台设备暂时列不出", ownUnlistedNote: "连接后仍按订阅自带的规则分流。", noGroups: "这份配置没有策略组",
    noRules: "这份配置没有规则", computed: "按配置推算：这台设备的内核不报告规则。",
    add: "添加", newRule: "新建规则", newGroup: "新建策略组", newPlan: "新建方案…", duplicate: "复制方案…", rename: "重命名…",
    reset: "恢复默认", remove: "删除方案", edit: "编辑", up: "上移", down: "下移", top: "移到最前", removeRule: "删除",
    planName: "方案名称", save: "完成", namePlaceholder: "比如：工作、出差", newTitle: "新建方案", duplicateTitle: "复制方案", renameTitle: "重命名方案",
    newNote: "新方案从内置分流模板开始。", resetTitle: "恢复默认方案？", resetNote: "默认方案会回到内置分流模板，你做的修改会丢失。",
    removeTitle: (name: string) => `删除「${name}」？`, removeNote: "删除后改用默认方案。", cancel: "取消", copyName: (name: string) => `${name} 副本`,
  },
  en: {
    title: "Rules", routing: "Rules", plan: "Routing Rules", planGroup: "Routing Plans", fromSubscription: "From the subscription", subscriptionTag: "Subscription", file: { updated: "Updated", size: "Size" }, inUse: "Current", use: "Use", plansHint: "Tap a plan to use it, its arrow to see its rules, ⓘ to edit it.", own: (name: string) => `${name}’s Own`, subscription: "Subscription's Rules", mine: "My Plans", defaultPlan: "Default", rules: "Rules", groups: "Groups",
    search: "Search rules, or enter a website to test", hit: (host: string) => `${host} matches`, goes: (target: string) => `Goes to ${target}`,
    order: "Rules match from the top; the first one that matches wins. Drag the ≡ in front to reorder; tap a rule to change or delete it.", grip: "Drag to reorder",
    builtin: (date: string) => `Built-in template ${date}`, checkTemplate: "Check for Template Update", checking: "Checking…", templateNote: "The default plan follows the built-in routing template; new plans start from it too.", templateChecking: "Checking for a newer routing template…", templateLatest: "The routing template is up to date.", templateUpdated: (date: string) => `The routing template was updated to ${date}.`, templateFailed: "Couldn’t check right now. Try again later.", edited: "Edited", custom: (rules: number) => `${rules} rules`, readOnly: "Read only",
    base: "Base", services: "Services", groupsNote: "Each group uses its first choice; switch it on the home screen's node page.",
    using: "Using the rules that come with “Clash 配置” · read only", groupCount: (count: number) => `Groups · ${count}`,
    ruleCount: (count: number) => `Rules · ${count}`, more: (count: number) => `${count} more`, members: (count: number) => `${count} members`,
    ownStopped: "Listed Once Connected", ownStoppedNote: "A subscription's own rules are the running kernel's, so none are listed while disconnected.", ownUnlisted: "Can't Be Listed on This Device Yet", ownUnlistedNote: "Once connected, traffic still follows the subscription's own rules.", noGroups: "This configuration has no policy groups",
    noRules: "This configuration has no rules", computed: "Worked out from the configuration: this device's kernel doesn't report its rules.",
    add: "Add", newRule: "New Rule", newGroup: "New Group", newPlan: "New Plan…", duplicate: "Duplicate Plan…", rename: "Rename…",
    reset: "Restore Default", remove: "Delete Plan", edit: "Edit", up: "Move Up", down: "Move Down", top: "Move to Top", removeRule: "Delete",
    planName: "Plan Name", save: "Done", namePlaceholder: "For example, Work or Travel", newTitle: "New Plan", duplicateTitle: "Duplicate Plan", renameTitle: "Rename Plan",
    newNote: "A new plan starts from the built-in routing template.", resetTitle: "Restore the Default Plan?", resetNote: "The default plan goes back to the built-in routing template and your changes are lost.",
    removeTitle: (name: string) => `Delete “${name}”?`, removeNote: "The default plan is used instead.", cancel: "Cancel", copyName: (name: string) => `${name} Copy`,
  },
});

/** The words 路由 shares with these parts (segment labels, + labels). */
export const routingText = t;

/** How a plan gets its name: made, copied or renamed. */
export type PlanNaming = "new" | "duplicate" | "rename";

/** 方案: what routes the traffic, chosen on a list page (默认 first, the user's plans, then the
 * subscription's own rules), with the plan actions as rows there: naming pushes a page, deleting and
 * restoring ask in a confirmation sheet. */
export function PlanRow(props: { choose: (request: Choice) => void; name: (mode: PlanNaming) => void; /** Rows above 方案, in its group. */ before?: JSX.Element; title?: string }) {
  const store = planStore;
  const name = props.name;
  const confirming = signal<"reset" | "remove" | null>(null);
  const subscription = () => store.usingSubscription();
  const planName = () => store.plan().builtin ? t.defaultPlan : store.plan().name;
  function chooseRouting() {
    props.choose({
      title: t.plan, value: () => store.current(),
      note: () => ({ idle: t.templateNote, checking: t.templateChecking, latest: t.templateLatest,
        updated: t.templateUpdated(store.templateDate()), failed: t.templateFailed })[store.templateCheck()],
      options: () => [
        ...store.plans().map(plan => ({ id: plan.id, label: plan.builtin ? t.defaultPlan : plan.name,
          note: plan.builtin ? (store.modified() ? t.edited : t.builtin(store.templateDate())) : t.custom(plan.rules.length) })),
        // The subscription's own rules, by its name, when it brings any (D43).
        ...(store.ownRules() ? [{ id: SUBSCRIPTION, label: t.own(store.subscriptionName()), note: t.readOnly }] : []),
      ],
      choose: id => store.use(id),
      actions: () => [
        { label: store.templateCheck() === "checking" ? t.checking : t.checkTemplate, onPress: () => void store.checkTemplate() },
        { label: t.newPlan, onPress: () => name("new") },
        ...(subscription() ? [] : [{ label: t.duplicate, onPress: () => name("duplicate") }]),
        ...(!subscription() && !store.plan().builtin ? [{ label: t.rename, onPress: () => name("rename") }] : []),
        ...(!subscription() && store.plan().builtin && store.modified() ? [{ label: t.reset, onPress: () => confirming.set("reset") }] : []),
        ...(!subscription() && !store.plan().builtin ? [{ label: t.remove, destructive: true, onPress: () => confirming.set("remove") }] : []),
      ],
    });
  }
  return <>
    <Group class="mb-4" title={props.title}>
      {props.before}
      <Cell title={t.plan} value={subscription() ? t.own(store.subscriptionName()) : planName()} chevron divider={!!props.before} onPress={chooseRouting} />
    </Group>
    <ConfirmSheet open={confirming() === "reset"} title={t.resetTitle} message={t.resetNote} icon={glyphs.refresh} destructive
      confirm={t.reset} cancel={t.cancel} onClose={() => confirming.set(null)} onConfirm={() => { confirming.set(null); store.reset(); }} />
    <ConfirmSheet open={confirming() === "remove"} title={t.removeTitle(planName())} message={t.removeNote} icon={glyphs.trash} destructive
      confirm={t.remove} cancel={t.cancel} onClose={() => confirming.set(null)} onConfirm={() => { confirming.set(null); store.removePlan(); }} />
  </>;
}

/** At most this many of the subscription's own rules are listed: a subscription can bring thousands. */
const ownShown = 200;

/** The subscription's own rules as rows (`line` as the configuration writes it, `target`), how many it
 * has, how big they are, and, where they aren't listed, why: the samples', or on the business layer the running kernel's
 * (D159; a phone's backend can't list them yet). */
export function ownRules(): { rows: { line: string; target: string }[]; total: number | null; size: number; why: { title: string; note?: string } | null; computed?: boolean } {
  if (!business()) return { rows: subscriptionRules.map(([line, target]) => ({ line, target })), total: subscriptionRuleCount,
    size: utf8Size(JSON.stringify(subscriptionRules)), why: null };
  const state = ownRulesState();
  if (state === "stopped") return { rows: [], total: null, size: 0, why: { title: t.ownStopped, note: t.ownStoppedNote } };
  if (state === "unlisted") return { rows: [], total: null, size: 0, why: { title: t.ownUnlisted, note: t.ownUnlistedNote } };
  const all = liveRules().map(rule => ({ line: rule.value ? `${rule.kind},${rule.value}` : rule.kind, target: rule.target }));
  if (!all.length) return { rows: [], total: 0, size: 0, why: { title: t.noRules } };
  // Worked out from the configuration where the kernel doesn't report them (D173): the page says so.
  return { rows: all.slice(0, ownShown), total: all.length, size: utf8Size(JSON.stringify(all.map(rule => [rule.line, rule.target]))), why: null,
    computed: rulesComputed() };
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
  // Dragging (D39): the shared drag order; MATCH stays last, and a filtered list is not reordered.
  const draggable = () => !query().trim();
  const order = createDragOrder({ height: ruleHeight, count: () => rules().length - 1, move: (from, to) => store.moveRule(from, to) });
  const own = () => ownRules();
  const more = () => [own().total !== null && own().total! > own().rows.length ? t.more(own().total! - own().rows.length) : "",
    own().computed ? t.computed : ""].filter(Boolean).join(" · ") || undefined;
  return <If when={!store.usingSubscription()} else={
    <If when={!own().why} else={<Group title={t.rules} note={own().why?.note}><Cell title={own().why?.title ?? ""} /></Group>}>
      <Group title={t.ruleCount(own().total ?? 0)} note={more()}>
        <Each of={own().rows}>{(rule, index) =>
          <View class="flex-row items-center gap-3 px-4 min-h-11">
            <If when={index() > 0}><View class="absolute top-0 left-4 right-4 h-[0.5px] bg-separator" /></If>
            <Text class="flex-1 text-foreground text-[15px] font-mono line-clamp-1">{rule().line}</Text>
            <Text class="text-muted-foreground text-[15px] line-clamp-1 max-w-[40%]">{rule().target}</Text>
          </View>
        }</Each>
      </Group>
    </If>
  }>
    <View class="mx-4 mb-5 h-9 rounded-full bg-field flex-row items-center pl-3 gap-2">
      <Glyph path={glyphs.search} size={17} weight={2.2} color={token("muted-foreground")} />
      <Input class="flex-1 h-9 text-foreground text-[17px]" style={{ placeholderColor: token("faint") }} accessibilityLabel={t.search} placeholder={t.search}
        keyboardType="url" autoCapitalize="none" value={query()} onChange={({ value }) => query.set(value)} />
    </View>
    <If when={result()}>
      <Group title={t.hit(host())}>
        <Cell title={ruleName(result()!)} value={t.goes(groupName(result()!.target))} chevron onPress={() => props.openRule(rules().indexOf(result()!))} />
      </Group>
    </If>
    <Group title={t.ruleCount(rules().length)} note={t.order}>
      <Each of={shown()}>{(item, index) => <RuleRow rule={item().rule} first={index() === 0} hit={result() === item().rule}
        onPress={() => props.openRule(item().index)}
        remove={item().index < rules().length - 1 ? () => store.removeRule(item().index) : undefined}
        drag={draggable() && item().index < rules().length - 1 ? order.handle(item().index) : undefined}
        lifted={order.lifted(item().index)} offset={order.offset(item().index)} />}</Each>
    </Group>
  </If>;
}

/** The plan's policy groups: the template's base ones, then one per service or kind of traffic. */
export function GroupsSection(props: { openGroup: (name: string) => void }) {
  const store = planStore;
  const base = () => store.plan().groups.filter(group => baseGroups.includes(group.key));
  const services = () => store.plan().groups.filter(group => !baseGroups.includes(group.key));
  // Each section drags within itself (D39): the order is the one groups are listed in.
  const within = (list: () => { name: string }[]) => createDragOrder({ height: groupHeight, count: () => list().length,
    move: (from, to) => store.moveGroup(list()[from].name, list()[to].name) });
  const baseOrder = within(base);
  const serviceOrder = within(services);
  // The subscription's own groups: on the business layer the kernel's, or before connecting the next
  // connection's configuration (D156, D159).
  const own = () => business() ? liveGroups() : subscriptionGroups;
  return <If when={!store.usingSubscription()} else={
    <If when={own().length > 0} else={<Group title={t.groupCount(0)}><Cell title={t.noGroups} /></Group>}>
      <Group title={t.groupCount(own().length)}>
        <Each of={own()}>{(group, index) =>
          <Cell title={group().name} value={`${group().kind} · ${t.members(group().members)}`} divider={index() > 0} />
        }</Each>
      </Group>
    </If>
  }>
    <Group title={t.base}>
      <Each of={base()}>{(group, index) => <GroupRow title={groupName(group().name)} value={groupDefault(group())} first={index() === 0}
        onPress={() => props.openGroup(group().name)} drag={baseOrder.handle(index())} lifted={baseOrder.lifted(index())} offset={baseOrder.offset(index())} />}</Each>
    </Group>
    <Group title={t.services} note={t.groupsNote}>
      <Each of={services()}>{(group, index) => <GroupRow title={groupName(group().name)} value={groupDefault(group())} first={index() === 0}
        onPress={() => props.openGroup(group().name)} drag={serviceOrder.handle(index())} lifted={serviceOrder.lifted(index())} offset={serviceOrder.offset(index())}
        remove={store.uses(group().name) === 0 ? () => store.removeGroup(group().name) : undefined} />}</Each>
    </Group>
  </If>;
}

/** One rule row's height: fixed, so a drag knows how many rows it has passed. */
const ruleHeight = 52;

// Rows that drag keep a fixed height (the drag counts in rows), so their text grows to 1.3× at most.
function RuleRow(props: {
  rule: Rule; first: boolean; hit: boolean; onPress: () => void;
  /** The ≡ handle's touch handlers, for a rule that can be dragged. */ drag?: TouchProps;
  lifted?: boolean; offset?: number; /** Swiping left deletes it (D67). */ remove?: () => void;
}) {
  return <DragSlot height={ruleHeight} offset={props.offset ?? 0} lifted={!!props.lifted}>
    <If when={!props.first && !props.lifted}><View class="absolute top-0 left-4 right-4 h-[0.5px] bg-separator" /></If>
    <SwipeRow remove={props.remove} class="flex-1" row>
    <DragHandle handlers={props.drag} label={t.grip} />
    <Button accessibilityLabel={`${ruleName(props.rule)}，${groupName(props.rule.target)}`} onPress={props.onPress}
      class="flex-1 flex-row items-center gap-3 pl-1 pr-2 active:bg-foreground/5" classList={{ "bg-chip-on": props.hit }}>
      <View class="flex-1 gap-0.5">
        <Text maxFontSizeMultiplier={1.3} class="text-foreground text-[15px] line-clamp-1">{ruleName(props.rule)}</Text>
        <Text maxFontSizeMultiplier={1.3} class="text-muted-foreground text-[11px] line-clamp-1">{ruleDetail(props.rule)}</Text>
      </View>
      <Text maxFontSizeMultiplier={1.3} class="text-muted-foreground text-[15px] line-clamp-1 shrink-0 max-w-[40%]">{groupName(props.rule.target)}</Text>
      <InfoButton label={`${ruleName(props.rule)} ${t.edit}`} onPress={props.onPress} />
    </Button>
    </SwipeRow>
  </DragSlot>;
}

/** One policy group row, dragged by its ≡ like a rule. */
const groupHeight = 44;
function GroupRow(props: { title: string; value: string; first: boolean; onPress: () => void; drag?: TouchProps; lifted: boolean; offset: number;
  /** Swiping left deletes it, when no rule routes to it (D67). */ remove?: () => void }) {
  return <DragSlot height={groupHeight} offset={props.offset} lifted={props.lifted}>
    <If when={!props.first && !props.lifted}><View class="absolute top-0 left-4 right-4 h-[0.5px] bg-separator" /></If>
    <SwipeRow remove={props.remove} class="flex-1" row>
    <DragHandle handlers={props.drag} label={t.grip} />
    <Button accessibilityLabel={`${props.title}，${props.value}`} onPress={props.onPress}
      class="flex-1 flex-row items-center gap-3 pl-1 pr-2 active:bg-foreground/5">
      <Text maxFontSizeMultiplier={1.3} class="flex-1 text-foreground text-[15px] line-clamp-1">{props.title}</Text>
      <Text maxFontSizeMultiplier={1.3} class="text-muted-foreground text-[15px] line-clamp-1 shrink max-w-[50%]">{props.value}</Text>
      <InfoButton label={`${props.title} ${t.edit}`} onPress={props.onPress} />
    </Button>
    </SwipeRow>
  </DragSlot>;
}

/** The name of a plan being made, copied or renamed, on its own page; 完成 saves and returns. */
export function PlanNamePage(props: { mode: PlanNaming; back: () => void; bottom: number }) {
  const store = planStore;
  const mode = props.mode;
  // Read once: the plan's name (rename), a copy's name or nothing.
  const name = signal(untracked(() => mode === "rename" ? store.plan().name
    : mode === "duplicate" ? t.copyName(store.plan().builtin ? t.defaultPlan : store.plan().name) : ""));
  function save() {
    const value = name().trim();
    if (!value) return;
    if (mode === "new") store.newPlan(value);
    else if (mode === "duplicate") store.duplicate(value);
    else store.rename(value);
    props.back();
  }
  return <View class="flex-1 bg-background">
    <CollapsingPage title={mode === "duplicate" ? t.duplicateTitle : mode === "rename" ? t.renameTitle : t.newTitle} back={props.back} bottom={props.bottom}
      actions={<BarAction testID="save-plan" label={t.save} onPress={save} disabled={!name().trim()} />}>
      <Group note={mode === "new" ? t.newNote : undefined}>
        <FieldCell label={t.planName} value={name()} placeholder={t.namePlaceholder} onChange={value => name.set(value)} />
      </Group>
    </CollapsingPage>
  </View>;
}
