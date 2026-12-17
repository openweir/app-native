import { cleanup, effect, Scroll, signal, untracked, View } from "nsh";
import { Menu, type MenuItem } from "nsh/desktop";
import { Button, Icon, IconButton, Label, MenuButton, Notice, Page, Row, Section, Select, Switcher, metrics, os } from "../../../ui/Desktop";
import { ColorTile } from "../../../ui/Tile";
import { confirmAction } from "../../../ui/Feedback";
import { chosenProfile } from "../../home/profiles";
import type { Plan, Rule } from "../../state/plans";
import { common, language, say } from "../../strings/feedback";
import { planLook, routingHome } from "../../ruleLook";
import { zh } from "../../zh";
import type { DesktopApp } from "../app";
import { GateDialog, GroupDialog, NetworkDialog, PlanNameDialog, WarpDialog } from "./dialogs";
import { GroupsView } from "./GroupsView";
import { GroupPane, RulePane } from "./panes";
import { isIPv4, isIPv6 } from "../../ruleMatch";
import { RulesView } from "./RulesView";
import { createRulesPage, type RulesPage } from "./state";
import { t } from "./strings";

export const ruleRoute = "rule";
export const networksRoute = "networks";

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
  routingHome.set(props.app.home);
  effect(page.sync);
  cleanup(() => store.view(null));
  effect(() => {
    const top = nav.top();
    if (top.id !== ruleRoute) return;
    untracked(() => {
      if (store.readOnly(store.current())) page.use("default");
      page.setTab("rules");
      page.groupShown.set(null);
      page.rule.set({ index: null, prefill: prefillOf(top.arg) });
    });
  });
  effect(() => { if (!page.rule() && untracked(() => nav.top().id === ruleRoute)) nav.pop(); });
  effect(() => {
    if (nav.top().id !== networksRoute) return;
    untracked(() => { page.setTab("groups"); nav.pop(); });
  });
  const wide = signal(true);
  const back = (close: () => void) => ({ label: page.nameOf(store.current()), onPress: close });
  return <View class="flex-1 min-w-0 flex-row" onLayout={({ bounds }) => wide.set(bounds.size.width >= 760)}>
    <If when={page.rule()} else={
      <If when={page.groupShown()} else={<>
        <If when={wide()}><PlanColumn page={page} /></If>
        <PlanPage page={page} fold={!wide()} />
      </>}>
        <GroupPane page={page} back={back(() => page.groupShown.set(null))} />
      </If>
    }>
      <RulePane page={page} back={back(() => page.rule.set(null))} />
    </If>
    <GroupDialog page={page} />
    <PlanNameDialog page={page} />
    <NetworkDialog page={page} />
    <WarpDialog page={page} />
    <GateDialog page={page} />
  </View>;
}

function PlanPage(props: { page: RulesPage; fold: boolean }) {
  const page = props.page;
  const store = page.store;
  const editable = () => !page.readOnly();
  const segment = () => <Switcher label={zh.tabs[1]} value={page.tab()} onChange={page.setTab} options={[
    { value: "rules", label: t.rulesCount(store.plan().rules.length) },
    { value: "groups", label: t.groupsCount(store.plan().groups.length) },
  ]} />;
  const add = () => <If when={editable()} else={<Button id="duplicate-plan" icon="copy" label={t.duplicatePlan} onPress={() => page.naming.set("duplicate")} />}>
    <Button id="rules-add" variant="primary" icon="plus" label={page.tab() === "rules" ? t.addRule : t.addGroup}
      onPress={() => page.tab() === "rules" ? page.rule.set({ index: null }) : page.group.set({ name: null })} />
  </If>;
  return <Page id="rules-page" title={page.nameOf(store.current())} width="full" fixed
    switcher={os === "macos" ? undefined : segment()}
    actions={<>{os === "macos" ? segment() : null}{add()}</>}
    footer={<Notice state={page.feedback} undo={say(common.undo)} dismiss={say(common.dismiss)} />}>
    <View class="flex-1 min-h-0" style={{ paddingHorizontal: os === "windows" ? metrics.page : 20, paddingTop: os === "windows" ? 8 : 6, gap: os === "macos" ? 10 : 12 }}>
      <If when={props.fold}>
        <View class="flex-row items-center gap-2">
          <Label tone="muted">{t.plan}</Label>
          <Select id="plan-picker" label={t.plan} value={store.current()} onChange={page.use} width={180}
            options={sortedPlans(page).map(plan => ({ value: plan.id, label: page.nameOf(plan.id) }))} />
          <MenuButton iconOnly id="plan-menu" label={t.planMenu} items={() => planItems(page, store.current())} />
        </View>
      </If>
      <If when={page.tab() === "rules"}><RulesView page={page} /></If>
      <If when={page.tab() === "groups"}><GroupsView page={page} /></If>
    </View>
  </Page>;
}

function sortedPlans(page: RulesPage) {
  const plans = page.store.plans();
  return [...plans.filter(plan => plan.builtin), ...plans.filter(plan => !plan.builtin && !plan.readOnly), ...plans.filter(plan => plan.readOnly)];
}

function planNote(page: RulesPage, plan: Plan) {
  if (plan.builtin) return page.store.modified() ? t.editedNote : t.builtinNote;
  return plan.readOnly ? t.sourceNote : t.customNote;
}

function planItems(page: RulesPage, id: string): MenuItem[] {
  const store = page.store;
  const plan = store.plans().find(item => item.id === id);
  if (!plan) return [];
  const custom = !plan.builtin && !plan.readOnly;
  const focus = () => page.show(id);
  return [
    { label: t.duplicate, onSelect: () => { focus(); page.naming.set("duplicate"); } },
    custom && { label: t.rename, onSelect: () => { focus(); page.naming.set("rename"); } },
    plan.builtin && { label: store.templateCheck() === "checking" ? t.checking : t.checkTemplate, disabled: store.templateCheck() === "checking",
      onSelect: () => void store.checkTemplate() },
    plan.builtin && store.modified() && { label: t.reset, destructive: true, onSelect: () => void resetPlan(page) },
    custom && { type: "separator" },
    custom && { label: t.remove, destructive: true, onSelect: () => void removePlan(page, id) },
  ].filter(Boolean) as MenuItem[];
}

async function resetPlan(page: RulesPage) {
  if (!await confirmAction(language(), t.resetTitle, t.resetNote, t.resetAction)) return;
  page.store.reset();
}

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

const templateNote = (page: RulesPage) => ({ idle: "", checking: t.templateChecking, latest: t.templateLatest,
  updated: t.templateUpdated(page.store.templateDate()), failed: t.templateFailed })[page.store.templateCheck()];

function PlanColumn(props: { page: RulesPage }) {
  const page = props.page;
  const store = page.store;
  return <Scroll class="shrink-0" style={{ width: os === "windows" ? 280 : os === "linux" ? 272 : 248 }}>
    <View style={{ gap: os === "windows" ? 12 : 14, paddingLeft: os === "windows" ? metrics.page : 16, paddingTop: os === "macos" ? 58 : os === "windows" ? 32 : 16, paddingBottom: 24 }}>
      <Section id="plan-list" title={t.plansTitle} note={templateNote(page) || undefined} list
        actions={<IconButton id="plan-new" label={t.newPlan} icon="plus" tone="accent" onPress={() => page.naming.set("new")} />}>
        <Each of={sortedPlans(page)} key={plan => plan.id}>{plan =>
          <Row id={`plan-${plan().id}`} title={page.nameOf(plan().id)} subtitle={planNote(page, plan())}
            leading={<ColorTile path={planLook(plan()).path} tint={planLook(plan()).tint} size={os === "macos" ? 20 : 24} />}
            describe={[page.nameOf(plan().id), planNote(page, plan()), store.current() === plan().id ? t.current : ""].filter(Boolean).join("，")}
            onPress={() => page.use(plan().id)} onContextMenu={() => void Menu.popup(planItems(page, plan().id))}>
            <View style={{ width: 16 }}><If when={store.current() === plan().id}><Icon name="check" size={14} tone="accent" /></If></View>
          </Row>
        }</Each>
      </Section>
      <If when={!chosenProfile()}><Label size="small" tone="muted">{t.noSubscription}</Label></If>
    </View>
  </Scroll>;
}
