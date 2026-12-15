import { Clipboard, cleanup, createMotion, effect, reduceMotion, Scroll, signal, Text, token, untracked, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { JSX } from "nsh/types";
import { Glyph } from "../../ui/Controls";
import { feel } from "../../ui/feel";
import { Flag } from "../../ui/Flag";
import { BarAction, CardHead, CardRow, Cell, type Choice, CollapsingPage, FieldCell, GlassButton, TextBlockCell, glyphs, Group, Latency, ListRow, ModeSwitch, Surface, Toggle } from "../../ui/Mobile";
import { nodes, regions, type Node, type Region } from "../fixtures/home";
import { fieldNames, initialValues, isRequired, protocolOf, protocols, unsupported, type Field, type Section, type Value, type Values, visibleFields } from "../protocols";
import { common, say } from "../strings/feedback";
import { chosenProfile, nodesOf, profile, profiles, usedProfiles } from "./profiles";
import type { HomeState } from "../state";
import { GroupsSection, PlanRow, routingText, RulesSection, type PlanNaming } from "../phone/Rules";
import { planStore } from "../state/plans";
import { subscriptionStore } from "../state/subscriptions";
import { zh } from "../zh";

// 分流, the page behind the home's top-right button (D33, D34): what routes the traffic in one place.
// 方案 on top, then 节点 · 规则 · 策略组. 节点 picks what each group uses: search and region chips, then
// one grouped list (smart mode: the strategy groups as an accordion; global mode: the nodes flat, each
// chosen right there, D188; direct mode says why there is nothing to pick). 规则 and 策略组 are the plan's, each opening
// its editor one level below; the bar's button follows the segment (测速, or + to add).

const best = (members: Node[]) => {
  const known = members.map(server => server.latency).filter((value): value is number => value !== null);
  return known.length ? Math.min(...known) : null;
};
// Regions in order of their fastest node; regions that time out go last.
const ordered = [...regions].sort((a, b) =>
  (best(nodes.filter(server => server.region === a)) ?? Infinity) - (best(nodes.filter(server => server.region === b)) ?? Infinity));
// The groups beyond 节点选择 and what they may use (AI 服务 only reaches the United States here).
/** The nodes the page lists (D61): the subscription in use's; with several in use, all of theirs
 * together, each once, remembering whose it is. */
const sourceOf = new Map<Node, string>();
function pool(): Node[] {
  const used = usedProfiles();
  if (used.length < 2) return nodes;
  const list: Node[] = [];
  for (const item of used) for (const server of nodesOf(item.key, item.nodes ?? 24)) {
    if (list.includes(server)) continue;
    list.push(server);
    sourceOf.set(server, item.title);
  }
  return list;
}
/** A group's nodes: every one, but 视频's only from its region. */
const membersOf = (group: number) => group === 3 ? pool().filter(server => server.region.index === 4) : pool();

/** What a node's form edits (D41): its name, protocol, address, and the protocol's own fields.
 * Until the business layer reads them from the subscription, the values are derived from the node. */
export type NodeSettings = { name: string; protocol: string; server: string; port: string; values: Values };
const fixtureProtocols: Record<string, { id: string; values: Values }> = {
  "Hysteria2": { id: "hysteria2", values: { password: "example-password" } },
  "Trojan": { id: "trojan", values: { password: "example-password", network: "tcp" } },
  "VLESS Reality": { id: "vless", values: { uuid: "6f1c2d3e-8a4b-4c5d-9e6f-1a2b3c4d5e6f", flow: "xtls-rprx-vision", tls: true, reality: true,
    "reality-opts.public-key": "Z84J2IelR9ch3k8VtlVhhs5ycBUlXA7wHBWcBrjqnAw", "reality-opts.short-id": "6ba85179e30d4fc2", "client-fingerprint": "chrome" } },
};
function subscribed(node: Node): NodeSettings {
  const host = `${node.region.code.toLowerCase()}-${node.name.split(" ")[1] ?? "01"}.example.net`;
  const known = fixtureProtocols[node.protocol] ?? { id: "ss", values: {} };
  const protocol = protocolOf(known.id);
  const values = { ...initialValues(protocol), ...known.values };
  for (const key of ["sni", "servername"]) if (key in values) values[key] = host;
  return { name: node.name, protocol: protocol.id, server: host, port: protocol.id === "hysteria2" ? "8443" : "443", values };
}
/** A protocol as a node's list row says it (VLESS Reality, Shadowsocks). */
export const protocolText = (settings: NodeSettings) => `${protocolOf(settings.protocol).label}${settings.values.reality === true ? " Reality" : ""}`;
/** A node's changes, kept on this device over the subscription's settings (they outlast its updates). */
const edits = signal(new Map<Node, NodeSettings>());
const settingsOf = (node: Node) => edits().get(node) ?? subscribed(node);
/** The node's name as shown: the subscription's, or the one given it here. */
export const nodeName = (node: Node) => settingsOf(node).name;


// 全部测速, one run for the app (the node page starts it; a group's page shows it): every node in
// turn, fastest regions first.
const queue = () => ordered.flatMap(region => pool().filter(server => server.region === region));
/** The nodes being measured, in turn: the list as it was when 全部测速 began. */
const run = signal<Node[]>([]);
const done = signal(0);
const testing = () => done() < run().length;
let timer: ReturnType<typeof setInterval> | undefined;
function measureAll() {
  clearInterval(timer);
  if (testing()) {
    done.set(run().length);
    return;
  }
  run.set(queue());
  done.set(0);
  timer = setInterval(() => {
    done.update(count => count + 1);
    if (done() >= run().length) clearInterval(timer);
  }, 450);
}
const pending = (server: Node) => testing() && run().indexOf(server) >= done();

/** What each policy group uses and how to change it, for the node page and a group's page. */
function routes(home: HomeState) {
  const selectedIn = (group: number) => group === 0 ? home.node() : group === 1 ? nodes[0] : home.selections()[group];
  return {
    selectedIn,
    /** What a group uses now: its node, a region's fastest, or 自动选择's pick. */
    groupStats(group: number) {
      if (group === 1) return zh.lowest(nodes[0].name);
      if (group === 0 && home.automatic()) return `${zh.groups[1]} · ${nodes[0].name}`;
      const region = home.chosenRegion(group);
      return region === null ? selectedIn(group).name : `${regions[region].name} · ${selectedIn(group).name}`;
    },
    choose(server: Node, group: number) {
      if (home.mode() === "global") home.select(server);
      else if (group === 0) {
        home.automatic.set(false);
        home.select(server, 0);
      } else home.select(server, group);
    },
    // A node is chosen only when its group uses it by itself, not through a region (D40).
    selected: (server: Node, group: number) => home.mode() === "global"
      ? home.globalVia() === "node" && home.node() === server
      : home.chosenRegion(group) === null && (group === 0 ? !home.automatic() && home.node() === server : home.selections()[group] === server),
  };
}

/** The 全部测速 button: the gauge, or how far the run is. */
function MeasureButton(props: { available: boolean }) {
  const spin = createMotion();
  effect(() => {
    if (testing()) spin.play("spin");
    else spin.reset();
  });
  return <GlassButton label={testing() ? zh.testing : zh.test} round={!testing()} onPress={measureAll} class={testing() ? "px-3 gap-1.5" : ""}>
    <If when={testing()} else={<Glyph path={glyphs.gauge} size={22} weight={2} color={token(props.available ? "foreground" : "faint")} />}>
      <View style={spin.style}><Glyph path={glyphs.spinner} size={16} weight={2.4} color={token("foreground")} /></View>
      <Text class="text-foreground text-[15px] font-medium">{`${done()} / ${run().length}`}</Text>
    </If>
  </GlassButton>;
}

// 节点, behind the home's top-right button (D33, D66): one row per policy group, saying what it uses;
// a row opens the group's own page, where a region or a node is chosen. Two levels, not three.
export function MobileNodes(props: {
  home: HomeState; back: () => void; bottom: number;
  choose: (request: Choice) => void;
  /** 管理订阅: the 订阅 tab. */ subscriptions: () => void;
  /** A policy group's page (0–3, or 9 for GLOBAL). */ openGroup: (group: number) => void;
}) {
  const home = props.home;
  const route = routes(home);
  const smart = () => home.mode() === "smart";
  // The list comes from the subscription in use, not from the running kernel: it shows (and a node
  // can be chosen for the next connection) while disconnected too. Direct mode has no nodes to use.
  const available = () => home.mode() !== "direct";
  // The summary names the subscription (chosen in the 订阅 list, D47).
  const named = (text: string) => [usedProfiles().length > 1 ? zh.subscriptionsCount(usedProfiles().length) : chosenProfile()?.title, text].filter(Boolean).join(" · ");
  function summary() {
    if (home.mode() === "direct") return `${zh.modes.direct} · ${zh.count(pool().length)}`;
    if (home.phase() === "off" && !testing()) return `${zh.notConnected} · ${zh.modes[home.mode()]} · ${zh.count(pool().length)}`;
    if (testing()) return `${zh.modes[home.mode()]} · ${zh.testingAll(done(), run().length)}`;
    if (home.mode() === "global") return `${zh.modes.global} · ${zh.count(pool().length)}`;
    return `${zh.modes.smart} · ${zh.policies} · ${zh.count(pool().length)}`;
  }
  /** A policy group's row: what it uses now, its latency, and its page behind the chevron. */
  const Row = (row: { title: string; note: string; server?: Node | null; divider?: boolean; open?: () => void; value?: string }) =>
    <Cell title={row.title} note={row.note} divider={row.divider} chevron={!!row.open} value={row.value} onPress={row.open}
      trailing={row.server !== undefined ? <Latency value={row.server?.latency ?? null} timeout={zh.timeout}
        measuring={row.server && pending(row.server) ? zh.measuring : undefined} /> : undefined} />;

  return <View class="flex-1" classList={{ "bg-background": Surface() !== "glass" }}>
    <CollapsingPage title={zh.nodes} back={props.back} bottom={props.bottom} actions={<MeasureButton available={available()} />}
      refresh={available() ? () => { if (!testing()) measureAll(); } : undefined}>
      <If when={available()} else={
        <View class="items-center px-10 pt-16 gap-2">
          <View class="size-14 rounded-full bg-field items-center justify-center mb-2">
            <Glyph path={glyphs.route} size={28} weight={2} color={token("muted-foreground")} />
          </View>
          <Text class="text-foreground text-[17px] font-semibold text-center">{zh.directTitle}</Text>
          <Text class="text-muted-foreground text-[15px] text-center">{zh.directBody}</Text>
        </View>
      }>
        {/* No line under the title (D31): what the list is (subscription, state, mode, count) heads it. */}
        <Text class="text-muted-foreground text-[13px] px-8 pb-1.5 line-clamp-1" accessibilityLiveRegion="polite">{named(summary())}</Text>
        <If when={smart()} else={<GlobalNodes home={home} />}>
          <Group>
            <Each of={[0, 1, 2, 3]}>{(group, index) =>
              <Row title={zh.groups[group()]} note={route.groupStats(group())} server={route.selectedIn(group())} divider={index() > 0}
                open={() => props.openGroup(group())} />
            }</Each>
            <Row title={zh.groups[4]} note={zh.modes.direct} value="DIRECT" divider />
          </Group>
        </If>
      </If>
    </CollapsingPage>
  </View>;
}

/** Global mode's nodes (D188): every one the subscriptions in use have, flat, each chosen with a tap;
 * search narrows them. No GLOBAL row to open, no groups or DIRECT, no regions. */
function GlobalNodes(props: { home: HomeState }) {
  const home = props.home;
  const route = routes(home);
  const query = () => home.query().trim().toLowerCase();
  const shown = () => pool().filter(server => `${server.region.name}${server.name}${server.protocol}`.toLowerCase().includes(query()));
  return <>
    <View class="mx-4 mb-3 h-9 rounded-full bg-field flex-row items-center pl-3 gap-2">
      <Glyph path={glyphs.search} size={17} weight={2.2} color={token("muted-foreground")} />
      <Input class="flex-1 h-9 text-foreground text-[17px]" style={{ placeholderColor: token("faint") }} accessibilityLabel={zh.search} placeholder={zh.search}
        value={home.query()} onChange={({ value }) => home.query.set(value)} />
    </View>
    <If when={shown().length > 0} else={<Text class="text-muted-foreground text-[15px] px-8 py-2">{zh.empty}</Text>}>
      <Group>
        <Each of={shown()}>{(server, index) => {
          // With several subscriptions in use, a node says whose it is (D61).
          const detail = () => [protocolText(settingsOf(server())), usedProfiles().length > 1 ? sourceOf.get(server()) : ""].filter(Boolean).join(" · ");
          return <CardRow flat title={nodeName(server())} detail={detail()} divider={index() > 0}
            leading={<Flag code={server().region.code} size={22} ring={token("flag-ring")} />}
            chosen={route.selected(server(), 0)} chosenLabel={zh.inUse} onPress={() => { feel.select(); route.choose(server(), 0); }}
            trailing={<Latency value={server().latency} timeout={zh.timeout} measuring={pending(server()) ? zh.measuring : undefined} size={12} />} />;
        }}</Each>
      </Group>
    </If>
  </>;
}

/** A policy group's page (D66): search and the region chips, the ways to route that aren't a node,
 * then a card per region: the region itself first (its fastest node, D40), then each of its nodes. A
 * choice is tagged 已选 and the page returns, as a choice page does (D51); 自动选择's page only shows. */
export function NodeGroupPage(props: { home: HomeState; group: number; back: () => void; bottom: number }) {
  const home = props.home;
  const route = routes(home);
  const global = props.group === 9;
  /** GLOBAL lists 节点选择's members. */
  const group = global ? 0 : props.group;
  const readOnly = props.group === 1;
  let leaving: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(leaving));
  const pick = (change: () => void) => () => {
    feel.select();
    change();
    clearTimeout(leaving);
    leaving = setTimeout(props.back, reduceMotion() ? 0 : 180);
  };
  const query = () => home.query().trim().toLowerCase();
  const filtered = () => home.region() !== -1 || !!query();
  const matches = (server: Node) => (home.region() === -1 || home.region() === server.region.index)
    && `${server.region.name}${server.name}${server.protocol}`.toLowerCase().includes(query());
  /** A way to route that isn't a node (自动选择, 节点选择, DIRECT): its icon in the flags' column. */
  const Way = (way: { path: string; title: string; detail: string; chosen: boolean; choose: () => void; latency?: Node; divider?: boolean }) =>
    <CardRow flat title={way.title} detail={way.detail} divider={way.divider} chosen={way.chosen} chosenLabel={zh.inUse} onPress={pick(way.choose)}
      leading={<Glyph path={way.path} size={22} weight={1.5} color={token("accent-foreground")} />}
      trailing={way.latency ? <Latency value={way.latency.latency} timeout={zh.timeout} measuring={pending(way.latency) ? zh.measuring : undefined} size={12} /> : undefined} />;

  return <View class="flex-1" classList={{ "bg-background": Surface() !== "glass" }}>
    <CollapsingPage title={global ? "GLOBAL" : zh.groups[props.group]} back={props.back} bottom={props.bottom}>
      <View class="mx-4 h-9 rounded-full bg-field flex-row items-center pl-3 gap-2">
        <Glyph path={glyphs.search} size={17} weight={2.2} color={token("muted-foreground")} />
        <Input class="flex-1 h-9 text-foreground text-[17px]" style={{ placeholderColor: token("faint") }} accessibilityLabel={zh.search} placeholder={zh.search}
          value={home.query()} onChange={({ value }) => home.query.set(value)} />
      </View>
      <Scroll horizontal class="mt-2.5 mb-4 grow-0" contentClass="px-4 gap-1.5 flex-row">
        <Each of={[-1, ...ordered.map(region => region.index)]}>{index => {
          const on = () => home.region() === index();
          return <Button selected={on()} onPress={() => home.region.set(index())}
            accessibilityLabel={zh.filterBy(index() === -1 ? zh.all : regions[index()].name)}
            class="h-8 px-3 rounded-full items-center justify-center active:opacity-75 transition-colors duration-150 motion-reduce:transition-none"
            classList={{ "bg-chip-on": on(), "bg-field": !on() }}>
            <Text class={on() ? "text-accent-foreground text-[14px] font-semibold" : "text-foreground text-[14px] font-medium"}>
              {index() === -1 ? zh.all : regions[index()].name}
            </Text>
          </Button>;
        }}</Each>
      </Scroll>
      <If when={!filtered() && (global || props.group === 0)}>
        <Group class="mb-3">
          <If when={global} else={
            <Way path={glyphs.bolt} title={zh.groups[1]} detail={zh.lowest(nodes[0].name)} chosen={home.automatic()}
              choose={() => home.automatic.set(true)} latency={nodes[0]} />
          }>
            <Way path={glyphs.bolt} title={zh.groups[1]} detail={zh.lowest(nodes[0].name)} chosen={home.globalVia() === "auto"}
              choose={() => home.chooseGlobal("auto")} latency={nodes[0]} />
            <Way path={glyphs.branch} title={zh.groups[0]} detail={zh.groupCurrent(home.selections()[0].name)} chosen={home.globalVia() === "group"}
              choose={() => home.chooseGlobal("group")} latency={home.selections()[0]} divider />
            <Way path={glyphs.direct} title="DIRECT" detail={zh.modes.direct} chosen={home.globalVia() === "direct"}
              choose={() => home.chooseGlobal("direct")} divider />
          </If>
        </Group>
      </If>
      <Each of={ordered}>{region => {
        const rows = () => membersOf(group).filter(server => server.region === region() && matches(server));
        const chosen = () => home.chosenRegion(group) === region().index;
        return <If when={rows().length > 0}>
          <Group class="mb-3">
            <CardRow flat title={region().name} leading={<Flag code={region().code} size={22} ring={token("flag-ring")} />}
              detail={zh.count(rows().length)}
              chosen={chosen()} chosenLabel={zh.inUse} disabled={readOnly} onPress={pick(() => home.chooseRegion(region().index, group))}
              trailing={<Latency value={best(rows())} timeout={zh.timeout} measuring={rows().some(pending) ? zh.measuring : undefined} size={12} />} />
            <Each of={rows()}>{server => {
              // With several subscriptions in use, a node says whose it is (D61).
              const detail = () => [protocolText(settingsOf(server())), usedProfiles().length > 1 ? sourceOf.get(server()) : ""].filter(Boolean).join(" · ");
              return <CardRow flat indent title={nodeName(server())} detail={detail()} divider
                chosen={route.selected(server(), group)} chosenLabel={zh.inUse} disabled={readOnly} onPress={pick(() => route.choose(server(), group))}
                trailing={<Latency value={server().latency} timeout={zh.timeout} measuring={pending(server()) ? zh.measuring : undefined} size={12} />} />;
            }}</Each>
          </Group>
        </If>;
      }}</Each>
      <If when={!membersOf(group).some(matches)}>
        <Text class="text-muted-foreground text-[15px] px-8 py-2">{zh.empty}</Text>
      </If>
    </CollapsingPage>
  </View>;
}

/** A node's form, pushed from its ⓘ in the node list (D38, D41): the protocol on its own at the top,
 * since it decides the rest; then name and address; then the protocol's own fields, section by section;
 * then copying. Only what the node is: latency is the list's. 完成 keeps the changes on this device. */
export function NodePage(props: { server: Node | null; back: () => void; bottom: number; choose: (request: Choice) => void;
  /** A new node's protocol, picked in 添加订阅. */ protocol?: string;
  /** After a new node is added: back to 订阅. */ done?: () => void }) {
  // No node: a new one, added by hand (D53), with a region to choose since nothing implies one.
  const creating = props.server === null;
  const server = props.server ?? nodes[0];
  const region = signal(0);
  const draft = signal<NodeSettings>(untracked(() => creating
    ? { name: "", protocol: protocolOf(props.protocol ?? "ss").id, server: "", port: "443", values: initialValues(protocolOf(props.protocol ?? "ss")) }
    : settingsOf(server)));
  const set = (patch: Partial<NodeSettings>) => draft.update(value => ({ ...value, ...patch }));
  const setValue = (key: string, value: Value) => draft.update(current => {
    const values = { ...current.values, [key]: value };
    const field = protocolOf(current.protocol).fields.find(item => item.key === key);
    return { ...current, values: { ...values, ...field?.implies?.(values) } };
  });
  const protocol = () => protocolOf(draft().protocol);
  const changed = () => creating || JSON.stringify(draft()) !== JSON.stringify(settingsOf(server));
  const edited = () => !creating && edits().has(server);
  const port = () => Number(draft().port);
  const portValid = () => Number.isInteger(port()) && port() >= 1 && port() <= 65535;
  // Every required field the protocol shows now is set (D84).
  const filled = () => visibleFields(protocol(), draft().values)
    .every(field => !isRequired(field, draft().values) || String(draft().values[field.key] ?? "").trim() !== "");
  // Tailscale, ZeroTier and EasyTier join a network: no server or port to check.
  const addressed = () => protocol().address !== false;
  const valid = () => !!draft().name.trim() && (!addressed() || !!draft().server.trim() && portValid()) && filled();
  /** Another protocol: its own fields, keeping what both share (a password, the SNI). */
  function switchTo(id: string) {
    const next = protocolOf(id);
    const values = initialValues(next);
    for (const key of Object.keys(values)) if (key in draft().values) values[key] = draft().values[key];
    set({ protocol: id, values });
  }
  function save() {
    if (!valid()) return;
    const value = { ...draft(), name: draft().name.trim(), server: draft().server.trim() };
    if (creating) {
      const node: Node = { region: regions[region()], name: value.name, protocol: protocolText(value), latency: null };
      edits.update(map => new Map(map).set(node, value));
      // The business layer stores the node from its full settings (D175); the fixture keeps the row.
      void Promise.resolve(subscriptionStore.addManualNode(node, zh.manualSource, value)).catch(reason => console.error(String(reason)));
      (props.done ?? props.back)();
      return;
    }
    edits.update(map => {
      const next = new Map(map);
      if (JSON.stringify(value) === JSON.stringify(subscribed(server))) next.delete(server); else next.set(server, value);
      return next;
    });
    props.back();
  }
  function restore() {
    edits.update(map => { const next = new Map(map); next.delete(server); return next; });
    draft.set(subscribed(server));
  }
  const label = (field: Field) => say(field.label as [string, string] ?? fieldNames[field.key] ?? fieldNames[field.key.split(".").pop()!] ?? [field.key, field.key]);
  const optionLabel = (field: Field, id: string) => field.labels?.[id] ? say(field.labels[id] as [string, string]) : id === "" ? zh.none : id;
  const shown = (field: Field, value: Value) => field.kind === "choice" ? optionLabel(field, String(value)) : String(value);
  const sections: { id: Section; title: string }[] = [
    { id: "auth", title: zh.auth }, { id: "transport", title: zh.transportSection }, { id: "tls", title: "TLS" }, { id: "advanced", title: zh.advanced },
  ];
  function FieldRow(props: { field: Field; divider: boolean }) {
    const field = props.field;
    const value = () => draft().values[field.key] ?? "";
    const needed = () => isRequired(field, draft().values);
    if (field.kind === "toggle") return <Cell title={label(field)} divider={props.divider}
      trailing={<Toggle checked={value() === true} label={label(field)} onChange={next => setValue(field.key, next)} />} />;
    if (field.kind === "choice") return <Cell title={label(field)} value={shown(field, value())} chevron field divider={props.divider}
      onPress={() => openChoice(field)} />;
    // A certificate or a key: several lines, pasted in.
    if (field.kind === "multiline") return <TextBlockCell label={label(field)} value={String(value())} divider={props.divider}
      placeholder={needed() ? `${zh.required} · ${zh.pasteHint}` : `${zh.optional} · ${zh.pasteHint}`} onChange={next => setValue(field.key, next)} />;
    // Keys and passwords hidden behind the eye; empty fields say whether the node needs them (D84); lists say how they're written.
    return <FieldCell label={label(field)} value={String(value())} mono={field.kind !== "text"} divider={props.divider}
      masked={field.kind === "secret"}
      placeholder={field.kind === "list" ? (needed() ? zh.requiredList : zh.listHint) : needed() ? zh.required : zh.optional}
      keyboardType={field.kind === "number" ? "number-pad" : "default"} onChange={next => setValue(field.key, next)} />;
  }
  const choose = props.choose;
  function openChoice(field: Field) {
    choose({ title: label(field), value: () => String(draft().values[field.key] ?? ""),
      // A Shadowsocks plugin this platform's kernel lacks stays listed, greyed (D105).
      options: (field.options ?? []).map(id => field.key === "plugin" && unsupported(id, "plugins")
        ? { id, label: optionLabel(field, id), disabled: true, detail: say(common.unsupported) } : { id, label: optionLabel(field, id) }),
      choose: id => setValue(field.key, id) });
  }
  return <View class="flex-1 bg-background">
    <CollapsingPage title={creating ? zh.newNode : nodeName(server)} back={props.back} bottom={props.bottom}
      actions={<BarAction testID="save-node" label={zh.save} onPress={save} disabled={!changed() || !valid()} />}>
      <Group>
        <Cell title={zh.protocolRow} value={protocol().label} chevron field onPress={() => props.choose({
          title: zh.protocolRow, value: () => draft().protocol, choose: switchTo,
          options: protocols.map(item => unsupported(item.id) ? { id: item.id, label: item.label, disabled: true, detail: say(common.unsupported) } : { id: item.id, label: item.label }),
        })} />
      </Group>
      <Group note={creating ? undefined : zh.fromSubscription(chosenProfile()?.title ?? zh.profile)}>
        <FieldCell label={zh.nameRow} value={draft().name} placeholder={zh.required} onChange={value => set({ name: value })} />
        <If when={creating}>
          <Cell title={zh.regionRow} value={regions[region()].name} chevron field divider onPress={() => props.choose({
            title: zh.regionRow, value: () => String(region()), options: regions.map(item => ({ id: String(item.index), label: item.name })),
            choose: id => region.set(Number(id)),
          })} />
        </If>
        <If when={addressed()}>
          <FieldCell label={zh.serverRow} value={draft().server} placeholder={zh.serverHint} keyboardType="url" mono divider onChange={value => set({ server: value })} />
          <FieldCell label={zh.portRow} value={draft().port} keyboardType="number-pad" mono divider onChange={value => set({ port: value })} />
        </If>
      </Group>
      <If when={addressed() && !!draft().port && !portValid() && !!draft().name.trim() && !!draft().server.trim()}>
        <Text class="text-destructive text-[13px] mx-8 -mt-5 mb-6">{zh.portInvalid}</Text>
      </If>
      <Each of={sections}>{section => {
        const fields = () => visibleFields(protocol(), draft().values).filter(field => field.section === section().id);
        return <If when={fields().length > 0}>
          <Group title={section().title}>
            <Each of={fields()} key={field => field.key + field.kind + (field.options?.join() ?? "")}>{(field, index) => <FieldRow field={field()} divider={index() > 0} />}</Each>
          </Group>
        </If>;
      }}</Each>
      <If when={!creating}>
        <Group>
          <Cell title={zh.copyInfo} accent onPress={() => void Clipboard.writeText(`${nodeName(server)} · ${server.region.name} · ${protocolText(draft())}`)} />
        </Group>
      </If>
      <If when={edited()}>
        <Group><Cell title={zh.restoreNode} destructive onPress={restore} /></Group>
      </If>
    </CollapsingPage>
  </View>;
}
