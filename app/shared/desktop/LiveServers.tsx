import { effect, Scroll, signal, Text, token, untracked, View } from "nsh";
import { Button as Pressable, Input } from "nsh/base";
import type { JSX } from "nsh/types";
import { Flag } from "../../ui/Flag";
import { Glyph } from "../../ui/Controls";
import { Button, Empty, Icon, Label } from "../../ui/Desktop";
import { paths } from "../../ui/icons";
import { feedback, type Skin } from "../../ui/skin";
import type { Node } from "../fixtures/home";
import { OTHER_REGION, type LiveGroup, type LiveRegion } from "../home/business";
import { nodeLabel } from "../home/label";
import { groupLayout, isAutomatic, kindName, leadRegion, lone } from "../home/layout";
import { hasProfile } from "../home/profiles";
import { codeOf } from "../live";
import type { HomeState } from "../state";
import { latencyStore } from "../state/latency";
import { say } from "../strings/feedback";
import { zh } from "../zh";
import type { DesktopApp } from "./app";

function uses(group: LiveGroup) {
  const kind = kindName(group.kind);
  return [kind ? say(kind) : group.kind, nodeLabel(group.now)].filter(Boolean).join(" · ");
}
const best = (members: Node[]) => {
  const known = members.map(server => server.latency).filter((value): value is number => value !== null);
  return known.length ? Math.min(...known) : null;
};
const ICON = 20;
const GAP = 8;
const FRONT = 12;
const INSET = FRONT + ICON + GAP;

function Mark(props: { path: string }) {
  return <Glyph size={17} path={props.path} color={token("muted-foreground")} weight={1.7} />;
}
function NodeMark(props: { code: string }) {
  return <If when={props.code !== OTHER_REGION} else={<Mark path={paths.globe} />}><Flag code={props.code} size={18} ring={token("border")} /></If>;
}

function PanelRow(props: {
  skin: Skin; title: string; detail?: string; latency?: number | null; chosen?: boolean; disabled?: boolean;
  onPress?: () => void; lead: JSX.Element; inset: number; divider?: boolean; label?: string; expanded?: boolean; strong?: boolean;
}) {
  const delay = () => props.latency === null ? zh.timeout : props.latency === undefined ? "" : `${props.latency} ms`;
  const tone = () => props.latency === null || (props.latency ?? 0) > 300 ? "text-destructive" : (props.latency ?? 0) >= 100 ? "text-warning" : "text-success";
  const size = () => props.skin.header ? 14 : 13;
  return <Pressable accessibilityLabel={props.label ?? [props.title, props.detail, delay()].filter(Boolean).join("，")}
    selected={props.chosen} expanded={props.expanded} disabled={props.disabled || !props.onPress} onPress={() => props.onPress?.()} android={{ ripple: {} }}
    class={`flex-row items-center pr-3 ${feedback}`} style={{ minHeight: props.skin.row + 12, paddingLeft: props.inset, gap: GAP }}>
    <If when={props.divider}><View class="absolute top-0 right-3 h-px bg-foreground/10" style={{ left: props.inset }} /></If>
    <View class="items-center justify-center" style={{ width: ICON }}>{props.lead}</View>
    <View class="flex-1 gap-0.5 py-1">
      <Text class="shrink line-clamp-1 text-foreground" classList={{ "font-semibold": !!props.strong }} style={{ fontSize: size() }}>{props.title}</Text>
      <If when={props.detail}><Text class="text-muted-foreground line-clamp-1" style={{ fontSize: props.skin.header ? 12 : 11 }}>{props.detail!}</Text></If>
    </View>
    <Text class={`${tone()} font-medium`} style={{ fontSize: props.skin.header ? 13 : 12 }}>{delay()}</Text>
    <View class="items-center justify-center" style={{ width: 14 }}>
      <If when={props.chosen}><Glyph size={14} path={paths.check} color={token("primary")} weight={2.6} /></If>
    </View>
  </Pressable>;
}

function Disclose(props: { open: boolean; name: string; onPress: () => void }) {
  return <Pressable accessibilityLabel={props.open ? zh.hideNodes(props.name) : zh.showNodes(props.name)} expanded={props.open} onPress={props.onPress}
    class={`items-center justify-center rounded-md ${feedback}`} style={{ width: ICON + 8, height: ICON + 8, margin: -4 }}>
    <Mark path={props.open ? paths.chevronDown : paths.chevronRight} />
  </Pressable>;
}

function Box(props: { skin: Skin; children: JSX.Element }) {
  return <View class="mb-2 border border-foreground/10 overflow-hidden" style={{ borderRadius: props.skin.fluent ? 8 : 22 }}>{props.children}</View>;
}

export function LiveServers(props: { home: HomeState; skin: Skin; app?: DesktopApp; close?: () => void; header?: JSX.Element }) {
  const home = props.home;
  const skin = props.skin;
  const groups = () => home.groups();
  const listedGroups = () => home.listedGroups();
  const open = signal<Record<string, boolean>>({});
  let first = true;
  effect(() => {
    const groups = listedGroups();
    if (!first || !groups.length) return;
    first = false;
    untracked(() => open.set({ [(groups.find(group => group.node) ?? groups[0]).name]: true }));
  });
  const text = () => home.query().trim().toLowerCase();
  const matches = (row: LiveRegion, server: Node) => `${row.region.name}${server.name}${server.protocol}`.toLowerCase().includes(text());
  const fallback = () => home.lastTest()?.fallback ? zh.tcpFallback(latencyStore.value().method.toUpperCase()) : "";
  const global = () => home.mode() === "global";
  const globalGroup = () => groups().find(group => group.name === "GLOBAL");
  const globalNodes = () => (globalGroup()?.regions ?? []).filter(row => row.own).flatMap(row => row.nodes);
  const autoNode = () => groups().find(item => item.name === home.globalAuto())?.node ?? null;
  const named = (server: Node) => `${server.region.name}${server.name}${server.protocol}`.toLowerCase().includes(text());
  const listed = () => global() ? globalNodes().length > 0 : listedGroups().length > 0;
  const nodeDetail = (group: string, name: string, chosen: boolean, protocol: string) =>
    home.measuring(name) ? `${zh.measuring}…` : chosen && home.stillApplying(group) ? zh.applying : protocol;
  function choose(group: LiveGroup, name: string) {
    if (!group.selectable || group.now === name && group.follow == null) return;
    home.selectIn(group.name, name).catch(error => console.error(`node choice: ${codeOf(error)}`));
    props.close?.();
  }
  function chooseRegion(group: LiveGroup, row: LiveRegion) {
    if (!group.selectable || home.regionChosenIn(group, row)) return;
    home.chooseRegionIn(group, row).catch(error => console.error(`region choice: ${codeOf(error)}`));
    props.close?.();
  }
  function chooseLone(group: LiveGroup, row: LiveRegion) {
    if (!group.selectable || home.loneChosenIn(group, row)) return;
    home.chooseLoneIn(group, row).catch(error => console.error(`node choice: ${codeOf(error)}`));
    props.close?.();
  }
  const glassPanel = !!skin.mobile && !!skin.glass;
  return <View class="flex-1" classList={{ "bg-background": !!skin.mobile && !glassPanel }}>
    {props.header}
    <If when={hasProfile()} else={
      <View class="flex-1 justify-center"><Empty icon="link" title={zh.noProfileTitle} body={zh.noProfileBody}>
        <Button label={zh.subscriptionTitle} icon="link" onPress={() => props.app?.go(4)} />
      </Empty></View>
    }>
      <If when={home.mode() !== "direct"} else={<View class="flex-1 justify-center px-6"><Label tone="muted" class="text-center">{zh.direct}</Label></View>}>
        <If when={listed()} else={<View class="flex-1 justify-center"><Empty id="live-nodes-none" icon="layers"
          title={global() ? zh.noNodesTitle : zh.noGroupsTitle} body={global() ? zh.noNodesBody : zh.noGroupsBody} /></View>}>
          <View class="px-3 py-2">
            <View class="flex-row items-center gap-2 px-3 bg-foreground/5 border border-foreground/10"
              style={{ height: skin.header ? 34 : skin.fluent ? 32 : 30, borderRadius: skin.fluent ? 4 : 999 }}>
              <Icon name="search" size={13} tone="muted" />
              <Input class="flex-1 text-foreground h-full" style={{ fontSize: skin.header ? 14 : 13 }} accessibilityLabel={zh.search}
                placeholder={zh.search} value={home.query()} onChange={({ value }) => home.query.set(value)} />
            </View>
          </View>
          <If when={fallback()}><Label size="small" tone="muted" class="px-4 pb-1.5">{fallback()}</Label></If>
          <Scroll class="flex-1 px-3">
            <If when={!global()} else={<>
              <If when={home.globalAuto() && !text()}>
                <Box skin={skin}>
                  <PanelRow skin={skin} inset={FRONT} title={nodeLabel(home.globalAuto()!)} lead={<Mark path={paths.gauge} />}
                    detail={globalGroup()?.now === home.globalAuto() && home.stillApplying("GLOBAL") ? zh.applying : autoNode() ? nodeLabel(autoNode()!.name) : undefined}
                    latency={autoNode()?.latency} chosen={globalGroup()?.now === home.globalAuto()} disabled={!globalGroup()?.selectable}
                    onPress={() => choose(globalGroup()!, home.globalAuto()!)} />
                </Box>
              </If>
              <If when={globalNodes().some(named)} else={<Label tone="muted" class="p-3">{zh.empty}</Label>}>
                <Box skin={skin}>
                  <Each of={globalNodes().filter(named)} key={server => server.name}>{(server, index) => {
                    const chosen = () => globalGroup()?.now === server().name;
                    return <PanelRow skin={skin} inset={FRONT} divider={index() > 0} title={nodeLabel(server().name)} lead={<NodeMark code={server().region.code} />}
                      detail={nodeDetail("GLOBAL", server().name, chosen(), server().protocol)} latency={server().latency}
                      chosen={chosen()} disabled={!globalGroup()?.selectable} onPress={() => choose(globalGroup()!, server().name)} />;
                  }}</Each>
                </Box>
              </If>
            </>}>
            <Each of={listedGroups()} key={group => group.name}>{group => <GroupBox skin={skin} home={home} group={group()} text={text()}
              open={!!text() || !!open()[group().name]} toggle={() => open.update(previous => ({ ...previous, [group().name]: !previous[group().name] }))}
              matches={matches} choose={name => choose(group(), name)} chooseRegion={row => chooseRegion(group(), row)} chooseLone={row => chooseLone(group(), row)}
              nodeDetail={nodeDetail} />
            }</Each>
            <If when={!!text() && !listedGroups().some(group => group.regions.some(row => row.nodes.some(server => matches(row, server))))}>
              <Label tone="muted" class="p-3">{zh.empty}</Label>
            </If>
            </If>
          </Scroll>
          <View class="flex-row items-center justify-start gap-3 px-3.5 py-2.5 border-t border-foreground/10">
            <Label size="small" tone="muted">{zh.latency}</Label><Label size="small" tone="success">{"<100"}</Label>
            <Label size="small" tone="warning">100–300</Label><Label size="small" tone="destructive">{`>300 / ${zh.timeout}`}</Label>
          </View>
        </If>
      </If>
    </If>
  </View>;
}

function GroupBox(props: {
  skin: Skin; home: HomeState; group: LiveGroup; text: string; open: boolean; toggle: () => void;
  matches: (row: LiveRegion, server: Node) => boolean; choose: (name: string) => void; chooseRegion: (row: LiveRegion) => void;
  chooseLone: (row: LiveRegion) => void; nodeDetail: (group: string, name: string, chosen: boolean, protocol: string) => string;
}) {
  const home = props.home;
  const skin = props.skin;
  const chosenRow = (row: LiveRegion) => home.regionChosenIn(props.group, row);
  const lead = signal<string | null | undefined>(undefined);
  effect(() => {
    if (!props.open) lead.set(undefined);
    else if (lead() === undefined) lead.set(untracked(() => leadRegion(props.group, chosenRow)));
  });
  const layout = () => groupLayout(props.group, lead() ?? null);
  const opened = signal<Record<string, boolean>>({});
  const shown = () => layout().regions.map(row => ({ row, nodes: props.text ? row.nodes.filter(server => props.matches(row, server)) : row.nodes }))
    .filter(item => item.nodes.length > 0);
  const isOpen = (row: LiveRegion) => row.own && (!!props.text || (opened()[row.region.code] ?? row.region.code === lead()));
  effect(() => {
    if (!props.open || props.text) return;
    for (const row of layout().regions) if (lone(row) || isOpen(row)) untracked(() => void home.testRegion(row));
  });
  const settled = () => props.group.follow == null;
  const applying = () => home.stillApplying(props.group.name);
  const member = (name: string) => home.groups().find(item => item.name === name);
  const regionDetail = (row: LiveRegion, count: number) => props.text ? zh.results(count)
    : row.nodes.some(server => home.measuring(server.name)) ? `${zh.measuring}…` : chosenRow(row) && applying() ? zh.applying : zh.count(count);
  const nodeRow = (row: LiveRegion, server: Node, divider: boolean) => {
    const alone = lone(row);
    const chosen = () => alone ? home.loneChosenIn(props.group, row) : settled() && props.group.now === server.name;
    return <PanelRow skin={skin} inset={INSET} divider={divider} title={nodeLabel(server.name)} lead={<NodeMark code={row.region.code} />}
      detail={props.nodeDetail(props.group.name, server.name, chosen(), server.protocol)} latency={server.latency}
      chosen={chosen()} disabled={!props.group.selectable}
      onPress={() => alone ? props.chooseLone(row) : props.choose(server.name)} />;
  };
  return <If when={!props.text || shown().length > 0}>
    <Box skin={skin}>
      <PanelRow skin={skin} inset={FRONT} strong title={nodeLabel(props.group.name)} detail={uses(props.group)} latency={props.group.node?.latency}
        lead={<Mark path={props.open ? paths.chevronDown : paths.chevronRight} />} expanded={props.open} onPress={props.toggle} />
      <If when={props.open}>
        <If when={!props.text}>
          <Each of={layout().members}>{name => {
            const chosen = () => settled() && props.group.now === name();
            const node = () => member(name())?.node ?? null;
            return <PanelRow skin={skin} inset={INSET} divider title={nodeLabel(name())} lead={<Mark path={isAutomatic(member(name())?.kind) ? paths.gauge : paths.layers} />}
              detail={chosen() && applying() ? zh.applying : node() ? nodeLabel(node()!.name) : undefined} latency={node()?.latency}
              chosen={chosen()} disabled={!props.group.selectable} onPress={() => props.choose(name())} />;
          }}</Each>
        </If>
        <Each of={shown()} key={item => item.row.region.code}>{item =>
          <If when={!lone(item().row)} else={nodeRow(item().row, item().nodes[0], true)}>
            <PanelRow skin={skin} inset={INSET} divider title={item().row.region.name} detail={regionDetail(item().row, item().nodes.length)} latency={best(item().nodes)}
              lead={item().row.own ? <Disclose open={isOpen(item().row)} name={item().row.region.name}
                onPress={() => opened.update(previous => ({ ...previous, [item().row.region.code]: !isOpen(item().row) }))} /> : <Mark path={paths.gauge} />}
              chosen={chosenRow(item().row)} disabled={!props.group.selectable} onPress={() => props.chooseRegion(item().row)} />
            <If when={isOpen(item().row)}>
              <Each of={item().nodes} key={server => server.name}>{server => nodeRow(item().row, server(), false)}</Each>
            </If>
          </If>
        }</Each>
        <If when={!props.text}>
          <Each of={layout().exits}>{name => {
            const chosen = () => settled() && props.group.now === name();
            return <PanelRow skin={skin} inset={INSET} divider title={nodeLabel(name())} detail={chosen() && applying() ? zh.applying : name()}
              lead={<Mark path={name() === "REJECT" ? paths.x : paths.arrows} />}
              chosen={chosen()} disabled={!props.group.selectable} onPress={() => props.choose(name())} />;
          }}</Each>
        </If>
      </If>
    </Box>
  </If>;
}
