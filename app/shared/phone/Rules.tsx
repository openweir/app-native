import { signal, Text, token, View } from "nsh";
import { Input } from "nsh/base";
import { Glyph } from "../../ui/Controls";
import { Cell, CollapsingPage, glyphs, Group, IconTile, ModeSwitch } from "../../ui/Mobile";
import {
  fallbackTarget, matchHost, planGroups, planRules, subscriptionGroups, subscriptionRuleCount, subscriptionRules,
} from "../fixtures/rules";

// The phone 规则 tab (iOS 规则 board), read-only in v1 (D24): 我的方案 is the default plan — its
// rules top to bottom with a host to test against, and its strategy groups — and 订阅自带 shows
// what the subscription ships. Editing, reordering and new plans come in v1.x.

const t = {
  title: "规则", builtin: "订阅自带", mine: "我的方案", plan: "方案", defaultPlan: "默认方案", rules: "规则", groups: "策略组",
  test: "输入网址测试分流", hit: (rule: string, target: string) => `命中「${rule}」→ ${target}`, search: "搜索规则",
  other: "其他流量", otherNote: "以上规则都不匹配时 · 固定在最后", readOnly: "v1 使用默认方案；编辑、排序和新建方案在后续版本开放",
  sections: { builtin: "内置", regions: "地区", custom: "自建" } as Record<string, string>,
  using: "使用「Clash 配置」自带的规则 · 只读", groupCount: (count: number) => `策略组 · ${count} 个`,
  ruleCount: (count: number) => `规则 · ${count} 条`, more: (count: number) => `还有 ${count} 条`,
};

export function PhoneRules(props: { bottom: number }) {
  const source = signal<"builtin" | "mine">("mine");
  const view = signal<"rules" | "groups">("rules");
  const host = signal("");
  const query = signal("");
  const result = () => matchHost(host());
  const shown = () => planRules.filter(rule => `${rule.name}${rule.matcher}${rule.target}`.toLowerCase().includes(query().trim().toLowerCase()));
  return <CollapsingPage title={t.title} bottom={props.bottom}>
    <View class="mx-4 mb-3"><ModeSwitch label={t.title} options={{ builtin: t.builtin, mine: t.mine }} value={source()} disabled={false}
      choose={value => source.set(value)} /></View>

    <If when={source() === "mine"} else={
      <View>
        <Text class="text-muted-foreground text-[13px] mx-5 mb-3">{t.using}</Text>
        <Group title={t.groupCount(subscriptionGroups.length)}>
          <Each of={subscriptionGroups}>{(group, index) =>
            <Cell title={group().name} value={`${group().kind} · ${group().members} 个成员`} divider={index() > 0} />
          }</Each>
        </Group>
        <Group title={t.ruleCount(subscriptionRuleCount)} note={t.more(subscriptionRuleCount - subscriptionRules.length)}>
          <Each of={[...subscriptionRules]}>{(rule, index) =>
            <View class="flex-row items-center gap-3 px-4 min-h-10">
              <If when={index() > 0}><View class="absolute top-0 right-0 left-4 h-[0.5px] bg-separator" /></If>
              <Text class="flex-1 text-foreground text-[13px] font-mono line-clamp-1">{rule()[0]}</Text>
              <Text class="text-muted-foreground text-[13px]">{rule()[1]}</Text>
            </View>
          }</Each>
        </Group>
      </View>
    }>
      <View class="mx-4 mb-3 flex-row items-center gap-2">
        <View class="h-9 px-3 rounded-full bg-field flex-row items-center gap-1.5">
          <Text class="text-muted-foreground text-[14px]">{t.plan}</Text>
          <Text class="text-foreground text-[14px] font-semibold">{t.defaultPlan}</Text>
        </View>
        <View class="flex-1"><ModeSwitch label={t.plan} options={{ rules: t.rules, groups: t.groups }} value={view()} disabled={false}
          choose={value => view.set(value)} /></View>
      </View>

      <If when={view() === "rules"} else={
        <Each of={["builtin", "regions", "custom"]}>{section =>
          <Group title={t.sections[section()]}>
            <Each of={planGroups.filter(group => group.section === section())}>{(group, index) =>
              <Cell title={group().name} note={`${group().kind} · ${group().detail}${group().warning ? ` · ${group().warning}` : ""}`} divider={index() > 0}
                tile={<IconTile path={section() === "regions" ? glyphs.globe : glyphs.branch} tint={token(group().tint)} />} />
            }</Each>
          </Group>
        }</Each>
      }>
        <View class="mx-4 mb-3 rounded-2xl bg-list px-4 py-2.5 gap-1.5">
          <View class="flex-row items-center gap-2">
            <Glyph path={glyphs.forward} size={15} weight={2.4} color={token("accent-foreground")} />
            <Input class="flex-1 h-9 text-foreground text-[16px] font-mono" accessibilityLabel={t.test} placeholder={t.test}
              keyboardType="url" autoCapitalize="none" value={host()} onChange={({ value }) => host.set(value)} />
          </View>
          <If when={result()}>
            <Text class="text-success text-[13px]">{t.hit(result()!.rule, result()!.target)}</Text>
          </If>
        </View>
        <View class="mx-4 mb-3 h-9 rounded-full bg-field flex-row items-center pl-3 gap-2">
          <Glyph path={glyphs.search} size={17} weight={2.2} color={token("muted-foreground")} />
          <Input class="flex-1 h-9 text-foreground text-[17px]" accessibilityLabel={t.search} placeholder={t.search}
            value={query()} onChange={({ value }) => query.set(value)} />
        </View>
        <Group note={t.readOnly}>
          <Each of={shown()}>{(rule, index) =>
            <View class="flex-row items-center gap-3 px-4 py-2.5" classList={{ "bg-chip-on": result()?.rule === rule().name }}>
              <If when={index() > 0}><View class="absolute top-0 right-0 left-4 h-[0.5px] bg-separator" /></If>
              <View class="flex-1 gap-0.5">
                <Text class="text-foreground text-[16px] font-semibold">{rule().name}</Text>
                <Text class="text-muted-foreground text-[12px] font-mono line-clamp-1">{rule().matcher}</Text>
              </View>
              <Text class="text-muted-foreground text-[14px]">{rule().target}</Text>
            </View>
          }</Each>
          <View class="flex-row items-center gap-3 px-4 py-2.5" classList={{ "bg-chip-on": result()?.rule === t.other }}>
            <View class="absolute top-0 right-0 left-4 h-[0.5px] bg-separator" />
            <View class="flex-1 gap-0.5">
              <Text class="text-foreground text-[16px] font-semibold">{t.other}</Text>
              <Text class="text-muted-foreground text-[12px]">{t.otherNote}</Text>
            </View>
            <Text class="text-muted-foreground text-[14px]">{fallbackTarget}</Text>
          </View>
        </Group>
      </If>
    </If>
  </CollapsingPage>;
}
