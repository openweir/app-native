import { Clipboard, cleanup, createMotion, effect, safeArea, Scroll, signal, Text, token, untracked, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { JSX } from "nsh/types";
import { Glyph } from "../../ui/Controls";
import { Flag } from "../../ui/Flag";
import { BarAction, CardHead, CardRow, Cell, type Choice, CollapsingPage, FieldCell, GlassButton, glyphs, Group, Latency, ListRow, ModeSwitch, Toggle } from "../../ui/Mobile";
import { nodes, regions, type Node, type Region } from "../fixtures/home";
import { fieldNames, initialValues, protocolOf, protocols, type Field, type Section, type Value, type Values, visibleFields } from "../protocols";
import { say } from "../strings/feedback";
import { chosenProfile, nodesOf, profile, profiles, usedProfiles } from "./profiles";
import type { HomeState } from "../state";
import { GroupsSection, PlanRow, routingText, RulesSection, type PlanNaming } from "../phone/Rules";
import { planStore } from "../state/plans";
import { subscriptionStore } from "../state/subscriptions";
import { zh } from "../zh";

// 分流, the page behind the home's top-right button (D33, D34): what routes the traffic in one place.
// 方案 on top, then 节点 · 规则 · 策略组. 节点 picks what each group uses: search and region chips, then
// one grouped list (smart mode: the strategy groups as an accordion; global mode: the GLOBAL choices
// flat; direct mode says why there is nothing to pick). 规则 and 策略组 are the plan's, each opening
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


export function MobileNodes(props: {
  home: HomeState; back: () => void; bottom: number;
  choose: (request: Choice) => void;
  /** 管理订阅: the 订阅 tab. */ subscriptions: () => void;
}) {
  const home = props.home;
  const top = () => safeArea().top;
  const smart = () => home.mode() === "smart";
  // The list comes from the subscription in use, not from the running kernel: it shows (and a node
  // can be chosen for the next connection) while disconnected too. Direct mode has no nodes to use.
  const available = () => home.mode() !== "direct";

  // 全部测速: every node in turn, fastest regions first, as the board's 3 / 8 shows.
  const queue = () => ordered.flatMap(region => pool().filter(server => server.region === region));
  /** The nodes being measured, in turn: the list as it was when 全部测速 began. */
  const run = signal<Node[]>([]);
  const done = signal(0);
  const testing = () => done() < run().length;
  let timer: ReturnType<typeof setInterval> | undefined;
  cleanup(() => clearInterval(timer));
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

  const query = () => home.query().trim().toLowerCase();
  const filtered = () => home.region() !== -1 || !!query();
  const matches = (server: Node) => (home.region() === -1 || home.region() === server.region.index)
    && `${server.region.name}${server.name}${server.protocol}`.toLowerCase().includes(query());
  // Which cards are open (D52): 节点选择 and GLOBAL to begin with; a search opens them all.
  const opened = signal<number[]>([0, 9]);
  const cardOpen = (card: number) => filtered() || opened().includes(card);
  const toggleCard = (card: number) => opened.update(list => list.includes(card) ? list.filter(item => item !== card) : [...list, card]);
  /** What a group uses now, for its card's head: its node, a region's fastest, or 自动选择's pick. */
  function groupStats(group: number) {
    if (testing()) return zh.testingAll(done(), run().length);
    if (group === 1) return zh.lowest(nodes[0].name);
    if (group === 0 && home.automatic()) return `${zh.groups[1]} · ${nodes[0].name}`;
    const region = home.chosenRegion(group);
    return region === null ? selectedIn(group).name : `${regions[region].name} · ${zh.regionFastest} · ${selectedIn(group).name}`;
  }
  /** What GLOBAL goes through now. */
  function globalStats() {
    if (testing()) return zh.testingAll(done(), run().length);
    const via = home.globalVia();
    if (via === "auto") return `${zh.groups[1]} · ${nodes[0].name}`;
    if (via === "group") return zh.groupCurrent(home.selections()[0].name);
    if (via === "direct") return "DIRECT";
    const region = home.chosenRegion();
    return region === null ? home.node().name : `${regions[region].name} · ${zh.regionFastest} · ${home.node().name}`;
  }
  const openRegion = signal<number[]>([home.node().region.index, home.node().region.index, -1, -1]);
  const isOpen = (group: number, region: Region) => filtered() || openRegion()[group] === region.index;
  const toggleRegion = (group: number, region: Region) =>
    openRegion.update(open => open.map((value, index) => index === group ? (value === region.index ? -1 : region.index) : value));

  // The summary names the subscription (chosen in the 订阅 list, D47).
  const named = (text: string) => [usedProfiles().length > 1 ? zh.subscriptionsCount(usedProfiles().length) : chosenProfile()?.title, text].filter(Boolean).join(" · ");
  function subtitle() { return named(summary()); }
  function summary() {
    if (home.mode() === "direct") return `${zh.modes.direct} · ${zh.count(pool().length)}`;
    if (home.phase() === "off" && !testing()) return `${zh.notConnected} · ${zh.modes[home.mode()]} · ${zh.count(pool().length)}`;
    if (testing()) return `${zh.modes[home.mode()]} · ${zh.testingAll(done(), run().length)}`;
    if (home.mode() === "global") return `${zh.modes.global} · GLOBAL · ${zh.count(pool().length)}`;
    return `${zh.modes.smart} · ${zh.policies} · ${zh.count(pool().length)}`;
  }

  function choose(server: Node, group: number) {
    if (home.mode() === "global") home.select(server);
    else if (group === 0) {
      home.automatic.set(false);
      home.select(server, 0);
    } else home.select(server, group);
  }
  const selectedIn = (group: number) => group === 0 ? home.node() : group === 1 ? nodes[0] : home.selections()[group];
  // A node is chosen only when its group uses it by itself, not through a region (D40).
  const selected = (server: Node, group: number) => home.mode() === "global"
    ? home.globalVia() === "node" && home.node() === server
    : home.chosenRegion(group) === null && (group === 0 ? !home.automatic() && home.node() === server : home.selections()[group] === server);

  // Rows on the cards' columns (D60): a tap chooses, the chevron opens, the chosen one is tagged 已选.
  /** A node row, set in under its region's name: tapping uses it (not in 自动选择, which picks for itself). */
  function NodeLine(props: { server: Node; group: number }) {
    const server = props.server;
    // With several subscriptions in use, a node says whose it is (D61).
    const detail = () => [protocolText(settingsOf(server)), usedProfiles().length > 1 ? sourceOf.get(server) : ""].filter(Boolean).join(" · ");
    return <CardRow title={nodeName(server)} detail={detail()} indent divider
      chosen={selected(server, props.group)} chosenLabel={zh.inUse} disabled={props.group === 1} onPress={() => choose(server, props.group)}
      trailing={<Latency value={server.latency} timeout={zh.timeout} measuring={pending(server) ? zh.measuring : undefined} size={12} />} />;
  }

  /** Regions as an accordion, each with its nodes. */
  function RegionRows(props: { group: number }) {
    return <Each of={ordered}>{region => {
      const rows = () => membersOf(props.group).filter(server => server.region === region() && matches(server));
      const open = () => isOpen(props.group, region());
      return <If when={rows().length > 0}>
        {/* A region can be chosen as a whole (its fastest node, D40); its chevron opens it on its own. */}
        <CardRow title={region().name} divider leading={<Flag code={region().code} size={22} ring={token("flag-ring")} />}
          detail={home.chosenRegion(props.group) === region().index ? `${zh.count(rows().length)} · ${zh.regionFastest}` : zh.count(rows().length)}
          chosen={home.chosenRegion(props.group) === region().index} chosenLabel={zh.inUse}
          opened={open()} toggle={() => toggleRegion(props.group, region())}
          onPress={() => props.group === 1 ? toggleRegion(props.group, region()) : home.chooseRegion(region().index, props.group)}
          trailing={<Latency value={best(rows())} timeout={zh.timeout} measuring={rows().some(pending) ? zh.measuring : undefined} size={12} />} />
        <If when={open()}>
          <Each of={rows()}>{server => <NodeLine server={server()} group={props.group} />}</Each>
        </If>
      </If>;
    }}</Each>;
  }

  /** A way to route that isn't a node (自动选择, 节点选择, DIRECT): its icon in the flags' column. */
  const Way = (props: { path: string; title: string; detail: string; chosen: boolean; choose: () => void; latency?: Node }) =>
    <CardRow title={props.title} detail={props.detail} divider chosen={props.chosen} chosenLabel={zh.inUse} onPress={props.choose}
      leading={<Glyph path={props.path} size={22} weight={1.5} color={token("accent-foreground")} />}
      trailing={props.latency ? <Latency value={props.latency.latency} timeout={zh.timeout} measuring={pending(props.latency) ? zh.measuring : undefined} size={12} /> : undefined} />;

  const spin = createMotion();
  effect(() => {
    if (testing()) spin.play("spin");
    else spin.reset();
  });

  const action = <GlassButton label={testing() ? zh.testing : zh.test} round={!testing()} onPress={measureAll} class={testing() ? "px-3 gap-1.5" : ""}>
    <If when={testing()} else={<Glyph path={glyphs.gauge} size={22} weight={2} color={token(available() ? "foreground" : "faint")} />}>
      <View style={spin.style}><Glyph path={glyphs.spinner} size={16} weight={2.4} color={token("foreground")} /></View>
      <Text class="text-foreground text-[15px] font-medium">{`${done()} / ${run().length}`}</Text>
    </If>
  </GlassButton>;

  // The shared page frame (D31): a centred title, content that scrolls under the bar with the
  // system's scroll edge, room above the tab bar.
  return <View class="flex-1 bg-background">
    <CollapsingPage title={zh.nodes} back={props.back} bottom={props.bottom} actions={action}>
      <If when={available()} else={
        <View class="items-center px-10 pt-16 gap-2">
          <View class="size-14 rounded-full bg-field items-center justify-center mb-2">
            <Glyph path={glyphs.route} size={28} weight={2} color={token("muted-foreground")} />
          </View>
          <Text class="text-foreground text-[17px] font-semibold text-center">{zh.directTitle}</Text>
          <Text class="text-muted-foreground text-[15px] text-center">{zh.directBody}</Text>
        </View>
      }>
        <View class="mx-4 h-9 rounded-full bg-field flex-row items-center pl-3 gap-2">
          <Glyph path={glyphs.search} size={17} weight={2.2} color={token("muted-foreground")} />
          <Input class="flex-1 h-9 text-foreground text-[17px]" accessibilityLabel={zh.search} placeholder={zh.search}
            value={home.query()} onChange={({ value }) => home.query.set(value)} />
        </View>
        <Scroll horizontal class="mt-2.5 grow-0" contentClass="px-4 gap-1.5 flex-row">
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

        <View class="mt-3">
          {/* No line under the title (D31): what the list is (subscription, state, mode, count) heads it. */}
          <Text class="text-muted-foreground text-[13px] px-8 pb-1.5 line-clamp-1" accessibilityLiveRegion="polite">{subtitle()}</Text>
          {/* One card per policy group (D52), as 订阅 and 规则 have them: its head says what it uses now, its
              chevron opens it onto its choices. Global mode is one card, GLOBAL. */}
          <If when={smart()} else={
            <Group class="mb-3">
              <CardHead title="GLOBAL" stats={globalStats()} opened={cardOpen(9)} toggle={() => toggleCard(9)} chosen={false} chosenLabel=""
                trailing={<Latency value={home.bypass() ? null : home.node().latency} timeout={zh.timeout} size={12} />} />
              <If when={cardOpen(9)}>
                <Way path={glyphs.bolt} title={zh.groups[1]} detail={zh.lowest(nodes[0].name)} chosen={home.globalVia() === "auto"}
                  choose={() => home.chooseGlobal("auto")} latency={nodes[0]} />
                <RegionRows group={0} />
                <Way path={glyphs.branch} title={zh.groups[0]} detail={zh.groupCurrent(home.selections()[0].name)} chosen={home.globalVia() === "group"}
                  choose={() => home.chooseGlobal("group")} latency={home.selections()[0]} />
                <Way path={glyphs.direct} title="DIRECT" detail={zh.modes.direct} chosen={home.globalVia() === "direct"}
                  choose={() => home.chooseGlobal("direct")} />
              </If>
            </Group>
          }>
            <Each of={[0, 1, 2, 3]}>{group => {
              const any = () => membersOf(group()).some(matches);
              return <If when={any()}>
                <Group class="mb-3">
                  <CardHead title={zh.groups[group()]} stats={groupStats(group())} opened={cardOpen(group())} toggle={() => toggleCard(group())}
                    chosen={false} chosenLabel=""
                    trailing={<Latency value={selectedIn(group()).latency} timeout={zh.timeout} measuring={pending(selectedIn(group())) ? zh.measuring : undefined} size={12} />} />
                  <If when={cardOpen(group())}>
                    <If when={group() === 0 && !filtered()}>
                      <Way path={glyphs.bolt} title={zh.groups[1]} detail={zh.lowest(nodes[0].name)} chosen={home.automatic()}
                        choose={() => home.automatic.set(true)} latency={nodes[0]} />
                    </If>
                    <RegionRows group={group()} />
                  </If>
                </Group>
              </If>;
            }}</Each>
            <If when={!filtered()}>
              <Group class="mb-3">
                <CardHead title={zh.groups[4]} stats={zh.modes.direct} opened={false} chosen={false} chosenLabel=""
                  trailing={<Text class="text-muted-foreground text-[12px] pr-2">DIRECT</Text>} />
              </Group>
            </If>
          </If>
          <If when={!pool().some(matches)}>
            <Text class="text-muted-foreground text-[15px] px-8 py-2">{zh.empty}</Text>
          </If>
          <If when={home.mode() === "global"}>
            <Text class="text-muted-foreground text-[13px] px-8 -mt-1">{zh.globalNote}</Text>
          </If>
        </View>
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
  const setValue = (key: string, value: Value) => draft.update(current => ({ ...current, values: { ...current.values, [key]: value } }));
  const protocol = () => protocolOf(draft().protocol);
  const changed = () => creating || JSON.stringify(draft()) !== JSON.stringify(settingsOf(server));
  const edited = () => !creating && edits().has(server);
  const port = () => Number(draft().port);
  const valid = () => !!draft().name.trim() && !!draft().server.trim() && Number.isInteger(port()) && port() >= 1 && port() <= 65535;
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
      subscriptionStore.addManualNode(node, zh.manualSource);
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
  const label = (key: string) => say(fieldNames[key] ?? fieldNames[key.split(".").pop()!] ?? [key, key]);
  const shown = (field: Field, value: Value) => typeof value === "string" && value === "" && field.kind === "choice" ? zh.none : String(value);
  const sections: { id: Section; title: string }[] = [
    { id: "auth", title: zh.auth }, { id: "transport", title: zh.transportSection }, { id: "tls", title: "TLS" }, { id: "advanced", title: zh.advanced },
  ];
  function FieldRow(props: { field: Field; divider: boolean }) {
    const field = props.field;
    const value = () => draft().values[field.key] ?? "";
    if (field.kind === "toggle") return <Cell title={label(field.key)} divider={props.divider}
      trailing={<Toggle checked={value() === true} label={label(field.key)} onChange={next => setValue(field.key, next)} />} />;
    if (field.kind === "choice") return <Cell title={label(field.key)} value={shown(field, value())} chevron field divider={props.divider}
      onPress={() => openChoice(field)} />;
    return <FieldCell label={label(field.key)} value={String(value())} mono={field.kind !== "text"} divider={props.divider}
      keyboardType={field.kind === "number" ? "number-pad" : "default"} onChange={next => setValue(field.key, next)} />;
  }
  const choose = props.choose;
  function openChoice(field: Field) {
    choose({ title: label(field.key), value: () => String(draft().values[field.key] ?? ""),
      options: (field.options ?? []).map(id => ({ id, label: id === "" ? zh.none : id })), choose: id => setValue(field.key, id) });
  }
  return <View class="flex-1 bg-background">
    <CollapsingPage title={creating ? zh.newNode : nodeName(server)} back={props.back} bottom={props.bottom}
      actions={<BarAction testID="save-node" label={zh.save} onPress={save} disabled={!changed() || !valid()} />}>
      <Group>
        <Cell title={zh.protocolRow} value={protocol().label} chevron field onPress={() => props.choose({
          title: zh.protocolRow, value: () => draft().protocol, options: protocols.map(item => ({ id: item.id, label: item.label })), choose: switchTo,
        })} />
      </Group>
      <Group note={creating ? undefined : zh.fromSubscription(chosenProfile()?.title ?? zh.profile)}>
        <FieldCell label={zh.nameRow} value={draft().name} onChange={value => set({ name: value })} />
        <If when={creating}>
          <Cell title={zh.regionRow} value={regions[region()].name} chevron field divider onPress={() => props.choose({
            title: zh.regionRow, value: () => String(region()), options: regions.map(item => ({ id: String(item.index), label: item.name })),
            choose: id => region.set(Number(id)),
          })} />
        </If>
        <FieldCell label={zh.serverRow} value={draft().server} keyboardType="url" mono divider onChange={value => set({ server: value })} />
        <FieldCell label={zh.portRow} value={draft().port} keyboardType="number-pad" mono divider onChange={value => set({ port: value })} />
      </Group>
      <If when={!!draft().port && !valid() && !!draft().name.trim() && !!draft().server.trim()}>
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
