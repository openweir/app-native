import { computed, Scroll, Text, View } from "nsh";
import { Menu, type MenuItem } from "nsh/desktop";
import { Icon, Label, Row, Section, os } from "../../../ui/Desktop";
import { createReorder, createScroller, tableRow, TableRow } from "../../../ui/DesktopReorder";
import { SearchField } from "../../../ui/DesktopSearch";
import type { IconName } from "../../../ui/icons";
import { ruleName } from "../../fixtures/rules";
import { kindText, ruleSummary } from "../../ruleLook";
import { readProbe, testRules } from "../../ruleMatch";
import { networkStore } from "../../state/networks";
import { outbounds, type Rule } from "../../state/plans";
import { targetName } from "./dialogs";
import type { RulesPage } from "./state";
import { t } from "./strings";

const kindIcons: Record<string, IconName> = { "RULE-SET": "layers", DOMAIN: "globe", "DOMAIN-SUFFIX": "globe", "DOMAIN-KEYWORD": "search",
  "IP-CIDR": "network", "IP-CIDR6": "network", GEOIP: "globe", "DST-PORT": "server", "PROCESS-NAME": "monitor", MATCH: "lock" };

export const ruleTargets = (page: RulesPage, current: string) => [...page.store.plan().groups.map(group => group.name), ...networkStore.targets(current), ...outbounds];

export function ruleItems(page: RulesPage, index: number, open: () => void): MenuItem[] {
  const rule = page.store.plan().rules[index];
  if (!rule) return [];
  const fixed = rule.kind === "MATCH";
  return [
    { label: t.edit, onSelect: open },
    { label: t.routeTo, submenu: ruleTargets(page, rule.target).map(id => ({ label: targetName(id), checked: rule.target === id,
      onSelect: () => page.routeRule(index, id) })) },
    !fixed && { type: "separator" },
    !fixed && { label: t.copyRule, onSelect: () => page.duplicateRule(index) },
    !fixed && { label: t.delete, destructive: true, onSelect: () => page.deleteRule(index) },
  ].filter(Boolean) as MenuItem[];
}

function RuleText(props: { rule: Rule; hit: boolean }) {
  return <>
    <If when={os !== "macos"}><Icon name={kindIcons[props.rule.kind] ?? "layers"} size={16} tone={props.hit ? "accent" : "muted"} /></If>
    <View class="flex-1 min-w-0" style={{ gap: 2 }}>
      <Label lines={1}>{ruleName(props.rule)}</Label>
      <If when={props.hit} else={<Label size="small" tone="muted" lines={1}>{ruleSummary(props.rule)}</Label>}>
        <Label size="small" tone="muted" lines={1}><Text class="text-accent-foreground">{t.hitWord}</Text>{` · ${ruleSummary(props.rule)}`}</Label>
      </If>
    </View>
  </>;
}

export function RulesView(props: { page: RulesPage }) {
  const page = props.page;
  const store = page.store;
  const scroller = createScroller();
  const rules = () => store.plan().rules;
  const last = () => rules().length - 1;
  const probe = computed(() => readProbe(page.query()));
  const hit = computed(() => probe() ? testRules(probe()!, rules()) : null);
  const missed = () => hit() !== null && hit() === last();
  const text = () => page.query().trim().toLowerCase();
  const listed = computed(() => rules().slice(0, -1).map((rule, index) => ({ rule, index }))
    .filter(({ rule }) => !!probe() || !text() || `${ruleName(rule)} ${rule.kind} ${rule.value} ${targetName(rule.target)} ${rule.target}`.toLowerCase().includes(text())));
  const draggable = () => !text();
  const order = createReorder({ height: () => tableRow, count: last, scroller, enabled: draggable, move: (from, to) => store.moveRule(from, to) });
  const open = (index: number) => page.rule.set({ index });
  const fallback = () => rules()[last()];
  const menu = (index: number) => (e: { pagePosition: { x: number; y: number } }) => void Menu.popup(ruleItems(page, index, () => open(index)), e.pagePosition);
  const shift = (index: number, by: number) => {
    const to = index + by;
    if (draggable() && to >= 0 && to < last()) store.moveRule(index, to);
  };
  const chevron = () => <Icon name="chevronRight" size={os === "linux" ? 16 : 13} tone="muted" />;
  return <View class="flex-1 min-h-0" style={{ gap: os === "macos" ? 10 : 12 }}>
    <SearchField id="rule-search" label={t.find} value={page.query()} onChange={page.query.set} placeholder={t.find} clearLabel={t.clear} />
    <Scroll ref={scroller.ref} onScroll={scroller.onScroll} class="flex-1">
      <View style={{ gap: os === "windows" ? 16 : 12, paddingBottom: 24 }}>
        <If when={probe() && hit() !== null}>
          <Section id="rule-result" list>
            <Row id="rule-result-row" icon="routes" title={`${probe()!.host} ${missed() ? t.missed : t.hitAt(hit()! + 1, ruleName(rules()[hit()!]))}`}
              value={targetName(rules()[hit()!].target)} chevron onPress={() => open(hit()!)} />
          </Section>
          <If when={missed() && !probe()!.ip}>
            <Section id="rule-create" list>
              <Row id="rule-create-row" icon="plus" tone="accent" title={t.createFor(probe()!.host)} subtitle={t.prefilled(kindText("DOMAIN-SUFFIX"))} chevron
                onPress={() => page.rule.set({ index: null, prefill: { kind: "DOMAIN-SUFFIX", value: probe()!.host } })} />
            </Section>
          </If>
        </If>
        <If when={!missed()}>
          <If when={listed().length === 0 && !!text() && !probe()}>
            <View class="items-center" style={{ paddingVertical: 24 }}><Label tone="muted">{t.noMatch}</Label></View>
          </If>
          <If when={listed().length > 0}>
            <Section id="rules-table" list>
              <Each of={listed()} key={item => `${item.index}:${item.rule.kind}:${item.rule.value}`}>{item => {
                const index = () => item().index;
                const rule = () => item().rule;
                const lit = () => hit() === index();
                const summary = () => lit() ? `${t.hitWord} · ${ruleSummary(rule())}` : ruleSummary(rule());
                return <TableRow id={`rule-${index()}`} label={[ruleName(rule()), summary(), targetName(rule().target)].join("，")}
                  onPress={() => order.press(() => open(index()))} onContextMenu={menu(index())}
                  drag={draggable() ? order.row(index) : undefined} lifted={order.lifted(index())} offset={order.offset(index())} animate={order.dragging()}
                  actions={draggable() ? [{ name: "up", label: t.up }, { name: "down", label: t.down }] : undefined}
                  onAction={name => shift(index(), name === "up" ? -1 : 1)}
                  trailing={chevron()}>
                  <RuleText rule={rule()} hit={lit()} />
                  <Label tone={lit() ? "accent" : "muted"} lines={1}>{targetName(rule().target)}</Label>
                </TableRow>;
              }}</Each>
            </Section>
          </If>
          <If when={!text() || !!probe()}>
            <Section id="rule-other" list>
              <TableRow id="rule-other-row" label={[ruleName(fallback()), ruleSummary(fallback()), targetName(fallback().target)].join("，")}
                onPress={() => open(last())} onContextMenu={menu(last())} trailing={chevron()}>
                <RuleText rule={fallback()} hit={false} />
                <Label tone="muted" lines={1}>{targetName(fallback().target)}</Label>
              </TableRow>
            </Section>
          </If>
        </If>
      </View>
    </Scroll>
  </View>;
}
