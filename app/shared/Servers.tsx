import { cleanup, effect, Scroll, signal, Text, View } from "nsh";
import { Button, Input, Switch } from "nsh/base";
import { Action, NodeRow } from "../ui/Controls";
import { feedback, type Skin } from "../ui/skin";
import { nodes, regions, type Node } from "./fixtures/home";
import type { HomeState } from "./state";
import { zh } from "./zh";

export function ServerHeader(props: { home: HomeState; header?: boolean }) {
  const testing = signal(false);
  const tested = signal(false);
  let timer: ReturnType<typeof setTimeout>;
  cleanup(() => clearTimeout(timer));
  function measure() {
    if (testing()) {
      clearTimeout(timer);
      testing.set(false);
      return;
    }
    testing.set(true);
    timer = setTimeout(() => {
      testing.set(false);
      tested.set(true);
    }, 700);
  }
  return <View class="flex-row items-center px-3" classList={{ "flex-1 bg-muted": !!props.header, "py-2": !props.header }}>
    <View class="flex-1 gap-1">
      <Text class="text-foreground font-semibold">{zh.profile}</Text>
      <Text class="text-xs text-muted-foreground">{props.home.mode() === "smart" ? `${zh.policies} · ` : ""}{zh.count(nodes.length)} · {tested() ? zh.tested : zh.previous}</Text>
    </View>
    <Action label={testing() ? zh.testing : zh.test} onPress={measure} />
  </View>;
}

export function Servers(props: { home: HomeState; skin: Skin; compact?: boolean; close?: () => void }) {
  const home = props.home;
  const skin = props.skin;
  const openGroup = signal(0);
  const expanded = signal(home.node().region.index);
  const smart = () => home.mode() === "smart";
  const filtered = () => home.region() !== -1 || !!home.query().trim();
  const collapsed = signal<number[]>([]);
  effect(() => {
    home.region();
    home.query();
    collapsed.set([]);
  });
  function toggle(key: number) {
    collapsed.update(keys => keys.includes(key) ? keys.filter(item => item !== key) : [...keys, key]);
  }
  const matches = (server: Node) => (home.region() === -1 || home.region() === server.region.index)
    && `${server.region.name}${server.name}${server.protocol}`.toLowerCase().includes(home.query().trim().toLowerCase());
  const empty = () => !nodes.some(matches);
  function choose(server: Node, group: number) {
    home.select(server, group);
    props.close?.();
  }
  // The list comes from the subscription in use, not the running kernel: it shows, can be measured
  // and chosen from while disconnected too (D25). Direct mode has no nodes to use.
  const available = () => home.mode() !== "direct";
  return <View class="flex-1" classList={{ "bg-muted": !!skin.rail, "bg-background": !skin.rail, "border-r border-border": !skin.mobile }}>
    <If when={!skin.header}><ServerHeader home={home} /></If>
    <If when={available()} else={<Text class="text-muted-foreground text-center px-4 my-auto">{home.mode() === "direct" ? zh.direct : zh.offline}</Text>}>
      <View class="px-3 gap-3 py-2">
        <Input class="rounded-lg bg-foreground/5 px-3 h-9 android:h-12 text-foreground" accessibilityLabel={zh.search}
          placeholder={zh.search} value={home.query()} onChange={({ value }) => home.query.set(value)} />
        <View class="flex-row flex-wrap gap-1">
          <Each of={[zh.all, ...zh.regions]}>{(name, index) =>
            <Button selected={home.region() === index() - 1} onPress={() => home.region.set(index() - 1)}
              accessibilityLabel={zh.filterBy(name())} android={{ ripple: {} }}
              class={`px-2 min-h-7 android:min-h-12 justify-center ${feedback}`} style={{ borderRadius: skin.control }}
              classList={{ "bg-primary": home.region() === index() - 1, "bg-foreground/5": home.region() !== index() - 1 }}>
              <Text class={home.region() === index() - 1 ? "text-primary-foreground text-xs" : "text-foreground text-xs"}>{name()}</Text>
            </Button>
          }</Each>
        </View>
      </View>
      <Scroll class="flex-1 px-2">
        <If when={empty()}><Text class="text-muted-foreground p-3">{zh.empty}</Text></If>
        <Each of={smart() ? [0, 1, 2, 3] : [0]}>{group => {
          const selected = () => group() === 0 ? home.node() : home.selections()[group()];
          const groupOpen = () => filtered() ? !collapsed().includes(group()) : openGroup() === group();
          const options = () => nodes.filter(server => matches(server) && (group() !== 3 || server.region.index === 4));
          return <If when={options().length > 0}>
            <If when={smart()}>
              <NodeRow skin={skin} name={zh.groups[group()]} detail={selected().name} latency={selected().latency} timeout={zh.timeout}
                expanded={groupOpen()} onPress={() => filtered() ? toggle(group()) : openGroup.set(groupOpen() ? -1 : group())} />
            </If>
            <If when={!smart() || groupOpen()}>
              <If when={smart() && !filtered() && group() === 0}>
                <Switch class="flex-row items-center pl-6 gap-2 min-h-9 android:min-h-12" accessibilityLabel={zh.groups[1]}
                  checked={home.automatic()} onChange={({ checked }) => home.automatic.set(checked)}
                  trackClass="w-9 h-5 rounded-full bg-foreground/20 checked:bg-primary p-0.5" thumbClass="size-4 rounded-full bg-white checked:translate-x-4">
                  <Text class="text-foreground text-xs">{`${zh.groups[1]} · ${zh.auto} ${nodes[0].name}`}</Text>
                </Switch>
              </If>
              <Each of={regions}>{region => {
                const rows = () => options().filter(server => server.region === region());
                const key = () => (group() + 1) * 10 + region().index;
                const open = () => !smart() || (filtered() ? !collapsed().includes(key()) : expanded() === region().index);
                return <If when={rows().length > 0}>
                  <If when={smart()}>
                    <NodeRow skin={skin} name={region().name} inset={18} detail={zh.count(rows().length)} latency={rows()[0]?.latency}
                      timeout={zh.timeout} expanded={open()} onPress={() => filtered() ? toggle(key()) : expanded.set(open() ? -1 : region().index)} />
                  </If>
                  <If when={open()}>
                    <Each of={rows()}>{server => <NodeRow skin={skin} name={server().name} detail={server().protocol} inset={smart() ? 40 : 0} disabled={group() === 1}
                      selected={selected() === server()} timeout={zh.timeout} latency={server().latency} onPress={() => choose(server(), group())} />}</Each>
                  </If>
                </If>;
              }}</Each>
            </If>
          </If>;
        }}</Each>
        <If when={smart() && !filtered()}><Text class="text-foreground p-2">{zh.groups[4]} · DIRECT</Text></If>
      </Scroll>
      <View class="flex-row justify-center gap-3 py-3">
        <Text class="text-muted-foreground text-xs">{zh.latency}</Text><Text class="text-success text-xs">{"<100"}</Text>
        <Text class="text-warning text-xs">100–300</Text><Text class="text-destructive text-xs">{`>300 / ${zh.timeout}`}</Text>
      </View>
    </If>
  </View>;
}
