import { Scroll, signal, View } from "nsh";
import { Menu, type MenuItem } from "nsh/desktop";
import { Badge, Button, Icon, Label, MenuButton, Row, Section, os } from "../../../ui/Desktop";
import { createReorder, createScroller, tableRow, TableRow, type Scroller } from "../../../ui/DesktopReorder";
import { baseGroups, groupName } from "../../fixtures/rules";
import type { Group } from "../../state/plans";
import { removeNetwork, resetIdentity } from "./dialogs";
import { networkAction, takeNetworkAction } from "./live";
import { networkStore, type Network } from "../../state/networks";
import type { RulesPage } from "./state";
import { t } from "./strings";

// 策略组 of the plan shown: the template's base groups, then the ones that route one service each (with
// the user's own), each list reordered by dragging or from its menu; a group rules or other groups use
// cannot be deleted, and its menu says why. A subscription's plan lists its groups as it names them, read
// only (D189). Beside them (below them in a narrow window), the desktop's networks (组网: Tailscale,
// ZeroTier, EasyTier, only rules' targets) and chained exits (WARP, VPN Gate).

/** What a group is and holds: its kind, its first members and whether every node follows them. A
 * subscription's plan's groups name their members as its configuration does (`name`, D189). */
export function groupLine(group: Group, name: (member: string) => string = groupName) {
  const names = group.options.map(name);
  const members = names.length > 3 ? t.andMore(t.list(names.slice(0, 3)), names.length) : t.list(names);
  const all = group.nodes ? (members ? t.list([members, t.nodes]) : t.nodes) : members;
  return t.summary(t.groupKinds[group.type] ?? group.type, all);
}

export function GroupsView(props: { page: RulesPage }) {
  const page = props.page;
  const width = signal(900);
  const wide = () => width() >= 760;
  const scroller = createScroller();
  return <View class="flex-1 min-h-0" onLayout={({ bounds }) => width.set(bounds.size.width)}>
    <Scroll ref={scroller.ref} onScroll={scroller.onScroll} class="flex-1">
      <View class={wide() ? "flex-row items-start" : ""} style={{ gap: os === "windows" ? 24 : 20, paddingBottom: 24 }}>
        <View class="flex-1 min-w-0" style={{ gap: os === "windows" ? 24 : 20 }}>
          <If when={!page.readOnly()} else={<OwnGroups page={page} />}><PlanGroups page={page} scroller={scroller} /></If>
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
    <GroupList page={page} title={t.services} list={services} note={t.groupsNote} scroller={props.scroller} />
  </>;
}

/** One section of groups, dragged within itself (D39). */
function GroupList(props: { page: RulesPage; title: string; list: () => Group[]; note?: string; scroller: Scroller }) {
  const page = props.page;
  const store = page.store;
  const order = createReorder({ height: () => tableRow, count: () => props.list().length, scroller: props.scroller,
    move: (from, to) => store.moveGroup(props.list()[from].name, props.list()[to].name) });
  function items(name: string): MenuItem[] {
    const list = props.list();
    const at = list.findIndex(group => group.name === name);
    const uses = store.uses(name);
    return [
      { label: t.edit, onSelect: () => page.group.set({ name }) },
      { type: "separator" },
      { label: t.up, disabled: at <= 0, onSelect: () => store.moveGroup(name, list[at - 1].name) },
      { label: t.down, disabled: at >= list.length - 1, onSelect: () => store.moveGroup(name, list[at + 1].name) },
      { type: "separator" },
      // A group in use stays: the item says why it can't be chosen.
      { label: uses ? t.deleteInUse(uses) : t.delete, disabled: uses > 0, onSelect: () => page.deleteGroup(name) },
    ];
  }
  return <Section title={props.title} note={props.note} list>
    <Each of={props.list()} key={group => group.name}>{(group, index) =>
      <TableRow id={`group-${group().name}`} label={`${groupName(group().name)}，${groupLine(group())}`} onPress={() => page.group.set({ name: group().name })}
        onContextMenu={e => void Menu.popup(items(group().name), e.pagePosition)}
        grip={order.handle(index)} gripLabel={t.gripOf(groupName(group().name))}
        lifted={order.lifted(index())} offset={order.offset(index())} animate={order.dragging()}
        trailing={<MenuButton iconOnly id={`group-menu-${group().name}`} label={t.more(groupName(group().name))} items={() => items(group().name)} />}>
        <If when={os !== "macos"}><Icon name="layers" size={16} tone="muted" /></If>
        <View class="flex-1 min-w-0" style={{ gap: 2 }}>
          <Label lines={1}>{groupName(group().name)}</Label>
          <Label size="small" tone="muted" lines={1}>{groupLine(group())}</Label>
        </View>
      </TableRow>
    }</Each>
  </Section>;
}

/** A subscription's plan's groups (D189), as its configuration names them: read only. */
function OwnGroups(props: { page: RulesPage }) {
  const groups = () => props.page.store.plan().groups;
  return <Section title={t.groups} actions={<Label size="small" tone="muted">{t.ownGroups(groups().length)}</Label>} list>
    <Each of={groups()}>{group =>
      <Row title={group().name} value={groupLine(group(), member => member)} icon="layers" />
    }</Each>
  </Section>;
}

/** What a network says under its name: its kind and address, or the node it goes through. */
export function networkLine(network: Network) {
  const kind = network.kind === "tailscale" ? t.tailscaleLine(network.address, network.devices)
    : network.kind === "zerotier" ? t.zerotierLine(network.address) : t.easytierLine(network.address);
  return network.via === "DIRECT" ? kind : `${kind} · ${t.viaLine(groupName(network.via))}`;
}

function Networks(props: { page: RulesPage }) {
  const page = props.page;
  // A network waiting for the user: Tailscale's sign-in, or ZeroTier's node ID for the admin (D164).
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
