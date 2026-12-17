import { Scroll, signal, View } from "nsh";
import { Menu, type MenuItem } from "nsh/desktop";
import { Badge, Button, Icon, Label, Row, Section, os } from "../../../ui/Desktop";
import { createReorder, createScroller, tableRow, TableRow, type Scroller } from "../../../ui/DesktopReorder";
import { isAutomatic } from "../../home/layout";
import { groupUse } from "../../ruleLook";
import { zh } from "../../zh";
import { baseGroups, groupName } from "../../fixtures/rules";
import type { Group } from "../../state/plans";
import { removeNetwork, resetIdentity } from "./dialogs";
import { networkAction, takeNetworkAction } from "./live";
import { networkStore, type Network } from "../../state/networks";
import type { RulesPage } from "./state";
import { t } from "./strings";

export function GroupsView(props: { page: RulesPage }) {
  const page = props.page;
  const width = signal(900);
  const wide = () => width() >= 760;
  const scroller = createScroller();
  return <View class="flex-1 min-h-0" onLayout={({ bounds }) => width.set(bounds.size.width)}>
    <Scroll ref={scroller.ref} onScroll={scroller.onScroll} class="flex-1">
      <View class={wide() ? "flex-row items-start" : ""} style={{ gap: os === "windows" ? 24 : 20, paddingBottom: 24 }}>
        <View class="flex-1 min-w-0" style={{ gap: os === "windows" ? 20 : 16 }}>
          <PlanGroups page={page} scroller={scroller} />
        </View>
        <View style={{ width: wide() ? (os === "macos" ? 300 : 320) : undefined, gap: os === "windows" ? 24 : 20 }}>
          <Networks page={page} />
          <Exits page={page} />
        </View>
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
  const movable = () => !page.readOnly();
  const order = createReorder({ height: () => tableRow, count: () => props.list().length, scroller: props.scroller, enabled: movable,
    move: (from, to) => store.moveGroup(props.list()[from].name, props.list()[to].name) });
  function items(name: string): MenuItem[] {
    const uses = store.uses(name);
    return [
      { label: t.edit, disabled: page.readOnly(), onSelect: () => page.group.set({ name }) },
      { type: "separator" },
      { label: uses ? t.deleteInUse(uses) : t.delete, destructive: true, disabled: page.readOnly() || uses > 0, onSelect: () => page.deleteGroup(name) },
    ];
  }
  const shift = (at: number, by: number) => {
    const list = props.list();
    const to = at + by;
    if (movable() && to >= 0 && to < list.length) store.moveGroup(list[at].name, list[to].name);
  };
  return <Section title={props.title} list>
    <Each of={props.list()} key={group => group.name}>{(group, index) => {
      const use = () => groupUse(group().name);
      return <TableRow id={`group-${group().name}`} label={[groupName(group().name), use().detail].join("，")} onPress={() => page.groupShown.set(group().name)}
        onContextMenu={e => void Menu.popup(items(group().name), e.pagePosition)}
        drag={movable() ? order.row(index) : undefined} lifted={order.lifted(index())} offset={order.offset(index())} animate={order.dragging()}
        actions={movable() ? [{ name: "up", label: t.up }, { name: "down", label: t.down }] : undefined}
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

export function networkLine(network: Network) {
  const kind = network.kind === "tailscale" ? t.tailscaleLine(network.address, network.devices)
    : network.kind === "zerotier" ? t.zerotierLine(network.address) : t.easytierLine(network.address);
  return network.via === "DIRECT" ? kind : `${kind} · ${t.viaLine(groupName(network.via))}`;
}

function Networks(props: { page: RulesPage }) {
  const page = props.page;
  const act = async (network: Network) => {
    const result = await takeNetworkAction(network);
    page.feedback.show(result);
  };
  const actionLabel = (network: Network) => networkAction(network) === "signIn" ? t.signInAction : t.copyNodeId;
  const statusLabel = (network: Network) => network.status === "waiting" && network.kind === "tailscale" ? t.waitingSignIn : t.statuses[network.status];
  const items = (network: Network): MenuItem[] => [
    ...(networkAction(network) ? [{ label: actionLabel(network), onSelect: () => void act(network) }, { type: "separator" as const }] : []),
    { label: t.edit, onSelect: () => page.network.set({ id: network.id }) },
    { label: network.enabled ? t.turnOff : t.turnOn, onSelect: () => networkStore.setEnabled(network.id, !network.enabled) },
    ...(network.kind === "tailscale" ? [{ label: `${t.resetIdentity}…`, onSelect: () => void resetIdentity(network) }] : []),
    { type: "separator" },
    { label: `${t.delete}…`, onSelect: () => void removeNetwork(network) },
  ];
  const tone = (status: Network["status"]) => status === "online" ? "ok" : status === "waiting" ? "warn" : status === "off" ? "idle" : "info";
  return <Section title={t.networks} note={t.networksNote} list>
    <Each of={networkStore.networks()} key={network => network.id}>{network =>
      <Row id={`network-${network().name}`} title={network().name} subtitle={networkLine(network())} icon="network" onPress={() => page.network.set({ id: network().id })}
        describe={`${network().name}，${networkLine(network())}，${statusLabel(network())}`}
        onContextMenu={() => void Menu.popup(items(network()))}>
        <If when={networkAction(network())}>
          <Button id={`network-${network().name}-action`} size="small" label={actionLabel(network())}
            describe={networkAction(network()) === "signIn" ? t.signInOf(network().name) : undefined} onPress={() => void act(network())} />
        </If>
        <Badge label={statusLabel(network())} tone={tone(network().status)} />
      </Row>
    }</Each>
    <Row id="add-network" title={t.addNetwork} subtitle={t.networkKinds} icon="plus" tone="accent" onPress={() => page.network.set({ id: null })} />
  </Section>;
}

function Exits(props: { page: RulesPage }) {
  const page = props.page;
  const warp = () => networkStore.warp();
  const gate = () => networkStore.gate();
  const warpLine = () => t.gateLine(groupName(warp().via), t.warpProtocols[warp().protocol]);
  const gateLine = () => t.gateLine(groupName(gate().via), t.list(gate().countries.map(code => t.countryNames[code])));
  return <Section title={t.exits} note={t.exitsNote} list>
    <Row id="exit-warp" title={t.warp} subtitle={warpLine()} icon="chain" onPress={() => page.exit.set("warp")}
      describe={`${t.warp}，${warpLine()}，${warp().enabled ? t.ready : t.off}`}>
      <Badge label={warp().enabled ? t.ready : t.off} tone={warp().enabled ? "ok" : "idle"} />
    </Row>
    <Row id="exit-gate" title={t.gate} subtitle={gateLine()} icon="chain" onPress={() => page.exit.set("gate")}
      describe={`${t.gate}，${gateLine()}，${gate().enabled ? t.ready : t.off}`}>
      <Badge label={gate().enabled ? t.ready : t.off} tone={gate().enabled ? "ok" : "idle"} />
    </Row>
  </Section>;
}
