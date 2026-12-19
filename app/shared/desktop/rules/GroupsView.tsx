import { Scroll, View } from "nsh";
import { Menu, type MenuItem } from "nsh/desktop";
import { Icon, Label, Section, os } from "../../../ui/Desktop";
import { createReorder, createScroller, tableRow, TableRow, type Scroller } from "../../../ui/DesktopReorder";
import { isAutomatic } from "../../home/layout";
import { groupUse } from "../../ruleLook";
import { zh } from "../../zh";
import { baseGroups, groupName } from "../../fixtures/rules";
import type { Group } from "../../state/plans";
import type { RulesPage } from "./state";
import { t } from "./strings";

export function GroupsView(props: { page: RulesPage }) {
  const scroller = createScroller();
  return <View class="flex-1 min-h-0">
    <Scroll ref={scroller.ref} onScroll={scroller.onScroll} class="flex-1">
      <View style={{ gap: os === "windows" ? 20 : 16, paddingBottom: 24 }}>
        <PlanGroups page={props.page} scroller={scroller} />
      </View>
    </Scroll>
  </View>;
}

function PlanGroups(props: { page: RulesPage; scroller: Scroller }) {
  const page = props.page;
  const store = page.store;
  const base = () => store.plan().groups.filter(group => baseGroups.includes(group.key));
  const services = () => store.plan().groups.filter(group => !baseGroups.includes(group.key));
  return <>
    <GroupList page={page} title={t.base} list={base} scroller={props.scroller} />
    <If when={services().length}><GroupList page={page} title={t.services} list={services} scroller={props.scroller} /></If>
  </>;
}

function GroupList(props: { page: RulesPage; title: string; list: () => Group[]; scroller: Scroller }) {
  const page = props.page;
  const store = page.store;
  const order = createReorder({ height: () => tableRow, count: () => props.list().length, scroller: props.scroller,
    move: (from, to) => store.moveGroup(props.list()[from].name, props.list()[to].name) });
  function items(name: string): MenuItem[] {
    const uses = store.uses(name);
    return [
      { label: t.edit, onSelect: () => page.group.set({ name }) },
      { type: "separator" },
      { label: uses ? t.deleteInUse(uses) : t.delete, destructive: true, disabled: uses > 0, onSelect: () => page.deleteGroup(name) },
    ];
  }
  const shift = (at: number, by: number) => {
    const list = props.list();
    const to = at + by;
    if (to >= 0 && to < list.length) store.moveGroup(list[at].name, list[to].name);
  };
  return <Section title={props.title} list>
    <Each of={props.list()} key={group => group.name}>{(group, index) => {
      const use = () => groupUse(group().name);
      return <TableRow id={`group-${group().name}`} label={[groupName(group().name), use().detail].join("，")} onPress={() => order.press(() => page.groupShown.set(group().name))}
        onContextMenu={e => void Menu.popup(items(group().name), e.pagePosition)}
        drag={order.row(index)} lifted={order.lifted(index())} offset={order.offset(index())} animate={order.dragging()}
        actions={[{ name: "up", label: t.up }, { name: "down", label: t.down }]}
        onAction={name => shift(index(), name === "up" ? -1 : 1)}
        trailing={<Icon name="chevronRight" size={os === "linux" ? 16 : 13} tone="muted" />}>
        <If when={os !== "macos"}><Icon name={isAutomatic(use().kind) ? "gauge" : "layers"} size={16} tone="muted" /></If>
        <View class="flex-1 min-w-0" style={{ gap: 2 }}>
          <Label lines={1}>{groupName(group().name)}</Label>
          <Label size="small" tone="muted" lines={1}>{use().detail}</Label>
        </View>
        <If when={use().latency !== undefined}><Label size="small" tone={delayTone(use().latency)}>{use().latency === null ? zh.timeout : `${use().latency} ms`}</Label></If>
      </TableRow>;
    }}</Each>
  </Section>;
}

const delayTone = (value: number | null | undefined) => value === null || (value ?? 0) > 300 ? "destructive" : (value ?? 0) >= 100 ? "warning" : "success";
