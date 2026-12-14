import { ContextMenu } from "nsh/base";
import { fileLine } from "../traffic";
import { cleanup, signal, Text, token, View } from "nsh";
import { Glyph } from "../../ui/Controls";
import { cardLayout, CardHead, Chip, SwipeRow, Cell, type Choice, CollapsingPage, ConfirmSheet, GlassButton, glyphs, Group, ListRow, ModeSwitch } from "../../ui/Mobile";
import { PaneSelection } from "../../ui/Material";
import { groupName, ruleDetail, ruleName } from "../fixtures/rules";
import { planStore, SUBSCRIPTION } from "../state/plans";
import { zh } from "../zh";
import { GroupsSection, ownRules, routingText as t, RulesSection, type PlanNaming } from "./Rules";

// 规则, the second tab (D47, D49): the plans as cards, as 订阅 lists its subscriptions. 默认, the
// subscription's own rules when it brings some, then the user's plans. A tap uses a plan (for the
// subscription in use, D43); its chevron opens it onto its rules; ⓘ opens its page, where it is edited.
export function RoutingTab(props: {
  bottom: number; namePlan: (mode: PlanNaming) => void; openPlan: (id: string) => void;
}) {
  const store = planStore;
  const open = signal<string[]>([]);
  // Beside its detail pane (a tablet, D186), a plan its long-press menu opens is highlighted, as when its ⓘ opens it.
  const pane = PaneSelection();
  const toggle = (id: string) => open.update(list => list.includes(id) ? list.filter(item => item !== id) : [...list, id]);
  // Each card's line says when its rules last changed and how big they are (D63), as a subscription's
  // card says its traffic; the subscription's own rules go by its name, tagged 订阅 (D64). Where they
  // aren't listed (the business layer while disconnected, or on a device that can't list them, D159)
  // the line says read only.
  const own = () => ownRules();
  const ownStats = () => own().why ? t.readOnly : fileLine(Math.floor(Date.now() / 1000), own().size, t.file);
  /** The plan a long-press asked to delete, until the sheet is answered. */
  const removing = signal<{ id: string; title: string } | null>(null);
  function remove(id: string) {
    store.view(id);
    store.removePlan();
    store.view(null);
  }
  const cards = () => [
    ...store.plans().map(plan => ({ id: plan.id, title: plan.builtin ? t.defaultPlan : plan.name,
      stats: fileLine(store.updatedOf(plan), store.sizeOf(plan), t.file) })),
    ...(store.ownRules() ? [{ id: SUBSCRIPTION, title: store.subscriptionName(), stats: ownStats() }] : []),
  ];
  return <View class="flex-1 bg-background">
    <CollapsingPage title={zh.tabs[1]} bottom={props.bottom} refresh={() => store.checkTemplate()} actions={
      <GlassButton label={t.newPlan} round onPress={() => props.namePlan("new")}>
        <Glyph path={glyphs.plus} size={22} weight={2.2} color={token("foreground")} />
      </GlassButton>
    }>
      <View class="mb-4">
        <Each of={cards()} key={card => card.id}>{(card, index) =>
          <Group class="mb-3" title={index() === 0 ? t.planGroup : undefined}>
            {/* Long-press (D67): use it, edit it, or delete one of your own (after asking). */}
            <ContextMenu title={card().title} items={[
              ...(store.current() === card().id ? [] : [{ id: "use", label: t.use, icon: "checkmark.circle" }]),
              { id: "edit", label: t.edit, icon: "pencil" },
              ...(card().id === "default" || card().id === SUBSCRIPTION ? [] : [{ id: "remove", label: t.remove, icon: "trash", destructive: true }]),
            ]} onSelect={({ id }) => id === "use" ? store.use(card().id) : id === "edit" ? (pane?.choose(card().title), props.openPlan(card().id)) : removing.set(card())}
              trigger={<SwipeRow remove={card().id === "default" || card().id === SUBSCRIPTION ? undefined : () => removing.set(card())}>
                <CardHead title={card().title} stats={card().stats} chosen={store.current() === card().id} chosenLabel={t.inUse}
                  opened={open().includes(card().id)} toggle={() => toggle(card().id)} choose={() => store.use(card().id)}
                  open={() => props.openPlan(card().id)} openLabel={t.edit}
                  tags={card().id === SUBSCRIPTION ? <Chip label={t.subscriptionTag} small /> : undefined} />
              </SwipeRow>} />
            <If when={open().includes(card().id)}>
              <If when={card().id === SUBSCRIPTION} else={
                <Each of={store.rulesOf(card().id)}>{rule =>
                  <ListRow title={ruleName(rule())} detail={ruleDetail(rule())} inset={cardLayout.text} right={cardLayout.right + 2} divider compact
                    trailing={<Text class="text-muted-foreground text-[13px] line-clamp-1 max-w-[40%]">{groupName(rule().target)}</Text>} />
                }</Each>
              }>
                <If when={!own().why} else={<ListRow title={own().why?.title ?? ""} detail={own().why?.note} inset={cardLayout.text} right={cardLayout.right + 2} divider compact />}>
                  <Each of={own().rows}>{rule =>
                    <ListRow title={rule().line} inset={cardLayout.text} right={cardLayout.right + 2} divider compact
                      trailing={<Text class="text-muted-foreground text-[13px] line-clamp-1 max-w-[40%]">{rule().target}</Text>} />
                  }</Each>
                </If>
              </If>
            </If>
          </Group>
        }</Each>
      </View>
    </CollapsingPage>
    <ConfirmSheet open={!!removing()} title={removing() ? t.removeTitle(removing()!.title) : ""} message={t.removeNote} icon={glyphs.trash} destructive
      confirm={t.remove} cancel={t.cancel} onClose={() => removing.set(null)}
      onConfirm={() => { const gone = removing(); removing.set(null); if (gone) remove(gone.id); }} />
  </View>;
}

/** A plan's page, from its card's ⓘ (D49): its rules and policy groups, edited here (each opening its
 * editor), then what can be done with the plan itself. The subscription's own rules only show. */
export function PlanPage(props: {
  id: string; back: () => void; bottom: number; choose: (request: Choice) => void;
  openRule: (index: number | null) => void; openGroup: (name: string | null) => void; namePlan: (mode: PlanNaming) => void;
}) {
  const store = planStore;
  store.view(props.id);
  cleanup(() => store.view(null));
  const tab = signal<"rules" | "groups">("rules");
  const own = () => props.id === SUBSCRIPTION;
  const plan = () => store.plans().find(item => item.id === props.id);
  const title = () => own() ? store.subscriptionName() : plan()?.builtin ? t.defaultPlan : plan()?.name ?? "";
  const confirming = signal<"reset" | "remove" | null>(null);
  const check = () => store.templateCheck();
  return <View class="flex-1 bg-background">
    <CollapsingPage title={title()} back={props.back} bottom={props.bottom} actions={
      <If when={!own()}>
        <GlassButton label={tab() === "rules" ? t.newRule : t.newGroup} round
          onPress={() => tab() === "rules" ? props.openRule(null) : props.openGroup(null)}>
          <Glyph path={glyphs.plus} size={22} weight={2.2} color={token("foreground")} />
        </GlassButton>
      </If>
    }>
      <View class="mx-4 mb-4"><ModeSwitch label={title()} value={tab()} disabled={false} choose={value => tab.set(value)}
        options={{ rules: t.rules, groups: t.groups }} /></View>
      <If when={tab() === "rules"}><RulesSection openRule={index => props.openRule(index)} /></If>
      <If when={tab() === "groups"}><GroupsSection openGroup={name => props.openGroup(name)} /></If>
      <If when={!own()}>
        <Group note={plan()?.builtin ? ({ idle: t.templateNote, checking: t.templateChecking, latest: t.templateLatest,
          updated: t.templateUpdated(store.templateDate()), failed: t.templateFailed })[check()] : undefined}>
          <If when={plan()?.builtin}>
            <Cell title={check() === "checking" ? t.checking : t.checkTemplate} accent disabled={check() === "checking"} onPress={() => void store.checkTemplate()} />
          </If>
          <Cell title={t.duplicate} accent divider={!!plan()?.builtin} onPress={() => props.namePlan("duplicate")} />
          <If when={!plan()?.builtin}><Cell title={t.rename} accent divider onPress={() => props.namePlan("rename")} /></If>
          <If when={plan()?.builtin && store.modified()}><Cell title={t.reset} accent divider onPress={() => confirming.set("reset")} /></If>
        </Group>
        <If when={!plan()?.builtin}><Group><Cell title={t.remove} destructive onPress={() => confirming.set("remove")} /></Group></If>
      </If>
    </CollapsingPage>
    <ConfirmSheet open={confirming() === "reset"} title={t.resetTitle} message={t.resetNote} icon={glyphs.refresh} destructive
      confirm={t.reset} cancel={t.cancel} onClose={() => confirming.set(null)} onConfirm={() => { confirming.set(null); store.reset(); }} />
    <ConfirmSheet open={confirming() === "remove"} title={t.removeTitle(title())} message={t.removeNote} icon={glyphs.trash} destructive
      confirm={t.remove} cancel={t.cancel} onClose={() => confirming.set(null)} onConfirm={() => { confirming.set(null); store.removePlan(); props.back(); }} />
  </View>;
}

