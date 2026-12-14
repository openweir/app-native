import { batch, Scroll, signal, View } from "nsh";
import { Menu, type MenuItem } from "nsh/desktop";
import { Button, Empty, Icon, Label, MenuButton, Section, Select, os } from "../../../ui/Desktop";
import type { IconName } from "../../../ui/icons";
import { createReorder, createScroller, tableRow, TableRow } from "../../../ui/DesktopReorder";
import { Banner, BannerText } from "../../../ui/DesktopInputs";
import { SearchField } from "../../../ui/DesktopSearch";
import { ruleName, subscriptionRuleCount, subscriptionRules } from "../../fixtures/rules";
import type { Rule } from "../../state/plans";
import { targetName } from "./dialogs";
import { createKernelTest, kernelTests, liveRules } from "./live";
import { readProbe, testRules } from "./match";
import type { RulesPage } from "./state";
import { t } from "./strings";

// 规则 of the plan shown: a test box (a website or an address, and the rule it meets first), a search
// and a target filter, then the rules top to bottom in one table. A row's grip drags it (D39; not while
// filtered), its menu edits, moves or deletes it, and 其他流量 stays last with its policy at its end. The
// subscription's own rules (read only) are the table as the kernel writes them.

const kindIcons: Record<string, IconName> = { "RULE-SET": "layers", DOMAIN: "globe", "DOMAIN-SUFFIX": "globe", "DOMAIN-KEYWORD": "search",
  "IP-CIDR": "network", "IP-CIDR6": "network", GEOIP: "globe", "DST-PORT": "server", "PROCESS-NAME": "monitor", MATCH: "lock" };
/** A rule's kind in words, beside its name (目标端口 22 says it already). */
const kindName = (rule: Rule) => rule.kind === "MATCH" ? t.fixed : t.kinds[rule.kind] ?? rule.kind;
/** A rule as the kernel writes it, for the mono line under its name. */
export const ruleLine = (rule: Rule) => rule.kind === "MATCH" ? "MATCH" : `${rule.kind} ${rule.value}${rule.noResolve ? " · no-resolve" : ""}`;
/** The subscription's own rules, read into rules the tester can try: the running kernel's on the business
 * layer (D163), the sample subscription's otherwise. */
const ownRules = (): Rule[] => kernelTests() ? liveRules() : subscriptionRules.map(([line, target]) => {
  const [kind, value = "", option] = line.split(",");
  return { kind, value, target, noResolve: option === "no-resolve" || undefined };
});

export function RulesView(props: { page: RulesPage }) {
  const page = props.page;
  const store = page.store;
  const probeText = signal("");
  const query = signal("");
  const target = signal("*");
  const scroller = createScroller();
  const rules = () => page.own() ? ownRules() : store.plan().rules;
  const probe = () => readProbe(probeText());
  // The subscription's own rules on the business layer: the kernel says which one a destination meets.
  const kernel = createKernelTest(() => page.own() && kernelTests() ? probe() : null);
  const hit = () => {
    if (!probe()) return null;
    if (!page.own() || !kernelTests()) return testRules(probe()!, rules());
    // The kernel's index is into the running configuration's rules: none to point at while it is stopped.
    const index = kernel()?.index;
    return index !== undefined && index < rules().length ? index : null;
  };
  const filtered = () => !!query().trim() || target() !== "*";
  const shown = () => {
    const words = query().trim().toLowerCase();
    return rules().map((rule, index) => ({ rule, index })).filter(({ rule }) => (target() === "*" || rule.target === target())
      && (!words || `${ruleName(rule)} ${rule.kind} ${rule.value} ${targetName(rule.target)} ${rule.target}`.toLowerCase().includes(words)));
  };
  const targets = () => [{ value: "*", label: t.allTargets }, ...[...new Set(rules().map(rule => rule.target))].map(id => ({ value: id, label: targetName(id) }))];
  const last = () => store.plan().rules.length - 1;
  const order = createReorder({ height: () => tableRow, count: () => last(), scroller, enabled: () => !filtered() && !page.own(),
    move: (from, to) => store.moveRule(from, to) });
  const clearFilters = () => batch(() => { query.set(""); target.set("*"); });
  /** Scrolls the table to the rule the test met (clearing filters that hide it). */
  function reveal() {
    const index = hit();
    if (index === null) return;
    clearFilters();
    scroller.to(Math.max(0, index * tableRow - tableRow * 2));
  }
  function items(index: number): MenuItem[] {
    const rule = store.plan().rules[index];
    if (!rule) return [];
    if (rule.kind === "MATCH") return [{ label: t.edit, onSelect: () => page.rule.set({ index }) }];
    return [
      { label: t.edit, onSelect: () => page.rule.set({ index }) },
      { type: "separator" },
      { label: t.up, disabled: index === 0, onSelect: () => store.moveRule(index, index - 1) },
      { label: t.down, disabled: index >= last() - 1, onSelect: () => store.moveRule(index, index + 1) },
      { label: t.top, disabled: index === 0, onSelect: () => store.moveRule(index, 0) },
      { type: "separator" },
      { label: t.delete, onSelect: () => page.deleteRule(index) },
    ];
  }
  return <View class="flex-1 min-h-0" style={{ gap: os === "macos" ? 10 : 12 }}>
    <View class="flex-row items-center gap-2">
      <SearchField id="rule-tester" label={t.tester} icon="routes" mono value={probeText()} onChange={probeText.set} placeholder={t.testerPlaceholder} clearLabel={t.clear} />
      <SearchField id="rule-search" label={t.search} value={query()} onChange={query.set} placeholder={t.search} width={os === "macos" ? 180 : 200} clearLabel={t.clear} />
      <Select id="rule-target" label={t.target} value={target()} options={targets()} onChange={target.set} width={os === "macos" ? 130 : 150} />
    </View>
    <If when={probeText().trim()}>
      <If when={probe()} else={<Label size="small" tone="muted">{t.badProbe}</Label>}>
        <Banner id="rule-hit" tone="info" action={page.own() ? undefined : { label: t.show, onPress: reveal }} onClose={() => probeText.set("")} close={t.clear}>
          <BannerText>{hit() === null ? "" : t.hit(probe()!.host, hit()! + 1, ruleName(rules()[hit()!]), targetName(rules()[hit()!].target))}</BannerText>
        </Banner>
      </If>
    </If>
    <Scroll ref={scroller.ref} onScroll={scroller.onScroll} class="flex-1">
      <View style={{ paddingBottom: 24 }}>
        <If when={shown().length} else={
          <Empty id="rules-empty" icon="search" title={t.noMatch} body={t.noMatchBody}><Button label={t.clearFilters} onPress={clearFilters} /></Empty>
        }>
          <If when={!page.own()} else={
            <Section title={t.rules} actions={<Label size="small" tone="muted">{kernelTests() ? t.ownRules(ownRules().length, ownRules().length) : t.ownRules(subscriptionRules.length, subscriptionRuleCount)}</Label>} list>
              <Each of={shown()}>{item =>
                <TableRow label={`${ruleLine(item().rule)}，${targetName(item().rule.target)}`} height={os === "linux" ? 44 : 38} hit={hit() === item().index}>
                  <Label mono class="flex-1" lines={1}>{item().rule.kind === "MATCH" ? "MATCH" : [item().rule.kind, item().rule.value, item().rule.noResolve ? "no-resolve" : ""].filter(Boolean).join(",")}</Label>
                  <View style={{ width: 150 }}><Label tone="muted" lines={1}>{item().rule.target}</Label></View>
                </TableRow>
              }</Each>
            </Section>
          }>
            <Section note={filtered() ? t.filtered : t.order} list id="rules-table">
              <Each of={shown()} key={item => item.rule}>{item => {
                const index = () => item().index;
                const rule = () => item().rule;
                const match = () => rule().kind === "MATCH";
                return <TableRow id={`rule-${index()}`} label={`${ruleName(rule())}，${targetName(rule().target)}`} onPress={() => page.rule.set({ index: index() })}
                  onContextMenu={e => void Menu.popup(items(index()), e.pagePosition)} hit={hit() === index()}
                  grip={match() || filtered() ? undefined : order.handle(index)} gripLabel={t.gripOf(ruleName(rule()))}
                  fixed={<Icon name={match() ? "lock" : "grip"} size={14} tone="muted" />}
                  lifted={order.lifted(index())} offset={order.offset(index())} animate={order.dragging()}
                  trailing={<If when={!match()} else={<View style={{ width: os === "macos" ? 28 : os === "windows" ? 32 : 34 }} />}>
                    <MenuButton iconOnly id={`rule-menu-${index()}`} label={t.more(ruleName(rule()))} items={() => items(index())} />
                  </If>}>
                  <If when={os !== "macos"}><Icon name={kindIcons[rule().kind] ?? "layers"} size={16} tone="muted" /></If>
                  <View class="flex-1 min-w-0" style={{ gap: 2 }}>
                    <View class="flex-row items-center gap-2 min-w-0">
                      <Label lines={1} weight={match() ? "medium" : "regular"}>{ruleName(rule())}</Label>
                      <If when={!ruleName(rule()).toLowerCase().startsWith(kindName(rule()).toLowerCase())}><Label size="small" tone="muted" lines={1}>{kindName(rule())}</Label></If>
                    </View>
                    <Label size="small" tone="muted" mono lines={1}>{match() ? t.lastNote : ruleLine(rule())}</Label>
                  </View>
                  <View style={{ width: os === "macos" ? 150 : 170 }}>
                    <If when={match()} else={<Label lines={1}>{targetName(rule().target)}</Label>}>
                      <Select id="match-policy" label={`${ruleName(rule())}，${t.policy}`} value={rule().target} width={os === "macos" ? 140 : 160}
                        options={[...store.plan().groups.map(group => group.name), "DIRECT", "REJECT"].map(id => ({ value: id, label: targetName(id) }))}
                        onChange={value => store.updateRule(index(), { ...rule(), target: value })} />
                    </If>
                  </View>
                </TableRow>;
              }}</Each>
            </Section>
          </If>
        </If>
      </View>
    </Scroll>
  </View>;
}
