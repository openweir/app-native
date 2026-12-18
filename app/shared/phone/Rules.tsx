import { cleanup, computed, platform, signal, Text, token, untracked, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { JSX } from "nsh/types";
import { Glyph } from "../../ui/Controls";
import { feel } from "../../ui/feel";
import { BarAction, Cell, type Choice, CollapsingPage, createDragOrder, DragSlot, FieldCell, glyphs, Group, IconTile, Latency, RowDivider } from "../../ui/Mobile";
import { createFeedback } from "../../ui/Feedback";
import { baseGroups, groupName, ruleName } from "../fixtures/rules";
import { freeIcon, groupIcon, groupUse, iconName, kindLook, type TileLook, kindText, planIconIds, planIcons, planLook, routingHome, ruleSummary } from "../ruleLook";
import { readProbe, testRules } from "../ruleMatch";
import { blankSource, copyName } from "../state/planSources";
import { planStore, type Group as PlanGroup, type Plan, type Rule } from "../state/plans";
import { bilingual, spoken } from "../strings/feedback";
import { zh } from "../zh";
import { targetLabel } from "./Networks";

const t = bilingual({
  zh: {
    plan: "方案", plans: "方案", defaultPlan: "默认", rules: (count: number) => `规则 · ${count}`, groups: (count: number) => `策略组 · ${count}`,
    builtinNote: (count: number) => `内置模板 · ${count} 条规则`,
    customNote: (count: number) => `自定义 · ${count} 条规则`, sourceNote: "来自订阅",
    search: "搜索规则，或输入网址测试分流", hit: "命中", hitAt: (at: number, name: string) => `命中第 ${at} 条「${name}」`, missed: "走「其他流量」",
    createFor: (host: string) => `为 ${host} 新建规则`, prefilled: (kind: string) => `${kind} · 预先填好`, noMatch: "没有匹配的规则",
    removed: (name: string) => `已删除「${name}」`, reorder: "按住后拖动可以调整顺序", moveUp: "上移", moveDown: "下移",
    base: "基础", services: "服务", newRule: "新建规则", newGroup: "新建策略组", newPlan: "新建方案", duplicate: "复制",
    planName: "方案名称", icon: "图标", save: "完成", namePlaceholder: "比如：工作、出差", newTitle: "新建方案", duplicateTitle: "复制方案", renameTitle: "重命名和图标",
    basedOn: "基于", blank: "空白方案", subscription: "订阅",
  },
  en: {
    plan: "Plan", plans: "Plans", defaultPlan: "Default", rules: (count: number) => `Rules · ${count}`, groups: (count: number) => `Groups · ${count}`,
    builtinNote: (count: number) => `Built-in template · ${count} rules`,
    customNote: (count: number) => `Custom · ${count} rules`, sourceNote: "From a subscription",
    search: "Search rules, or enter a website to test", hit: "Matched", hitAt: (at: number, name: string) => `Matches rule ${at}, “${name}”`, missed: "Goes to “Everything else”",
    createFor: (host: string) => `New Rule for ${host}`, prefilled: (kind: string) => `${kind} · Filled in`, noMatch: "No matching rules",
    removed: (name: string) => `Deleted “${name}”`, reorder: "Touch and hold, then drag to reorder", moveUp: "Move Up", moveDown: "Move Down",
    base: "Base", services: "Services", newRule: "New Rule", newGroup: "New Group", newPlan: "New Plan", duplicate: "Duplicate",
    planName: "Plan Name", icon: "Icon", save: "Done", namePlaceholder: "For example, Work or Travel", newTitle: "New Plan", duplicateTitle: "Duplicate Plan", renameTitle: "Rename and Icon",
    basedOn: "Based On", blank: "Blank plan", subscription: "Subscription",
  },
});

export const routingText = t;

export { groupIcon, groupUse, routingHome };

export type PlanNaming = "new" | "duplicate" | "rename";

const android = platform.os === "android";

/** The plan the plan menu acted on, for duplicating or renaming one that is not in use. */
export const namingPlan = signal<string | null>(null);

export const planTitle = (plan: Plan | undefined) => !plan ? "" : plan.builtin ? t.defaultPlan : plan.source?.name ?? plan.name;

export function planNote(plan: Plan) {
  if (plan.builtin) return t.builtinNote(plan.rules.length);
  return plan.readOnly ? t.sourceNote : t.customNote(plan.rules.length);
}

export function PlanTile(props: { plan: Plan | undefined; size?: number }) {
  return tileOf(planLook(props.plan), props.size);
}

/** The rules tab's notices; the tab sets it while it is shown, so a rule deleted on its details page can be brought back from the list. */
export const ruleFeedback = signal<ReturnType<typeof createFeedback> | null>(null);

/** Deletes a rule of the plan in use and offers to bring it back for five seconds. */
export function removeRule(index: number) {
  const store = planStore;
  const rule = store.plan().rules[index];
  if (!rule || rule.kind === "MATCH") return;
  store.removeRule(index);
  ruleFeedback()?.show({ message: t.removed(ruleName(rule)), seconds: 5, undo: () => store.insertRule(index, rule) });
}

/** Deletes a group of the plan in use that nothing routes to and offers to bring it back for five seconds. */
export function removeGroup(name: string) {
  const store = planStore;
  const index = store.plan().groups.findIndex(group => group.name === name);
  if (index < 0 || store.uses(name) > 0) return;
  const group = store.plan().groups[index];
  store.removeGroup(name);
  ruleFeedback()?.show({ message: t.removed(groupName(name)), seconds: 5, undo: () => store.insertGroup(index, group) });
}

const rowHeight = android ? 64 : 54;
const tileInset = android ? 56 : 57;

function RowText(props: { title: string; detail?: JSX.Element; value?: string; accent?: boolean; trailing?: JSX.Element }) {
  return <>
    <View class="flex-1 gap-0.5">
      <Text class="text-foreground line-clamp-1" style={{ fontSize: android ? 16 : 17 }}>{props.title}</Text>
      <If when={props.detail}><Text class="text-muted-foreground line-clamp-1" style={{ fontSize: android ? 14 : 13 }}>{props.detail}</Text></If>
    </View>
    <If when={props.value}>
      <Text class="line-clamp-1 shrink max-w-[42%]" classList={{ "text-accent-foreground font-medium": !!props.accent, "text-muted-foreground": !props.accent }}
        style={{ fontSize: android ? 14 : 15 }}>{props.value!}</Text>
    </If>
    {props.trailing}
    <If when={!android}><Glyph path={glyphs.forward} size={13} weight={2.6} color={token("faint")} /></If>
  </>;
}

const tileOf = (look: TileLook, size?: number) => <IconTile path={look.path} tint={token(look.tint)} size={size} />;

/** The plan row on top of the rules page: the plan in use, which opens the plans. */
export function PlanCell(props: { open: () => void }) {
  const store = planStore;
  const value = () => planTitle(store.plan());
  return <Group class="mb-3">
    <Cell testID="plan-row" title={t.plan} value={value()} chevron label={`${t.plan}，${value()}`} onPress={props.open}
      tile={<PlanTile plan={store.plan()} />} />
  </Group>;
}

export function RulesList(props: { openRule: (index: number) => void; ruleFor: (prefill: Partial<Rule>) => void }) {
  const store = planStore;
  const query = signal("");
  const rules = () => store.plan().rules;
  const last = () => rules().length - 1;
  const probe = computed(() => readProbe(query()));
  const hit = computed(() => probe() ? testRules(probe()!, rules()) : null);
  const missed = () => hit() !== null && hit() === last();
  const text = () => query().trim().toLowerCase();
  const listed = computed(() => rules().slice(0, -1).map((rule, index) => ({ rule, index }))
    .filter(({ rule }) => !!probe() || !text() || `${ruleName(rule)} ${rule.value} ${targetLabel(rule.target)}`.toLowerCase().includes(text())));
  const draggable = () => !text();
  const order = createDragOrder({ height: rowHeight, count: () => rules().length - 1, move: (from, to) => store.moveRule(from, to) });
  const fallback = () => rules()[last()];
  const shift = (index: number, by: number) => { if (draggable()) { feel.select(); store.moveRule(index, index + by); } };
  return <>
    <View class="mx-4 mb-4 h-9 rounded-full bg-field flex-row items-center pl-3 gap-2">
      <Glyph path={glyphs.search} size={17} weight={2.2} color={token("muted-foreground")} />
      <Input testID="rule-search" class="flex-1 h-9 text-foreground text-[17px]" style={{ placeholderColor: token("faint") }} accessibilityLabel={t.search}
        placeholder={t.search} keyboardType="url" autoCapitalize="none"
        value={query()} onChange={({ value }) => query.set(value)} />
    </View>
    <If when={probe() && hit() !== null}>
      <Group class="mb-3">
        <Cell testID="rule-result" tile={tileOf({ path: glyphs.search, tint: "tile-blue" })} title={probe()!.host}
          note={missed() ? t.missed : t.hitAt(hit()! + 1, ruleName(rules()[hit()!]))} value={targetLabel(rules()[hit()!].target)} chevron
          onPress={() => props.openRule(hit()!)} />
      </Group>
      <If when={missed() && !probe()!.ip}>
        <Group class="mb-3">
          <Cell testID="rule-create" tile={tileOf({ path: glyphs.plus, tint: "tile-green" })} title={t.createFor(probe()!.host)}
            note={t.prefilled(kindText("DOMAIN-SUFFIX"))} chevron onPress={() => props.ruleFor({ kind: "DOMAIN-SUFFIX", value: probe()!.host })} />
        </Group>
      </If>
    </If>
    <If when={!missed()}>
      <If when={listed().length === 0 && !!text() && !probe()}>
        <Text class="text-muted-foreground text-[15px] text-center px-8 pt-6 pb-4">{t.noMatch}</Text>
      </If>
      <If when={listed().length > 0}>
        <Group class="mb-3">
          <Each of={listed()} key={item => `${item.index}:${item.rule.kind}:${item.rule.value}`}>{(item, at) => {
            const index = () => item().index;
            const hold = () => draggable() ? order.hold(index()) : undefined;
            return <RuleRow rule={item().rule} index={index()} first={at() === 0} hit={hit() === index()} onPress={() => props.openRule(index())}
              hold={hold()} lifted={order.lifted(index())} offset={order.offset(index())}
              move={draggable() ? by => shift(index(), by) : undefined} />;
          }}</Each>
        </Group>
      </If>
      <If when={!text() || !!probe()}>
        <Group class="mb-3">
          <Cell testID="rule-other" tile={tileOf(kindLook(fallback()))} title={ruleName(fallback())}
            note={ruleSummary(fallback())} value={targetLabel(fallback().target)} chevron onPress={() => props.openRule(last())} />
        </Group>
      </If>
    </If>
  </>;
}

type Hold = ReturnType<ReturnType<typeof createDragOrder>["hold"]>;

function RuleRow(props: {
  rule: Rule; index: number; first: boolean; hit: boolean; onPress: () => void; lifted: boolean; offset: number;
  hold?: Hold; move?: (by: number) => void;
}) {
  const look = () => kindLook(props.rule);
  const target = () => targetLabel(props.rule.target);
  const detail = () => props.hit ? <><Text class="text-accent-foreground">{t.hit}</Text>{` · ${ruleSummary(props.rule)}`}</> : ruleSummary(props.rule);
  const summary = () => props.hit ? `${t.hit} · ${ruleSummary(props.rule)}` : ruleSummary(props.rule);
  return <DragSlot height={rowHeight} offset={props.offset} lifted={props.lifted}>
    <View testID={`rule-${props.index}`} role="button" accessibilityLabel={spoken(ruleName(props.rule), summary(), target())}
      accessibilityHint={props.hold ? t.reorder : undefined}
      accessibilityActions={props.move ? [{ name: "up", label: t.moveUp }, { name: "down", label: t.moveDown }] : undefined}
      onAccessibilityAction={({ actionName }) => props.move?.(actionName === "up" ? -1 : 1)}
      {...(props.hold?.handlers ?? {})}
      onPress={() => props.hold ? props.hold.press(props.onPress) : props.onPress()} onLongPress={() => props.hold?.lift()} onTouchEnd={() => props.hold?.drop()} onTouchCancel={() => props.hold?.drop()}
      android={{ ripple: {} }} class={`flex-1 flex-row items-center pl-4 ${android ? "gap-4 pr-5" : "gap-3 pr-3.5 active:bg-foreground/5"}`}>
      <If when={!props.first && !props.lifted}><RowDivider left={tileInset} /></If>
      {tileOf(props.hit ? { ...look(), tint: "tile-blue" } : look())}
      <RowText title={ruleName(props.rule)} detail={detail()} value={target()} accent={props.hit} />
    </View>
  </DragSlot>;
}

function GroupRow(props: {
  group: PlanGroup; first: boolean; onPress: () => void; lifted: boolean; offset: number;
  hold?: Hold; move?: (by: number) => void;
}) {
  const use = () => groupUse(props.group.name);
  return <DragSlot height={rowHeight} offset={props.offset} lifted={props.lifted}>
    <View role="button" accessibilityLabel={spoken(targetLabel(props.group.name), use().detail)}
      accessibilityHint={props.hold ? t.reorder : undefined}
      accessibilityActions={props.move ? [{ name: "up", label: t.moveUp }, { name: "down", label: t.moveDown }] : undefined}
      onAccessibilityAction={({ actionName }) => props.move?.(actionName === "up" ? -1 : 1)}
      {...(props.hold?.handlers ?? {})}
      onPress={() => props.hold ? props.hold.press(props.onPress) : props.onPress()} onLongPress={() => props.hold?.lift()} onTouchEnd={() => props.hold?.drop()} onTouchCancel={() => props.hold?.drop()}
      android={{ ripple: {} }} class={`flex-1 flex-row items-center pl-4 ${android ? "gap-4 pr-5" : "gap-3 pr-3.5 active:bg-foreground/5"}`}>
      <If when={!props.first && !props.lifted}><RowDivider left={50} /></If>
      <View class="w-[22px] items-center"><Glyph path={groupIcon(props.group.name, use().kind)} size={22} weight={1.5} color={token("muted-foreground")} /></View>
      <RowText title={targetLabel(props.group.name)} detail={use().detail} trailing={
        <If when={use().latency !== undefined} else={<Text class="text-faint text-[15px]">—</Text>}>
          <Latency value={use().latency} timeout={zh.timeout} size={15} />
        </If>} />
    </View>
  </DragSlot>;
}

export function GroupsList(props: { open: (name: string) => void }) {
  const store = planStore;
  const groups = () => store.plan().groups;
  const base = () => groups().filter(group => baseGroups.includes(group.key));
  const services = () => groups().filter(group => !baseGroups.includes(group.key));
  const Section = (section: { title?: string; list: PlanGroup[] }) => {
    const order = createDragOrder({ height: rowHeight, count: () => section.list.length,
      move: (from, to) => store.moveGroup(section.list[from].name, section.list[to].name) });
    const shift = (index: number, by: number) => {
      const to = section.list[index + by];
      if (to) { feel.select(); store.moveGroup(section.list[index].name, to.name); }
    };
    return <Group title={section.title} class="mb-5">
      <Each of={section.list} key={group => group.name}>{(group, index) =>
        <GroupRow group={group()} first={index() === 0} onPress={() => props.open(group().name)}
          hold={order.hold(index())} lifted={order.lifted(index())} offset={order.offset(index())} move={by => shift(index(), by)} />
      }</Each>
    </Group>;
  };
  return <If when={base().length > 0 && services().length > 0} else={<Section list={groups()} />}>
    <Section title={t.base} list={base()} />
    <Section title={t.services} list={services()} />
  </If>;
}

export function PlanNamePage(props: { mode: PlanNaming; back: () => void; bottom: number; choose: (request: Choice) => void }) {
  const store = planStore;
  const mode = props.mode;
  const subject = untracked(() => store.plans().find(plan => plan.id === (namingPlan() ?? store.plan().id)) ?? store.plan());
  cleanup(() => namingPlan.set(null));
  const titleOf = (from: string) => from === blankSource ? t.blank : planTitle(store.plans().find(plan => plan.id === from));
  const standard = untracked(() => store.plans().find(plan => plan.builtin)?.id ?? "default");
  const from = signal(mode === "duplicate" ? subject.id : standard);
  const name = signal(untracked(() => mode === "rename" ? subject.name : ""));
  const unnamed = () => copyName(titleOf(from()), store.plans().map(plan => planTitle(plan)));
  const icon = signal(untracked(() => mode === "rename" && subject.icon && planIcons[subject.icon] ? subject.icon : freeIcon(store.plans())));
  function chooseSource() {
    props.choose({ title: t.basedOn, value: () => from(),
      options: [...store.plans().map(plan => ({ id: plan.id, label: planTitle(plan), detail: plan.readOnly ? t.subscription : undefined })),
        { id: blankSource, label: t.blank }],
      choose: id => from.set(id) });
  }
  function save() {
    const value = name().trim() || (mode === "rename" ? "" : unnamed());
    if (!value) return;
    if (mode === "rename") {
      store.view(subject.id);
      store.rename(value, icon());
      store.view(null);
    } else store.newPlan(value, from(), icon());
    props.back();
  }
  return <View class="flex-1 bg-background">
    <CollapsingPage title={mode === "duplicate" ? t.duplicateTitle : mode === "rename" ? t.renameTitle : t.newTitle} back={props.back} bottom={props.bottom}
      actions={<BarAction testID="save-plan" label={t.save} onPress={save} disabled={mode === "rename" && !name().trim()} />}>
      <Group>
        <FieldCell label={t.planName} value={name()} placeholder={mode === "rename" ? t.namePlaceholder : unnamed()} onChange={value => name.set(value)} />
        <If when={mode !== "rename"}>
          <Cell title={t.basedOn} value={titleOf(from())} chevron field divider onPress={chooseSource} />
        </If>
      </Group>
      <Group title={t.icon}>
        <View class="flex-row flex-wrap px-2 py-3 gap-y-3" accessibilityLabel={t.icon} role="radiogroup">
          <Each of={planIconIds}>{id => {
            const on = () => icon() === id();
            return <View class="w-1/4 items-center">
              <Button testID={`plan-icon-${id()}`} accessibilityLabel={iconName(id())} role="radio" selected={on()}
                onPress={() => { feel.select(); icon.set(id()); }}
                class="size-[60px] rounded-[18px] items-center justify-center border-2 active:opacity-75 focus-visible:ring-2 focus-visible:ring-ring"
                classList={{ "border-primary": on(), "border-transparent": !on() }} style={{ borderCurve: "continuous" }}>
                {tileOf(planIcons[id()], 46)}
              </Button>
            </View>;
          }}</Each>
        </View>
      </Group>
    </CollapsingPage>
  </View>;
}
