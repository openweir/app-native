import { createMotion, effect, signal, Text, token, untracked, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { JSX } from "nsh/types";
import { Glyph, Turn } from "../../ui/Controls";
import { feel, unfold } from "../../ui/feel";
import { Flag } from "../../ui/Flag";
import { CardRow, Cell, CollapsingPage, GlassButton, glyphs, Group, Latency, Surface } from "../../ui/Mobile";
import type { Node } from "../fixtures/home";
import { errorText } from "../live";
import type { HomeState } from "../state";
import { say } from "../strings/feedback";
import { zh } from "../zh";
import { OTHER_REGION, type LiveGroup, type LiveRegion } from "./business";
import { nodeLabel } from "./label";
import { bestDelay } from "./latency";
import { groupLayout, isAutomatic, kindName, leadRegion, lone } from "./layout";
import { hasProfile } from "./profiles";
import { nodeSummary } from "./summary";
import { findsWarp, warpDetail } from "./warp";

function MeasureButton(props: { home: HomeState; available: boolean }) {
  const spin = createMotion();
  effect(() => {
    if (props.home.testing()) spin.play("spin");
    else spin.reset();
  });
  return <GlassButton label={props.home.testing() ? zh.measuring : zh.test} round={!props.home.testing()}
    onPress={() => { if (props.available) void props.home.testDelays(); }} class={props.home.testing() ? "px-3 gap-1.5" : ""}>
    <If when={props.home.testing()} else={<Glyph path={glyphs.refresh} size={26} weight={1.8} color={token(props.available ? "foreground" : "faint")} />}>
      <View style={spin.style}><Glyph path={glyphs.spinner} size={16} weight={2.4} color={token("foreground")} /></View>
      <Text class="text-foreground text-[15px] font-medium">{zh.measuring}</Text>
    </If>
  </GlassButton>;
}

function uses(group: LiveGroup) {
  const kind = kindName(group.kind);
  return [kind ? say(kind) : group.kind, nodeLabel(group.now)].filter(Boolean).join(" · ");
}

const muted = () => token("muted-foreground");
export function Icon(props: { path: string }) {
  return <Glyph path={props.path} size={22} weight={1.5} color={muted()} />;
}
export function NodeMark(props: { code: string }) {
  return <If when={props.code !== OTHER_REGION} else={<Icon path={glyphs.globe} />}>
    <Flag code={props.code} size={22} ring={token("flag-ring")} />
  </If>;
}

const GLOBAL = "GLOBAL";

export function LiveNodes(props: { home: HomeState; back: () => void; bottom: number; openGroup: (name: string) => void }) {
  const home = props.home;
  const groups = () => home.groups();
  const listedGroups = () => home.listedGroups();
  const global = () => home.mode() === "global";
  const globalGroup = () => groups().find(group => group.name === GLOBAL);
  const globalNodes = () => (globalGroup()?.regions ?? []).filter(row => row.own).flatMap(row => row.nodes);
  const autoNode = () => groups().find(group => group.name === home.globalAuto())?.node ?? null;
  const autoChosen = () => !!home.globalAuto() && globalGroup()?.now === home.globalAuto();
  const listed = () => global() ? globalNodes().length > 0 : listedGroups().length > 0;
  const available = () => home.mode() !== "direct" && listed();
  const summary = () => nodeSummary({
    mode: home.mode(), testing: home.testing(), progress: home.delayProgress(),
    groups: listedGroups().length, nodes: global() ? globalNodes().length : home.nodes().length, tested: home.testedMinutes(),
  });
  const query = signal("");
  const failed = signal("");
  const shown = () => {
    const text = query().trim().toLowerCase();
    return globalNodes().filter(server => `${server.region.name}${server.name}${server.protocol}`.toLowerCase().includes(text));
  };
  const warpShown = () => findsWarp(globalGroup(), query().trim().toLowerCase());
  const choose = (name: string) => {
    const group = globalGroup();
    if (!group?.selectable || group.now === name) return;
    feel.select();
    failed.set("");
    home.selectIn(group.name, name).catch(error => failed.set(errorText(error)));
  };
  return <View class="flex-1" classList={{ "bg-background": Surface() !== "glass" }}>
    <CollapsingPage title={zh.nodes} back={props.back} bottom={props.bottom} actions={<MeasureButton home={home} available={available()} />}
      refresh={available() ? () => void home.testDelays() : undefined}>
      <If when={home.mode() !== "direct"} else={
        <Empty title={zh.directTitle} body={zh.directBody} />
      }>
        <If when={listed()} else={!hasProfile() ? <Empty title={zh.noProfileTitle} body={zh.noProfileBody} />
          : global() ? <Empty title={zh.noNodesTitle} body={zh.noNodesBody} /> : <Empty title={zh.noGroupsTitle} body={zh.noGroupsBody} />}>
          <Text class="text-muted-foreground text-[13px] px-8 pb-1.5 line-clamp-2" accessibilityLiveRegion="polite">{summary()}</Text>
          <If when={global()} else={
            <Group card>
              <Each of={listedGroups()} key={group => group.name}>{(group, index) =>
                <Cell title={nodeLabel(group().name)} note={uses(group())} divider={index() > 0} chevron onPress={() => props.openGroup(group().name)}
                  trailing={group().node ? <Latency value={group().node!.latency} timeout={zh.timeout} size={15} /> : undefined} />
              }</Each>
            </Group>
          }>
            <SearchField value={query()} onChange={query.set} />
            <If when={failed()}>
              <Text class="text-destructive text-[13px] px-8 pb-2" accessibilityLiveRegion="assertive">{failed()}</Text>
            </If>
            <If when={home.globalAuto() && !query().trim()}>
              <Group card>
                <CardRow flat check title={nodeLabel(home.globalAuto()!)} detail={autoNode() ? nodeLabel(autoNode()!.name) : undefined}
                  leading={<Icon path={glyphs.gauge} />}
                  chosen={autoChosen()} disabled={!globalGroup()?.selectable} onPress={() => choose(home.globalAuto()!)}
                  trailing={autoNode() ? <Latency value={autoNode()!.latency} timeout={zh.timeout} size={12} /> : undefined} />
              </Group>
            </If>
            <If when={shown().length > 0} else={<If when={!warpShown()}><Text class="text-muted-foreground text-[15px] px-8 py-2">{zh.empty}</Text></If>}>
              <Group card>
                <Each of={shown()} key={server => server.name}>{(server, index) => {
                  const chosen = () => globalGroup()?.now === server().name;
                  return <CardRow flat check title={nodeLabel(server().name)} divider={index() > 0}
                    detail={home.measuring(server().name) ? `${zh.measuring}…` : server().protocol}
                    leading={<NodeMark code={server().region.code} />}
                    chosen={chosen()} disabled={!globalGroup()?.selectable} onPress={() => choose(server().name)}
                    trailing={<Latency value={server().latency} timeout={zh.timeout} size={12} />} />;
                }}</Each>
              </Group>
            </If>
            <If when={warpShown()}><WarpRow home={home} group={globalGroup()!} choose={choose} /></If>
          </If>
        </If>
      </If>
    </CollapsingPage>
  </View>;
}

function WarpRow(props: { home: HomeState; group: LiveGroup; choose: (name: string) => void }) {
  const node = () => props.group.warp!.node;
  const available = () => props.group.warp!.available;
  return <Group card>
    <CardRow flat check title={nodeLabel(node().name)} dim={!available()}
      detail={props.home.measuring(node().name) ? `${zh.measuring}…` : warpDetail(available())} leading={<Icon path={glyphs.link} />}
      chosen={props.group.follow == null && props.group.now === node().name} disabled={!available() || !props.group.selectable}
      onPress={() => props.choose(node().name)} trailing={<Latency value={node().latency} timeout={zh.timeout} size={12} />} />
  </Group>;
}

function SearchField(props: { value: string; onChange: (value: string) => void }) {
  return <View class="mx-4 mb-3 h-9 rounded-full bg-field flex-row items-center pl-3 gap-2">
    <Glyph path={glyphs.search} size={17} weight={2.2} color={muted()} />
    <Input class="flex-1 h-9 caret-ring text-foreground text-[17px]" style={{ placeholderColor: token("faint") }} accessibilityLabel={zh.search} placeholder={zh.search}
      value={props.value} onChange={({ value }) => props.onChange(value)} />
  </View>;
}

function Empty(props: { title: string; body: string }) {
  return <View class="items-center px-10 pt-16 gap-2">
    <View class="size-14 rounded-full bg-field items-center justify-center mb-2">
      <Glyph path={glyphs.route} size={28} weight={2} color={token("muted-foreground")} />
    </View>
    <Text class="text-foreground text-[17px] font-semibold text-center">{props.title}</Text>
    <Text class="text-muted-foreground text-[15px] text-center">{props.body}</Text>
  </View>;
}

export function LiveGroupPage(props: { home: HomeState; name: string; back: () => void; bottom: number }) {
  const home = props.home;
  const group = () => home.groups().find(item => item.name === props.name);
  const query = signal("");
  const failed = signal("");
  const opened = signal<Record<string, boolean>>({});
  const chosenRow = (row: LiveRegion) => !!group() && home.regionChosenIn(group()!, row);
  const lead = untracked(() => leadRegion(group(), chosenRow));
  const unfolded = lead?.open ? lead.code : null;
  const layout = () => groupLayout(group(), lead?.code ?? null);
  const text = () => query().trim().toLowerCase();
  const matches = (row: LiveRegion, server: Node) => `${row.region.name}${server.name}${server.protocol}`.toLowerCase().includes(text());
  const shown = () => layout().regions.map(row => ({ row, nodes: text() ? row.nodes.filter(server => matches(row, server)) : row.nodes }))
    .filter(item => item.nodes.length > 0);
  const isOpen = (row: LiveRegion) => row.own && (!!text() || (opened()[row.region.code] ?? row.region.code === unfolded));
  const toggle = (row: LiveRegion) => { feel.select(); opened.update(previous => ({ ...previous, [row.region.code]: !isOpen(row) })); };
  effect(() => {
    if (text()) return;
    for (const row of layout().regions) if (lone(row) || isOpen(row)) untracked(() => void home.testRegion(row));
  });
  const settled = () => group()?.follow == null;
  const choose = (proxy: string) => {
    const current = group();
    if (!current?.selectable || current.now === proxy && settled()) return;
    feel.select();
    failed.set("");
    home.selectIn(current.name, proxy).catch(error => failed.set(errorText(error)));
  };
  const chooseRegion = (row: LiveRegion) => {
    const current = group();
    if (!current?.selectable || chosenRow(row)) return;
    feel.select();
    failed.set("");
    home.chooseRegionIn(current, row).catch(error => failed.set(errorText(error)));
  };
  const chooseLone = (row: LiveRegion) => {
    const current = group();
    if (!current?.selectable || home.loneChosenIn(current, row)) return;
    feel.select();
    failed.set("");
    home.chooseLoneIn(current, row).catch(error => failed.set(errorText(error)));
  };
  const member = (name: string) => home.groups().find(item => item.name === name);
  const latency = (value: number | null | undefined) => <Latency value={value} timeout={zh.timeout} size={12} />;
  const nodeRow = (row: LiveRegion, server: Node, divider: boolean) => {
    const alone = lone(row);
    const chosen = () => alone ? !!group() && home.loneChosenIn(group()!, row) : settled() && group()?.now === server.name;
    return <CardRow flat check title={nodeLabel(server.name)} divider={divider}
      detail={home.measuring(server.name) ? `${zh.measuring}…` : server.protocol}
      leading={<NodeMark code={row.region.code} />}
      chosen={chosen()} disabled={!group()?.selectable}
      onPress={() => alone ? chooseLone(row) : choose(server.name)} trailing={latency(server.latency)} />;
  };
  const regionDetail = (row: LiveRegion, count: number) => text() ? zh.results(count)
    : row.nodes.some(server => home.measuring(server.name)) ? `${zh.measuring}…` : zh.count(count);
  const warpShown = () => findsWarp(group(), text());
  const nothing = () => (!text() ? layout().members.length + layout().exits.length : 0) + shown().length === 0 && !warpShown();
  return <View class="flex-1" classList={{ "bg-background": Surface() !== "glass" }}>
    <CollapsingPage title={nodeLabel(props.name)} back={props.back} bottom={props.bottom}>
      <SearchField value={query()} onChange={query.set} />
      <If when={failed()}>
        <Text class="text-destructive text-[13px] px-8 pb-2" accessibilityLiveRegion="assertive">{failed()}</Text>
      </If>
      <If when={!nothing()} else={<Text class="text-muted-foreground text-[15px] px-8 py-2">{zh.empty}</Text>}>
        <If when={!text()}>
          <Each of={layout().members}>{name => {
            const chosen = () => settled() && group()?.now === name();
            const node = () => member(name())?.node ?? null;
            return <Group card>
              <CardRow flat check title={nodeLabel(name())} detail={node() ? nodeLabel(node()!.name) : undefined}
                leading={<Icon path={isAutomatic(member(name())?.kind) ? glyphs.gauge : glyphs.branch} />}
                chosen={chosen()} disabled={!group()?.selectable} onPress={() => choose(name())}
                trailing={node() ? latency(node()!.latency) : undefined} />
            </Group>;
          }}</Each>
        </If>
        <Each of={shown()} key={item => item.row.region.code}>{item =>
          <Group card>
            <If when={!lone(item().row)} else={nodeRow(item().row, item().nodes[0], false)}>
              <CardRow flat check title={item().row.region.name} detail={regionDetail(item().row, item().nodes.length)}
                label={`${item().row.region.name}，${regionDetail(item().row, item().nodes.length)}`}
                leading={item().row.own ? <Disclose open={isOpen(item().row)} name={item().row.region.name} onPress={() => toggle(item().row)} /> : <Icon path={glyphs.gauge} />}
                chosen={chosenRow(item().row)} disabled={!group()?.selectable} onPress={() => chooseRegion(item().row)}
                trailing={latency(bestDelay(item().nodes))} />
              <If when={isOpen(item().row)}>
                <Each of={item().nodes} key={server => server.name}>{server => nodeRow(item().row, server(), true)}</Each>
              </If>
            </If>
          </Group>
        }</Each>
        <If when={warpShown()}><WarpRow home={home} group={group()!} choose={choose} /></If>
        <If when={!text()}>
          <Each of={layout().exits}>{name => {
            const chosen = () => settled() && group()?.now === name();
            return <Group card>
              <CardRow flat check title={nodeLabel(name())} detail={name()}
                leading={<Icon path={name() === "REJECT" ? glyphs.close : glyphs.direct} />}
                chosen={chosen()} disabled={!group()?.selectable} onPress={() => choose(name())} />
            </Group>;
          }}</Each>
        </If>
      </If>
      <View class="h-2" />
    </CollapsingPage>
  </View>;
}

function Disclose(props: { open: boolean; name: string; onPress: () => void }): JSX.Element {
  return <Button accessibilityLabel={props.open ? zh.hideNodes(props.name) : zh.showNodes(props.name)} expanded={props.open} onPress={() => { unfold(); props.onPress(); }}
    class="size-11 -m-[11px] items-center justify-center active:opacity-60" android={{ ripple: { borderless: true, radius: 22 } }}>
    <Turn open={props.open}><Icon path={glyphs.forward} /></Turn>
  </Button>;
}
