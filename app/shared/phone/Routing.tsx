import { cleanup, signal, token, View } from "nsh";
import { ContextMenu } from "nsh/base";
import { Glyph } from "../../ui/Controls";
import { feel } from "../../ui/feel";
import { createFeedback, Feedback } from "../../ui/Feedback";
import { BarAction, Cell, CollapsingPage, ConfirmSheet, GlassButton, glyphs, Group, IconTile, ModeSwitch, PageFoot, PageTail } from "../../ui/Mobile";
import type { Skin } from "../../ui/skin";
import { LiveGroupPage } from "../home/LiveNodes";
import { NodeGroupPage } from "../home/MobileNodes";
import type { HomeState } from "../state";
import { planStore, type Rule } from "../state/plans";
import { bilingual, language } from "../strings/feedback";
import { zh } from "../zh";
import { GroupsList, namingPlan, PlanCell, planNote, PlanTile, planTitle, routingText as words, ruleFeedback, RulesList, type PlanNaming } from "./Rules";

const t = bilingual({
  zh: {
    duplicate: "复制", rename: "重命名和图标", checkTemplate: "检查模板更新", checking: "正在检查…", reset: "恢复默认", remove: "删除",
    templateChecking: "正在检查分流模板的更新…", templateLatest: "分流模板已是最新。", templateUpdated: (date: string) => `分流模板已更新到 ${date}。`, templateFailed: "暂时无法检查，请稍后再试。",
    resetTitle: "恢复默认方案？", resetNote: "默认方案会回到内置分流模板，你做的修改会丢失。", removeTitle: (name: string) => `删除「${name}」？`, removeNote: "删除后改用默认方案。",
    removePlan: "删除方案", cancel: "取消", inUse: "当前", editGroup: "编辑策略组",
  },
  en: {
    duplicate: "Duplicate", rename: "Rename and Icon", checkTemplate: "Check for Template Update", checking: "Checking…", reset: "Restore Default", remove: "Delete",
    templateChecking: "Checking for a newer routing template…", templateLatest: "The routing template is up to date.", templateUpdated: (date: string) => `The routing template was updated to ${date}.`, templateFailed: "Couldn’t check right now. Try again later.",
    resetTitle: "Restore the Default Plan?", resetNote: "The default plan goes back to the built-in routing template and your changes are lost.", removeTitle: (name: string) => `Delete “${name}”?`, removeNote: "The default plan is used instead.",
    removePlan: "Delete Plan", cancel: "Cancel", inUse: "Current", editGroup: "Edit Group",
  },
});

const segment = signal<"rules" | "groups">("rules");

export function RoutingTab(props: {
  bottom: number; skin: Skin; namePlan: (mode: PlanNaming) => void; openPlan: (id: string) => void;
  openRule?: (index: number | null) => void; ruleFor?: (prefill: Partial<Rule>) => void;
  openGroup?: (name: string) => void; editGroup?: (name: string | null) => void;
}) {
  const store = planStore;
  const add = () => segment() === "rules" ? props.openRule?.(null) : props.editGroup?.(null);
  const feedback = createFeedback();
  ruleFeedback.set(feedback);
  cleanup(() => { if (ruleFeedback() === feedback) ruleFeedback.set(null); });
  return <View class="flex-1 bg-background">
    <CollapsingPage title={zh.tabs[1]} bottom={props.bottom} actions={
      <If when={!store.readOnly()} else={<BarAction testID="duplicate-plan" label={t.duplicate} onPress={() => props.namePlan("duplicate")} />}>
        <GlassButton testID="rules-add" label={segment() === "rules" ? words.newRule : words.newGroup} round onPress={add}>
          <Glyph path={glyphs.plus} size={22} weight={2.2} color={token("foreground")} />
        </GlassButton>
      </If>
    }>
      <PlanCell open={() => props.openPlan(store.current())} />
      <View class="mx-4 mb-4">
        <ModeSwitch label={words.plan} value={segment()} disabled={false} choose={value => segment.set(value)}
          options={{ rules: words.rules(store.plan().rules.length), groups: words.groups(store.plan().groups.length) }} />
      </View>
      <If when={segment() === "rules"} else={<GroupsList open={name => props.openGroup?.(name)} />}>
        <RulesList openRule={index => props.openRule?.(index)} ruleFor={prefill => props.ruleFor?.(prefill)} />
      </If>
    </CollapsingPage>
    <PageFoot bottom={props.bottom}>
      <Feedback skin={props.skin} state={feedback} language={language()} />
    </PageFoot>
  </View>;
}

/** The plans: a tap uses one, its menu copies, renames, checks or deletes it. */
export function PlanPage(props: { back: () => void; bottom: number; namePlan: (mode: PlanNaming) => void }) {
  const store = planStore;
  const confirming = signal<{ kind: "reset" | "remove"; id: string } | null>(null);
  const check = () => store.templateCheck();
  const note = () => ({ idle: undefined, checking: t.templateChecking, latest: t.templateLatest,
    updated: t.templateUpdated(store.templateDate()), failed: t.templateFailed })[check()];
  const name = (mode: PlanNaming, id: string) => { namingPlan.set(id); props.namePlan(mode); };
  const ordered = () => [...store.plans().filter(plan => !plan.readOnly), ...store.plans().filter(plan => plan.readOnly)];
  function select(id: string, action: string) {
    const plan = store.plans().find(item => item.id === id);
    if (!plan) return;
    if (action === "duplicate") name("duplicate", id);
    else if (action === "rename") name("rename", id);
    else if (action === "check") void store.checkTemplate();
    else if (action === "reset" || action === "remove") confirming.set({ kind: action, id });
  }
  const confirmed = () => store.plans().find(plan => plan.id === confirming()?.id);
  function confirm() {
    const chosen = confirming();
    confirming.set(null);
    if (!chosen) return;
    if (chosen.kind === "reset") return void store.reset();
    store.view(chosen.id);
    void store.removePlan();
    store.view(null);
  }
  return <View class="flex-1 bg-background">
    <CollapsingPage title={words.plans} back={props.back} bottom={props.bottom} actions={
      <GlassButton testID="plan-new" label={words.newPlan} round onPress={() => { namingPlan.set(null); props.namePlan("new"); }}>
        <Glyph path={glyphs.plus} size={22} weight={2.2} color={token("foreground")} />
      </GlassButton>
    }>
      <Group note={note()}>
        <Each of={ordered()} key={plan => plan.id}>{(plan, index) => {
          const chosen = () => store.current() === plan().id;
          const items = () => [
            { id: "duplicate", label: t.duplicate, icon: "plus.square.on.square" },
            ...(!plan().builtin && !plan().readOnly ? [{ id: "rename", label: t.rename, icon: "pencil" }] : []),
            ...(plan().builtin ? [{ id: "check", label: check() === "checking" ? t.checking : t.checkTemplate, icon: "arrow.triangle.2.circlepath" }] : []),
            ...(plan().builtin && store.modified() ? [{ id: "reset", label: t.reset, icon: "arrow.uturn.backward", destructive: true }] : []),
            ...(!plan().builtin && !plan().readOnly ? [{ id: "remove", label: t.remove, icon: "trash", destructive: true }] : []),
          ];
          return <ContextMenu title={planTitle(plan())} items={items()} onSelect={({ id }) => select(plan().id, id)}
            trigger={<Cell testID={`plan-${plan().id}`} title={planTitle(plan())} note={planNote(plan())} tile={<PlanTile plan={plan()} />} divider={index() > 0}
              selected={chosen()} label={[planTitle(plan()), planNote(plan()), chosen() ? t.inUse : ""].filter(Boolean).join("，")}
              onPress={() => { if (!chosen()) { feel.select(); void store.use(plan().id); } }}
              trailing={<View class="w-5 items-center"><If when={chosen()}><Glyph path={glyphs.check} size={18} weight={2.6} color={token("primary")} /></If></View>} />} />;
        }}</Each>
      </Group>
    </CollapsingPage>
    <ConfirmSheet open={confirming()?.kind === "reset"} title={t.resetTitle} message={t.resetNote} icon={glyphs.refresh} destructive
      confirm={t.reset} cancel={t.cancel} onClose={() => confirming.set(null)} onConfirm={confirm} />
    <ConfirmSheet open={confirming()?.kind === "remove"} title={t.removeTitle(planTitle(confirmed()))} message={t.removeNote} icon={glyphs.trash} destructive
      confirm={t.removePlan} cancel={t.cancel} onClose={() => confirming.set(null)} onConfirm={confirm} />
  </View>;
}

/** The group the rules page opened: the node panel's own group page, with a last row to edit the group. */
export const shownGroup = signal("");

const sampleGroups: Record<string, number> = { Proxy: 0, Auto: 1, Streaming: 2, "AI Suite": 3, Domestic: 4 };

export function PlanGroupPage(props: { home: HomeState; back: () => void; bottom: number; editGroup: (name: string | null) => void }) {
  const name = shownGroup();
  const readOnly = planStore.readOnly();
  const tail = () => <If when={!readOnly}>
    <Group class="mt-1">
      <Cell testID="edit-group" title={t.editGroup} chevron onPress={() => props.editGroup(name)} tile={<IconTile path={glyphs.pencil} tint={token("tile-orange")} />} />
    </Group>
  </If>;
  return <PageTail.Provider value={tail}>
    <If when={props.home.isLive()} else={
      <NodeGroupPage home={props.home} group={sampleGroups[planStore.plan().groups.find(group => group.name === name)?.key ?? name] ?? 0} back={props.back} bottom={props.bottom} />
    }>
      <LiveGroupPage home={props.home} name={name} back={props.back} bottom={props.bottom} />
    </If>
  </PageTail.Provider>;
}
