import { cleanup, effect, Scroll, signal, untracked, View } from "nsh";
import { Menu, type MenuItem } from "nsh/desktop";
import { Badge, Button, Label, MenuButton, Notice, Page, Row, Section, Select, Switcher, metrics, os } from "../../../ui/Desktop";
import { confirmAction } from "../../../ui/Feedback";
import { chosenProfile } from "../../home/profiles";
import type { Plan, Rule } from "../../state/plans";
import { common, language, say } from "../../strings/feedback";
import { fileLine } from "../../traffic";
import { zh } from "../../zh";
import type { DesktopApp } from "../app";
import { GateDialog, GroupDialog, NetworkDialog, PlanNameDialog, RuleDialog, WarpDialog } from "./dialogs";
import { GroupsView } from "./GroupsView";
import { isIPv4, isIPv6 } from "./match";
import { RulesView } from "./RulesView";
import { createRulesPage, type RulesPage } from "./state";
import { t } from "./strings";

// 规则 on the desktops (D24, D28, D35, D39, D49, D61, D63, D189): the routing plans on the left — 默认 (the
// bundled routing template), the plans of subscriptions that bring rules (tagged 订阅, read only, copied
// to be changed), then the user's plans, each with its date and size — and the plan picked there on the
// right, under the page's tabs 规则 · 策略组. One plan routes every subscription (D189); the one in use is
// 当前. In a narrow window the list folds into a popup over the plan.
//
// Motion: rows and buttons wash on hover and deepen when pressed (150 ms); a dragged row lifts with a
// shadow and follows the mouse while the rows it passes slide aside (150 ms, only while dragging, so a
// drop lands in place); dialogs fade in and out; the undo notice rises at the window's bottom. Reduced
// motion drops the slides and fades.

/** Where another page sends the user: `app.go(1, "rule", JSON.stringify({ type, value }))` opens the new-rule
 * form filled in (from 活动's 为这个域名添加规则); the rule goes first (D39). */
export const ruleRoute = "rule";
/** `app.go(1, "networks")` shows the groups tab, with the networks and chained exits beside the groups. */
export const networksRoute = "networks";

/** A rule's condition from a connection: a domain's suffix, an address's range. */
function prefillOf(arg: string | undefined): Partial<Rule> {
  let parsed: { type?: string; value?: string } = {};
  try { parsed = JSON.parse(arg ?? "{}") as typeof parsed; } catch { parsed = {}; }
  let value = (parsed.value ?? "").trim();
  const ip = isIPv4(value) || isIPv6(value);
  const kind = parsed.type && t.kinds[parsed.type] ? parsed.type : ip ? "IP-CIDR" : "DOMAIN-SUFFIX";
  if (kind === "IP-CIDR" && ip && !value.includes("/")) value = `${value}/${isIPv4(value) ? 32 : 128}`;
  return { kind, value };
}

export function RulesTab(props: { app: DesktopApp }) {
  const nav = props.app.navs[1];
  const page = createRulesPage();
  const store = page.store;
  effect(page.sync);
  cleanup(() => store.view(null));
  // The new-rule route: the form opens filled in, on the plan in use (or 默认 when a subscription's plan is
  // in use, which can't be edited, D189); closing it returns to the page.
  effect(() => {
    const top = nav.top();
    if (top.id !== ruleRoute) return;
    untracked(() => {
      page.show(store.readOnly(store.current()) ? "default" : store.current());
      page.setTab("rules");
      page.rule.set({ index: null, prefill: prefillOf(top.arg) });
    });
  });
  effect(() => { if (!page.rule() && untracked(() => nav.top().id === ruleRoute)) nav.pop(); });
  // The networks route (设置's 组网, D105): the groups tab, where the networks and exits are.
  effect(() => {
    if (nav.top().id !== networksRoute) return;
    untracked(() => { page.setTab("groups"); nav.pop(); });
  });
  const wide = signal(true);
  const editable = () => !page.readOnly();
  return <Page id="rules-page" title={zh.tabs[1]} caption={t.caption(page.nameOf(store.current()))} width="full" fixed
    switcher={<Switcher label={zh.tabs[1]} value={page.tab()} onChange={page.setTab} options={[
      { value: "rules", label: t.rulesCount(store.plan().rules.length), icon: "routes" },
      { value: "groups", label: t.groupsCount(store.plan().groups.length), icon: "layers" },
    ]} />}
    actions={<If when={editable()}>
      <Button id="rules-add" variant="primary" icon="plus" label={page.tab() === "rules" ? t.addRule : t.addGroup}
        onPress={() => page.tab() === "rules" ? page.rule.set({ index: null }) : page.group.set({ name: null })} />
    </If>}
    footer={<Notice state={page.feedback} undo={say(common.undo)} dismiss={say(common.dismiss)} />}>
    <View class="flex-1 min-h-0 flex-row" onLayout={({ bounds }) => wide.set(bounds.size.width >= 900)}
      style={{ paddingHorizontal: os === "windows" ? metrics.page : 20, paddingTop: os === "windows" ? 8 : 16, gap: os === "windows" ? 24 : 20 }}>
      <If when={wide()}><PlanList page={page} /></If>
      <View class="flex-1 min-w-0" style={{ gap: os === "macos" ? 12 : 16 }}>
        <PlanHeader page={page} fold={!wide()} />
        <If when={page.tab() === "rules"}><RulesView page={page} /></If>
        <If when={page.tab() === "groups"}><GroupsView page={page} /></If>
      </View>
    </View>
    <RuleDialog page={page} />
    <GroupDialog page={page} />
    <PlanNameDialog page={page} />
    <NetworkDialog page={page} />
    <WarpDialog page={page} />
    <GateDialog page={page} />
  </Page>;
}

/** The plans as the list shows them: 默认, the subscriptions' (D189), the user's. */
function plansOf(page: RulesPage) {
  const store = page.store;
  const row = (plan: Plan) => ({ id: plan.id, title: page.nameOf(plan.id), line: fileLine(store.updatedOf(plan), store.sizeOf(plan), t.file), readOnly: !!plan.readOnly });
  const plans = store.plans();
  return [...plans.filter(plan => plan.builtin), ...plans.filter(plan => plan.readOnly), ...plans.filter(plan => !plan.builtin && !plan.readOnly)].map(row);
}

/** What can be done with a plan: use it, copy, rename, restore or delete it, and look for a newer template.
 * A subscription's plan is only used and copied (D189). */
function planItems(page: RulesPage, id: string): MenuItem[] {
  const store = page.store;
  const readOnly = store.readOnly(id);
  const builtin = store.plans().find(plan => plan.id === id)?.builtin ?? false;
  const shown = () => { if (page.shown() !== id) page.show(id); };
  return [
    { label: store.current() === id ? `${t.current} · ${page.nameOf(id)}` : t.useNamed(page.nameOf(id)), disabled: store.current() === id, onSelect: () => page.use(id) },
    { type: "separator" },
    { label: t.newPlan, onSelect: () => page.naming.set("new") },
    { label: t.duplicate, onSelect: () => { shown(); page.naming.set("duplicate"); } },
    { label: t.rename, disabled: readOnly || builtin, onSelect: () => { shown(); page.naming.set("rename"); } },
    { label: t.reset, disabled: !builtin || !store.modified(), onSelect: () => void resetPlan(page) },
    { type: "separator" },
    { label: store.templateCheck() === "checking" ? t.checking : t.checkTemplate, disabled: store.templateCheck() === "checking", onSelect: () => void store.checkTemplate() },
    { type: "separator" },
    { label: t.remove, disabled: readOnly || builtin, onSelect: () => void removePlan(page, id) },
  ];
}

async function resetPlan(page: RulesPage) {
  if (!await confirmAction(language(), t.resetTitle, t.resetNote, t.resetAction)) return;
  page.store.reset();
}

/** Asks, then deletes a plan of the user's (D49): its rules go with it; one in use falls back to 默认. */
async function removePlan(page: RulesPage, id: string) {
  const store = page.store;
  const plan = store.plans().find(item => item.id === id);
  if (!plan || plan.builtin || plan.readOnly) return;
  const body = store.current() === id ? t.removeInUse(plan.rules.length) : t.removeIdle(plan.rules.length, page.nameOf(store.current()));
  if (!await confirmAction(language(), t.removeTitle(plan.name), body, t.removeAction)) return;
  store.view(id);
  store.removePlan();
  page.show(store.current());
  page.sync();
}

/** The template check's footnote (D35): what the default plan is, or where the check stands. */
const templateNote = (page: RulesPage) => ({ idle: t.templateNote, checking: t.templateChecking, latest: t.templateLatest,
  updated: t.templateUpdated(page.store.templateDate()), failed: t.templateFailed })[page.store.templateCheck()];

/** 分流方案: the plans, the one shown selected, the one in use tagged 当前; their menu on the secondary button. */
function PlanList(props: { page: RulesPage }) {
  const page = props.page;
  const store = page.store;
  return <Scroll style={{ width: os === "windows" ? 300 : os === "linux" ? 304 : 280 }} class="shrink-0">
    <View style={{ gap: os === "windows" ? 12 : 14, paddingBottom: 24 }}>
      <Section id="plan-list" title={t.plans} note={templateNote(page)} list>
        <Each of={plansOf(page)} key={plan => plan.id}>{plan =>
          <Row id={`plan-${plan().id}`} title={plan().title} subtitle={plan().line} selected={page.shown() === plan().id}
            describe={[plan().title, plan().readOnly ? t.subscriptionTag : "", store.current() === plan().id ? t.current : "", plan().line].filter(Boolean).join("，")}
            onPress={() => page.show(plan().id)} onContextMenu={() => void Menu.popup(planItems(page, plan().id))}>
            <If when={plan().readOnly}><Badge label={t.subscriptionTag} tone="plain" /></If>
            <If when={store.current() === plan().id}><Badge label={t.current} tone="ok" /></If>
          </Row>
        }</Each>
      </Section>
      <View class="flex-row flex-wrap gap-2">
        <Button id="plan-new" icon="plus" label={t.newPlan} onPress={() => page.naming.set("new")} />
        <Button id="template-check" icon="refresh" label={store.templateCheck() === "checking" ? t.checking : t.checkTemplate} busy={store.templateCheck() === "checking"}
          onPress={() => void store.checkTemplate()} />
      </View>
      <SubscriptionNote />
    </View>
  </Scroll>;
}

/** With no subscription yet, what the plans are for until there is one. */
function SubscriptionNote() {
  return <If when={!chosenProfile()}><Label size="small" tone="muted">{t.noSubscription}</Label></If>;
}

/** The plan shown: its name (a popup of the plans when the list is folded), what it holds, 使用 when
 * another one is in use, and its menu. */
function PlanHeader(props: { page: RulesPage; fold: boolean }) {
  const page = props.page;
  const store = page.store;
  const id = () => page.shown();
  const plan = () => store.plans().find(item => item.id === id());
  const info = () => `${fileLine(store.updatedOf(plan()!), store.sizeOf(plan()!), t.file)} · ${t.planInfo(plan()!.rules.length, plan()!.groups.length)}`;
  return <View class="gap-1">
    <View class="flex-row items-center gap-2" style={{ minHeight: metrics.control }}>
      <If when={props.fold} else={<Label size={os === "windows" ? "heading" : "title"} weight="bold" lines={1} role="header">{page.nameOf(id())}</Label>}>
        <Label tone="muted">{t.plan}</Label>
        <Select id="plan-picker" label={t.plan} value={id()} onChange={page.show} width={160}
          options={plansOf(page).map(item => ({ value: item.id, label: item.readOnly ? t.tagged(item.title, t.subscriptionTag) : item.title }))} />
      </If>
      <If when={page.readOnly()}><Badge label={t.readOnly} tone="plain" /></If>
      <If when={store.current() === id()}><Badge label={t.current} tone="ok" /></If>
      <MenuButton iconOnly id="plan-menu" label={t.planMenu} items={() => planItems(page, id())} />
      <View class="flex-1" />
      <If when={store.current() !== id()}><Button id="plan-use" label={t.use} describe={t.useNamed(page.nameOf(id()))} onPress={() => page.use(id())} /></If>
    </View>
    <Label size="small" tone="muted" lines={2}>{info()}</Label>
    {/* Where a subscription's plan comes from, and how to change it (D189). */}
    <If when={page.readOnly()}><Label size="small" tone="muted" lines={2}>{t.fromSource(page.nameOf(id()))}</Label></If>
    <If when={props.fold}><Label size="small" tone="muted">{templateNote(page)}</Label><SubscriptionNote /></If>
  </View>;
}
