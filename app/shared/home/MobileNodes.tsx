import { Clipboard, cleanup, createMotion, effect, safeArea, Scroll, signal, Text, token, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { JSX } from "nsh/types";
import { Glyph } from "../../ui/Controls";
import { Flag } from "../../ui/Flag";
import { GlassButton, glyphs, Latency, ListRow, OptionSheet } from "../../ui/Mobile";
import { nodes, regions, type Node, type Region } from "../fixtures/home";
import type { HomeState } from "../state";
import { zh } from "../zh";

// The phone node page (iOS home board, 首页 › 节点): a fixed header, search and region chips, then
// one grouped list. Smart mode lists the strategy groups as an accordion; Global mode lists the
// GLOBAL choices flat; Direct mode and a disconnected tunnel explain why there is nothing to pick.

const best = (members: Node[]) => {
  const known = members.map(server => server.latency).filter((value): value is number => value !== null);
  return known.length ? Math.min(...known) : null;
};
// Regions in order of their fastest node; regions that time out go last.
const ordered = [...regions].sort((a, b) =>
  (best(nodes.filter(server => server.region === a)) ?? Infinity) - (best(nodes.filter(server => server.region === b)) ?? Infinity));
// The groups beyond 节点选择 and what they may use (AI 服务 only reaches the United States here).
const members = [nodes, nodes, nodes, nodes.filter(server => server.region.index === 4)];

export function MobileNodes(props: { home: HomeState; back: () => void; bottom: number }) {
  const home = props.home;
  const top = () => safeArea().top;
  const smart = () => home.mode() === "smart";
  // The list comes from the subscription in use, not from the running kernel: it shows (and a node
  // can be chosen for the next connection) while disconnected too. Direct mode has no nodes to use.
  const available = () => home.mode() !== "direct";

  // 全部测速: every node in turn, fastest regions first, as the board's 3 / 8 shows.
  const queue = ordered.flatMap(region => nodes.filter(server => server.region === region));
  const done = signal(queue.length);
  const testing = () => done() < queue.length;
  let timer: ReturnType<typeof setInterval> | undefined;
  cleanup(() => clearInterval(timer));
  function measureAll() {
    clearInterval(timer);
    if (testing()) {
      done.set(queue.length);
      return;
    }
    done.set(0);
    timer = setInterval(() => {
      done.update(count => count + 1);
      if (done() >= queue.length) clearInterval(timer);
    }, 450);
  }
  const pending = (server: Node) => testing() && queue.indexOf(server) >= done();
  const excluded = signal<Node[]>([]);

  const query = () => home.query().trim().toLowerCase();
  const filtered = () => home.region() !== -1 || !!query();
  const matches = (server: Node) => (home.region() === -1 || home.region() === server.region.index)
    && `${server.region.name}${server.name}${server.protocol}`.toLowerCase().includes(query());
  const openGroup = signal(0);
  const openRegion = signal<number[]>([home.node().region.index, home.node().region.index, -1, -1]);
  const isOpen = (group: number, region: Region) => filtered() || openRegion()[group] === region.index;
  const toggleRegion = (group: number, region: Region) =>
    openRegion.update(open => open.map((value, index) => index === group ? (value === region.index ? -1 : region.index) : value));

  function subtitle() {
    if (home.mode() === "direct") return `${zh.profile} · ${zh.modes.direct} · ${zh.count(nodes.length)}`;
    if (home.phase() === "off" && !testing()) return `${zh.profile} · ${zh.notConnected} · ${zh.modes[home.mode()]} · ${zh.count(nodes.length)}`;
    if (testing()) return `${zh.profile} · ${zh.modes[home.mode()]} · ${zh.testingAll(done(), queue.length)}`;
    if (home.mode() === "global") return `${zh.profile} · ${zh.modes.global} · GLOBAL · ${zh.count(nodes.length)}`;
    return `${zh.profile} · ${zh.modes.smart} · ${zh.policies} · ${zh.count(nodes.length)}`;
  }

  function choose(server: Node, group: number) {
    if (home.mode() === "global") home.select(server);
    else if (group === 0) {
      home.automatic.set(false);
      home.select(server, 0);
    } else home.select(server, group);
  }
  const selectedIn = (group: number) => group === 0 ? home.node() : group === 1 ? nodes[0] : home.selections()[group];
  const selected = (server: Node, group: number) => home.mode() === "global"
    ? home.globalVia() === "node" && home.node() === server
    : group === 0 ? !home.automatic() && home.node() === server : home.selections()[group] === server;

  // The node whose ⓘ was pressed: its actions open in a bottom sheet (no pop-up menus).
  const inspecting = signal<Node | null>(null);
  /** A node row: tapping uses it; ⓘ opens what else can be done with it (measure, copy, exclude). */
  function NodeLine(props: { server: Node; group: number; inset: number; divider: boolean }) {
    const server = props.server;
    const off = () => excluded().includes(server);
    return <ListRow title={server.name} detail={off() ? `${server.protocol} · ${zh.excluded}` : server.protocol}
      inset={props.inset} divider={props.divider} strong={selected(server, props.group)}
      accessory={selected(server, props.group) ? "check" : "none"} selected={selected(server, props.group)}
      disabled={props.group === 1} onPress={() => choose(server, props.group)}
      trailing={<View class="flex-row items-center gap-1">
        <Latency value={server.latency} timeout={zh.timeout} measuring={pending(server) ? zh.measuring : undefined} />
        <Button accessibilityLabel={zh.copyInfo} onPress={() => inspecting.set(server)} class="size-8 items-center justify-center active:opacity-60">
          <Glyph path={glyphs.info} size={18} weight={2} color={token("accent-foreground")} />
        </Button>
      </View>} />;
  }

  /** Regions as an accordion, each with its nodes; under a group the rows sit one step in. */
  function RegionRows(props: { group: number; inset: number; first: boolean }) {
    return <Each of={ordered}>{(region, index) => {
      const rows = () => members[props.group].filter(server => server.region === region() && matches(server));
      const open = () => isOpen(props.group, region());
      return <If when={rows().length > 0}>
        <ListRow title={region().name} detail={zh.count(rows().length)} inset={props.inset} divider={!props.first || index() > 0}
          leading={<Flag code={region().code} size={18} ring={token("flag-ring")} />}
          accessory={open() ? "open" : "closed"} expanded={open()} onPress={() => toggleRegion(props.group, region())}
          trailing={<Latency value={best(rows())} timeout={zh.timeout}
            measuring={rows().some(pending) ? zh.measuring : undefined} />} />
        <If when={open()}>
          <Each of={rows()}>{server => <NodeLine server={server()} group={props.group} inset={props.inset + 20} divider />}</Each>
        </If>
      </If>;
    }}</Each>;
  }

  function GroupHeader(props: { group: number; open: boolean; onPress: () => void; divider: boolean; trailing: JSX.Element }) {
    return <ListRow header title={zh.groups[props.group]} inset={14} divider={props.divider} expanded={props.open} onPress={props.onPress}
      leading={<Glyph path={props.open ? glyphs.up : glyphs.down} size={16} weight={2.4} color={token("muted-foreground")} />}
      trailing={props.trailing} />;
  }

  function Current(props: { server: Node }) {
    return <View class="flex-row items-center gap-1.5">
      <Flag code={props.server.region.code} size={18} ring={token("flag-ring")} />
      <Text class="text-muted-foreground text-[15px]">{props.server.name}</Text>
      <Latency value={props.server.latency} timeout={zh.timeout} measuring={pending(props.server) ? zh.measuring : undefined} />
    </View>;
  }

  const spin = createMotion();
  effect(() => {
    if (testing()) spin.play("spin");
    else spin.reset();
  });

  return <View class="flex-1 bg-background">
    <View class="flex-row items-center justify-between px-4 h-11" style={{ marginTop: top() }}>
      <GlassButton label={zh.backHome} round onPress={props.back}>
        <Glyph path={glyphs.back} size={22} weight={2.2} color={token("foreground")} />
      </GlassButton>
      <View class="absolute left-16 right-16 items-center">
        <Text class="text-foreground text-[17px] font-semibold" role="header">{zh.nodes}</Text>
        <Text class="text-muted-foreground text-[12px] line-clamp-1">{subtitle()}</Text>
      </View>
      <GlassButton label={testing() ? zh.testing : zh.test} round={!testing()} onPress={measureAll} class={testing() ? "px-3 gap-1.5" : ""}>
        <If when={testing()} else={<Glyph path={glyphs.gauge} size={22} weight={2} color={token(available() ? "foreground" : "faint")} />}>
          <View style={spin.style}><Glyph path={glyphs.spinner} size={16} weight={2.4} color={token("foreground")} /></View>
          <Text class="text-foreground text-[15px] font-medium">{`${done()} / ${queue.length}`}</Text>
        </If>
      </GlassButton>
    </View>

    <If when={available()} else={
      <View class="flex-1 items-center justify-center px-10 gap-2" style={{ paddingBottom: props.bottom }}>
        <View class="size-14 rounded-full bg-field items-center justify-center mb-2">
          <Glyph path={glyphs.route} size={28} weight={2} color={token("muted-foreground")} />
        </View>
        <Text class="text-foreground text-[17px] font-semibold text-center">{zh.directTitle}</Text>
        <Text class="text-muted-foreground text-[15px] text-center">{zh.directBody}</Text>
      </View>
    }>
      <View class="mx-4 mt-2 h-9 rounded-full bg-field flex-row items-center pl-3 gap-2">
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

      <Scroll class="flex-1 mt-3" contentClass="px-4" contentStyle={{ paddingBottom: props.bottom + 16 }}>
        <View class="rounded-2xl overflow-hidden bg-list">
          <If when={smart()} else={
            <>
              <ListRow title={zh.groups[1]} detail={zh.lowest(nodes[0].name)} inset={16} selected={home.globalVia() === "auto"}
                leading={<Glyph path={glyphs.bolt} size={16} weight={2} color={token("accent-foreground")} />}
                accessory={home.globalVia() === "auto" ? "check" : "none"} onPress={() => home.chooseGlobal("auto")}
                trailing={<Latency value={nodes[0].latency} timeout={zh.timeout} measuring={pending(nodes[0]) ? zh.measuring : undefined} />} />
              <RegionRows group={0} inset={16} first={false} />
              <ListRow title={zh.groups[0]} detail={zh.groupCurrent(home.selections()[0].name)} inset={16} divider selected={home.globalVia() === "group"}
                leading={<Glyph path={glyphs.branch} size={16} weight={2} color={token("accent-foreground")} />}
                accessory={home.globalVia() === "group" ? "check" : "none"} onPress={() => home.chooseGlobal("group")}
                trailing={<Latency value={home.selections()[0].latency} timeout={zh.timeout} />} />
              <ListRow title="DIRECT" detail={zh.modes.direct} inset={16} divider selected={home.globalVia() === "direct"}
                leading={<Glyph path={glyphs.direct} size={16} weight={2} color={token("accent-foreground")} />}
                accessory={home.globalVia() === "direct" ? "check" : "none"} onPress={() => home.chooseGlobal("direct")} />
            </>
          }>
            <Each of={[0, 1, 2, 3]}>{group => {
              const open = () => filtered() || openGroup() === group();
              const any = () => members[group()].some(matches);
              return <If when={any()}>
                <GroupHeader group={group()} open={open()} divider={group() > 0}
                  onPress={() => openGroup.set(openGroup() === group() ? -1 : group())}
                  trailing={<Current server={selectedIn(group())} />} />
                <If when={open()}>
                  <If when={group() === 0 && !filtered()}>
                    <ListRow title={zh.groups[1]} detail={zh.lowest(nodes[0].name)} inset={32} selected={home.automatic()}
                      leading={<Glyph path={glyphs.bolt} size={16} weight={2} color={token("accent-foreground")} />}
                      accessory={home.automatic() ? "check" : "none"} onPress={() => home.automatic.set(true)}
                      trailing={<Latency value={nodes[0].latency} timeout={zh.timeout} measuring={pending(nodes[0]) ? zh.measuring : undefined} />} />
                  </If>
                  <RegionRows group={group()} inset={32} first={group() !== 0 || filtered()} />
                </If>
              </If>;
            }}</Each>
            <If when={!filtered()}>
              <ListRow header title={zh.groups[4]} inset={14} divider
                leading={<Glyph path={glyphs.down} size={16} weight={2.4} color={token("muted-foreground")} />}
                trailing={<Text class="text-muted-foreground text-[15px]">DIRECT</Text>} />
            </If>
          </If>
          <If when={!nodes.some(matches)}>
            <Text class="text-muted-foreground text-[15px] p-4">{zh.empty}</Text>
          </If>
        </View>
        <If when={home.mode() === "global"}>
          <Text class="text-muted-foreground text-[13px] mt-2.5 px-1">{zh.globalNote}</Text>
        </If>
      </Scroll>
    </If>
    <OptionSheet open={!!inspecting()} title={inspecting()?.name} onClose={() => inspecting.set(null)} cancel={zh.cancel}
      options={inspecting() ? [
        { id: "measure", label: zh.measure, icon: glyphs.gauge },
        { id: "copy", label: zh.copyInfo, icon: glyphs.copy },
        { id: "exclude", label: excluded().includes(inspecting()!) ? zh.include : zh.exclude, icon: excluded().includes(inspecting()!) ? glyphs.plus : glyphs.minus },
      ] : []}
      onSelect={id => {
        const server = inspecting();
        if (!server) return;
        if (id === "measure") measureAll();
        else if (id === "copy") void Clipboard.writeText(`${server.name} · ${server.region.name} · ${server.protocol}`);
        else if (id === "exclude") excluded.update(list => list.includes(server) ? list.filter(item => item !== server) : [...list, server]);
      }} />
  </View>;
}
