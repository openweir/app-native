import { feel, unfold } from "../../ui/feel";
import { createMotion, effect, host, platform, signal, Text, token, untracked, View } from "nsh";
import { Button, Input, ContextMenu } from "nsh/base";
import type { JSX } from "nsh/types";
import { Glyph, Turn } from "../../ui/Controls";
import { Flag } from "../../ui/Flag";
import { BarAction, Cell, CollapsingPage, ConfirmSheet, FieldCell, FieldLabel, GlassButton, glyphs, Group, GroupTitle, IconTile, Latency, PillButton, SwipeRow, TextBlockCell, Toggle, UsageBar } from "../../ui/Mobile";
import { Gap, PaneSelection } from "../../ui/Material";
import type { Node } from "../fixtures/home";
import type { AccountData } from "../fixtures/account";
import type { Source } from "../fixtures/subscriptions";
import { accountKey, activationError, byLatency, combine, idOf, isUsed, nodesOf, profiles, setCombine, setSortByLatency, sortByLatency, updateEverything, updateQueue, useProfile, type Profile } from "../home/profiles";
import { nodeLabel } from "../home/label";
import { protocols, unsupported } from "../protocols";
import { accountStore } from "../state/account";
import { check, GLOBAL, overrideStore } from "../state/overrides";
import { subscriptionStore } from "../state/subscriptions";
import { accountStrings } from "../strings/account";
import { bilingual, common, say } from "../strings/feedback";
import { phoneSubscriptionStrings, subscriptionStrings } from "../strings/subscriptions";
import { zh as home } from "../zh";
import { BusinessError } from "../live";
import { ProviderLogo, ProviderStack } from "./Account";
import { marks } from "./marks";
import { planDetail, planLine, regionSummary, sourceDetail, sourceLine, sourceTitle, type Detail } from "../state/subscriptionView";
import { s as overrideWords } from "../desktop/subscriptions/strings";

const refusal = (failure: unknown, fallback: string) => failure instanceof BusinessError ? failure.message : fallback;

const words = bilingual(subscriptionStrings);
const t = bilingual(phoneSubscriptionStrings);
const w = bilingual(accountStrings);

const android = platform.os === "android";
const tile = 28;
const lead = android ? 24 : tile;
const slot = 28;

function Spin(props: { on: boolean; children: JSX.Element }) {
  const motion = createMotion();
  effect(() => { if (props.on) motion.play("spin"); else motion.reset(); });
  return <View style={motion.style}>{props.children}</View>;
}

export function TrailButton(props: { label: string; path: string; spinning?: boolean; onPress: () => void; testID?: string }) {
  return <Button testID={props.testID} accessibilityLabel={props.label} onPress={props.onPress} disabled={props.spinning}
    class="items-center justify-center active:opacity-60" style={{ width: slot, alignSelf: "stretch" }}>
    <Spin on={!!props.spinning}><Glyph path={props.path} size={20} weight={1.9} color={token("primary")} /></Spin>
  </Button>;
}

function Mark(props: { on: boolean }) {
  return <View class="items-center justify-center" style={{ width: android ? 24 : slot }}>
    <If when={props.on}>
      <View testID="in-use" accessibilityLabel={words.inUse}><Glyph path={glyphs.check} size={20} weight={2.4} color={token("primary")} /></View>
    </If>
  </View>;
}

function Lead(props: { children: JSX.Element }) {
  return <View class="items-center justify-center" style={{ width: lead, alignSelf: "stretch" }}>{props.children}</View>;
}

/** A row as a held finger lifts it: on iOS clipped to the corners its card gives it there, so the
 * lifted row keeps the card's shape. */
function Lift(props: { top?: boolean; bottom?: boolean; children: JSX.Element }) {
  const ios = platform.os === "ios";
  const height = signal(0);
  const radius = () => props.top && props.bottom && height() > 0 && height() <= 72 ? height() / 2 : 28;
  const corner = (on?: boolean) => ios && on ? radius() : 0;
  return <View class={ios ? "bg-list overflow-hidden" : ""}
    onLayout={({ bounds }) => height.set(Math.round(bounds.size.height))}
    style={{ borderTopLeftRadius: corner(props.top), borderTopRightRadius: corner(props.top),
      borderBottomLeftRadius: corner(props.bottom), borderBottomRightRadius: corner(props.bottom) }}>{props.children}</View>;
}

function Expander(props: { open: boolean; label: string; onPress: () => void; testID?: string }) {
  return <Button testID={props.testID} accessibilityLabel={props.label} expanded={props.open} onPress={props.onPress}
    class="items-center justify-center active:opacity-60" style={{ width: tile, alignSelf: "stretch" }}>
    <Turn open={props.open}><Glyph path={glyphs.forward} size={android ? 20 : 17} weight={2} color={token("muted-foreground")} /></Turn>
  </Button>;
}

function ToggleRow(props: { testID: string; title: string; note: string; path: string; tint: Parameters<typeof token>[0]; checked: boolean; onChange: (on: boolean) => void; divider?: boolean }) {
  return <Cell testID={props.testID} title={props.title} note={props.note} divider={props.divider} tile={<IconTile path={props.path} tint={String(token(props.tint))} size={tile} />}
    onPress={() => { feel.select(); props.onChange(!props.checked); }}
    trailing={<Toggle checked={props.checked} label={props.title} onChange={props.onChange} />} />;
}

export function PhoneSubscriptions(props: {
  bottom: number; addProvider: () => void; openSource: (id: string) => void;
  openAdd: (prefill?: string) => void;
  openNodes: (prefill?: string) => void;
  openAddType: () => void;
  openProvider: (host: string) => void;
  inspect: (server: Node, subscription: string) => void;
  editSource?: (id: string) => void;
  newNode?: (protocol: string) => void;
  openOverride?: (scope: string) => void;
  openRules?: () => void;
}) {
  const store = subscriptionStore;
  const rows = () => store.listSubscriptions();
  const accounts = () => accountStore.listAccounts();
  const count = () => profiles().length;
  const open = signal<string[]>([]);
  const removing = signal<Source | null>(null);
  const refreshing = signal<string[]>([]);
  const error = signal("");
  const pane = PaneSelection();
  const opening = (title: string, go: () => void) => { pane?.choose(title); go(); };
  const test = (key: string) => void subscriptionStore.test(idOf(key));
  const flip = (list: typeof open, key: string) => { unfold(); list.update(items => items.includes(key) ? items.filter(item => item !== key) : [...items, key]); };
  async function refresh(host: string) {
    if (refreshing().includes(host)) return;
    refreshing.update(list => [...list, host]);
    try { await accountStore.refresh(host); } finally { refreshing.update(list => list.filter(item => item !== host)); }
  }
  async function scan() {
    let value: string | null;
    try { value = await host.call("scanCode", null, { timeout: 0 }) as string | null; }
    catch { value = store.scan(false); }
    if (!value) return;
    if (/^https?:\/\//i.test(value)) props.openAdd(value); else props.openNodes(value);
  }
  async function importFile() {
    error.set("");
    try { await store.importFile(words.formats); } catch (failure) { error.set(refusal(failure, words.unsupported)); }
  }
  const details = (key: string, title: string) => opening(title, () => props.openSource(key.startsWith("source:") ? key.slice(7) : key));

  function Nodes(p: { keyName: string; count: number }) {
    const list = () => byLatency(nodesOf(p.keyName, p.count));
    return <>
      <Each of={list()} key={node => node.name}>{(node, index) =>
        <Cell testID={`node-${p.keyName}-${index()}`} title={nodeLabel(node().name)} note={node().edited ? `${node().protocol} · ${home.editedNode}` : node().protocol} divider
          tile={<Lead><Flag code={node().region.code} size={22} ring={token("flag-ring")} /></Lead>}
          trailing={<Latency value={node().latency} timeout={home.timeout} size={15} />}
          onPress={node().editable === false ? undefined : () => props.inspect(node(), p.keyName)} />
      }</Each>
    </>;
  }

  function PlanRow(p: { item: Profile; account: AccountData; last: boolean }) {
    const key = () => p.item.key;
    const host = () => p.account.provider.host;
    const plan = () => accountStore.listAccounts().find(account => account.provider.host === host())?.subscriptions.find(sub => sub.id === p.item.plan);
    const line = () => plan() ? planLine(plan()!) : { text: p.item.usage ?? "", warn: false };
    const update = () => p.item.plan != null ? void accountStore.updatePlan(host(), p.item.plan) : undefined;
    const select = (id: string) => {
      if (id === "details") details(key(), p.item.title);
      else if (id === "test") test(key());
      else if (id === "update") update();
      else if (id === "copy" && plan()?.url) void store.copy(plan()!.url!).catch(() => {});
      else if (id === "override") props.openOverride?.(key());
      else if (id === "rules") props.openRules?.();
    };
    return <>
      <SwipeRow more={{ label: words.info, describe: `${p.item.title} ${words.info}`, tint: "gray", onPress: () => details(key(), p.item.title) }}
        lead={[
          { label: words.test, describe: `${p.item.title} ${words.test}`, tint: "indigo", onPress: () => test(key()) },
          { label: words.renew, describe: `${p.item.title} ${words.renew}`, tint: "blue", onPress: update },
        ]}>
        <ContextMenu title={p.item.title} onSelect={({ id }) => select(id)} items={[
          { id: "test", label: words.test, icon: "speedometer" },
          { id: "update", label: t.update, icon: "arrow.triangle.2.circlepath" },
          { id: "details", label: home.details, icon: "info.circle" },
          ...(plan()?.url ? [{ id: "copy", label: t.copy, icon: "doc.on.doc" }] : []),
          { id: "edit", label: "", inline: true, items: [
            ...(props.openOverride ? [{ id: "override", label: words.editOverride, icon: "chevron.left.forwardslash.chevron.right" }] : []),
            ...(props.openRules ? [{ id: "rules", label: words.rules, icon: "arrow.triangle.branch" }] : []),
          ] },
        ]} trigger={
          <Lift bottom={p.last && !open().includes(key())}>
            <Cell title={p.item.title} count={words.nodes(p.item.nodes ?? 0)} note={line().text} warn={line().warn} divider fit
              label={[p.item.title, words.nodes(p.item.nodes ?? 0), line().text].filter(Boolean).join(say(["，", ", "]))}
              selected={isUsed(key())} onPress={() => { feel.select(); useProfile(key()); }}
              tile={<Expander testID={`expand-${key()}`} open={open().includes(key())} label={open().includes(key()) ? t.collapse : t.expand} onPress={() => flip(open, key())} />}
              mark={<Mark on={isUsed(key())} />} />
          </Lift>
        } />
      </SwipeRow>
      <If when={open().includes(key())}><Nodes keyName={key()} count={p.item.nodes ?? 0} /></If>
    </>;
  }

  function AccountGroup(p: { account: AccountData }) {
    const host = () => p.account.provider.host;
    const busy = () => refreshing().includes(host()) || updateQueue.running(accountKey(host()));
    const plans = () => profiles().filter(item => item.key.startsWith("provider:") && item.host === host());
    const info = () => opening(p.account.email, () => props.openProvider(host()));
    return <Group title={p.account.provider.name} card class="mb-5">
      <ContextMenu title={p.account.email} onSelect={({ id }) => id === "update" ? void refresh(host()) : info()} items={[
        { id: "details", label: home.details, icon: "info.circle" },
        { id: "update", label: w.refresh, icon: "arrow.triangle.2.circlepath" },
      ]} trigger={
        <Lift top bottom={plans().length === 0}>
          <Cell testID="provider-info" title={p.account.email} onPress={info} label={`${p.account.provider.name} ${p.account.email}`}
            note={busy() ? words.refreshingRow : p.account.limit ? words.devicesOnline(p.account.online, p.account.limit) : t.accountNote}
            tile={<Lead><ProviderLogo provider={p.account.provider} size={lead} /></Lead>}
            trailing={<TrailButton label={`${w.refresh} ${p.account.email}`} path={glyphs.refresh} spinning={busy()} onPress={() => void refresh(host())} />} />
        </Lift>
      } />
      <Each of={plans()} key={item => item.key}>{(item, index) => <PlanRow item={item()} account={p.account} last={index() === plans().length - 1} />}</Each>
    </Group>;
  }

  function SourceRow(p: { row: Source; first: boolean }) {
    const row = () => p.row;
    const key = () => `source:${row().id}`;
    const usable = () => profiles().some(item => item.key === key());
    const line = () => sourceLine(row(), key());
    const busy = () => row().state === "updating" || updateQueue.running(key());
    const link = () => row().kind === "link";
    const items = () => [
      { id: "test", label: words.test, icon: "speedometer" },
      ...(link() ? [{ id: "update", label: t.update, icon: "arrow.triangle.2.circlepath" }] : []),
      { id: "details", label: home.details, icon: "info.circle" },
      ...(row().url ? [{ id: "copy", label: t.copy, icon: "doc.on.doc" }] : []),
      { id: "edits", label: "", inline: true, items: [
        ...(row().id !== "manual" && props.editSource ? [{ id: "edit", label: words.editInfo, icon: "pencil" }] : []),
        ...(props.openOverride ? [{ id: "override", label: words.editOverride, icon: "chevron.left.forwardslash.chevron.right" }] : []),
        ...(props.openRules && row().kind !== "text" ? [{ id: "rules", label: words.rules, icon: "arrow.triangle.branch" }] : []),
        { id: "pool", label: t.pool, icon: "square.stack.3d.up", checked: row().inPool !== false },
      ] },
      { id: "danger", label: "", inline: true, items: [{ id: "remove", label: t.remove, icon: "trash", destructive: true }] },
    ];
    function select(id: string) {
      if (id === "details") details(key(), sourceTitle(row()));
      else if (id === "test") test(key());
      else if (id === "update") void store.update(row());
      else if (id === "copy") void store.copy(row().url ?? "").catch(() => {});
      else if (id === "edit") opening(sourceTitle(row()), () => props.editSource?.(row().id));
      else if (id === "override") props.openOverride?.(row().id);
      else if (id === "rules") props.openRules?.();
      else if (id === "pool") store.configure(row().id, { inPool: row().inPool === false });
      else if (id === "remove") removing.set(row());
    }
    return <>
      <If when={p.first}><GroupTitle title={words.subscriptions} /></If>
      <Group card class="mb-3">
        <SwipeRow remove={() => removing.set(row())} label={`${sourceTitle(row())} ${say(["删除", "Delete"])}`}
          more={{ label: words.info, describe: `${sourceTitle(row())} ${words.info}`, tint: "gray", onPress: () => details(key(), sourceTitle(row())) }}
          lead={[
            { label: words.test, describe: `${sourceTitle(row())} ${words.test}`, tint: "indigo", onPress: () => test(key()) },
            ...(link() ? [{ label: words.renew, describe: `${sourceTitle(row())} ${words.renew}`, tint: "blue" as const, onPress: () => void store.update(row()) }] : []),
          ]}>
          <ContextMenu title={sourceTitle(row())} items={items()} onSelect={({ id }) => select(id)} trigger={
            <Lift top bottom={!open().includes(key())}>
              <Cell title={sourceTitle(row())} count={words.nodes(row().nodes)} note={line().text} warn={line().warn} fit
                label={[sourceTitle(row()), words.nodes(row().nodes), line().text].filter(Boolean).join(say(["，", ", "]))}
                selected={isUsed(key())} onPress={usable() ? () => { feel.select(); useProfile(key()); } : () => details(key(), sourceTitle(row()))}
                tile={<Expander testID={`expand-${key()}`} open={open().includes(key())} label={open().includes(key()) ? t.collapse : t.expand} onPress={() => flip(open, key())} />}
                mark={<Mark on={isUsed(key())} />} />
            </Lift>
          } />
        </SwipeRow>
        <If when={open().includes(key())}><Nodes keyName={key()} count={row().nodes} /></If>
      </Group>
    </>;
  }

  return <View class="flex-1 bg-background">
    <CollapsingPage title={t.title} bottom={props.bottom} refresh={() => updateEverything(refresh)} actions={
      <View class="flex-row gap-2">
        <If when={rows().length}>
          <GlassButton label={t.scanLabel} round onPress={() => void scan()}>
            <Glyph path={glyphs.qr} size={21} weight={2} color={token("foreground")} />
          </GlassButton>
        </If>
        <GlassButton testID="add-subscription" label={t.add} round onPress={() => props.openAddType()}>
          <Glyph path={glyphs.plus} size={22} weight={2.2} color={token("foreground")} />
        </GlassButton>
      </View>
    }>
      <If when={activationError()}>
        <Text class="text-destructive text-[13px] px-8 pb-3" accessibilityLiveRegion="assertive">{activationError()}</Text>
      </If>
      <If when={updateQueue.progress()}>
        <Group card class="mb-5">
          <Cell title={words.progress(updateQueue.progress()!.done + updateQueue.progress()!.running.length, updateQueue.progress()!.total)}
            tile={<IconTile path={glyphs.refresh} tint={token("tile-blue")} size={tile} />} />
        </Group>
      </If>
      <If when={!updateQueue.progress() && count() > 0}>
        <Group card class="mb-5">
          <If when={count() > 1}>
            <ToggleRow testID="combine" title={t.combine} note={words.mergeNote} path={marks.merge} tint="tile-indigo" checked={combine()} onChange={setCombine} />
          </If>
          <ToggleRow testID="sort-by-latency" title={words.sort} note={words.sortNote} path={glyphs.sort} tint="tile-blue" checked={sortByLatency()} onChange={setSortByLatency} divider={count() > 1} />
        </Group>
      </If>
      <Each of={accounts()} key={account => account.provider.host}>{account => <AccountGroup account={account()} />}</Each>
      <If when={!accounts().length}>
        <Group title={words.providers} card class="mb-5">
          <Cell testID="sign-in-provider" title={words.signIn} chevron onPress={props.addProvider} tile={<ProviderStack size={lead} />} />
        </Group>
      </If>
      <If when={rows().length} else={<>
        <Group title={words.subscriptions} card class="mb-5">
          <Cell title={words.addSubscription} chevron onPress={() => props.openAddType()} tile={<IconTile path={glyphs.plus} tint={token("tile-green")} size={tile} />} />
          <Cell title={words.scanImport} chevron divider onPress={() => void scan()} tile={<IconTile path={glyphs.qr} tint={token("tile-gray")} size={tile} />} />
          <Cell title={words.importFile} chevron divider onPress={() => void importFile()} tile={<IconTile path={glyphs.file} tint={token("tile-blue")} size={tile} />} />
        </Group>
        <If when={!!error()}><Text class="text-destructive text-[13px] mx-8 -mt-3 mb-5">{error()}</Text></If>
        <If when={props.newNode}>
          <Group title={words.nodesRow}>
            <Each of={protocols}>{(protocol, index) =>
              <Cell title={protocol().label} chevron={!unsupported(protocol().id)} divider={index() > 0} onPress={() => props.newNode?.(protocol().id)}
                disabled={unsupported(protocol().id)} note={unsupported(protocol().id) ? say(common.unsupported) : undefined} />
            }</Each>
          </Group>
        </If>
      </>}>
        <View class="mb-4">
          <Each of={rows()} key={row => row.id}>{(row, index) => <SourceRow row={row()} first={index() === 0} />}</Each>
        </View>
      </If>
      <If when={overrideStore.has(GLOBAL)}>
        <Group title={t.overrides}>
          <Cell title={t.global} value={t.globalSet} chevron={!!props.openOverride} onPress={props.openOverride ? () => props.openOverride!(GLOBAL) : undefined}
            tile={<IconTile path={glyphs.code} tint={token("tile-gray")} size={tile} />} />
        </Group>
      </If>
    </CollapsingPage>
    <ConfirmSheet open={!!removing()} icon={glyphs.trash} destructive confirm={t.deleteAction} cancel={t.cancel}
      title={removing() ? t.deleteTitle(sourceTitle(removing()!)) : ""} message={removing() ? t.deleteNote(removing()!.nodes) : undefined}
      onClose={() => removing.set(null)} onConfirm={() => { const gone = removing(); removing.set(null); if (gone) void Promise.resolve(store.remove(gone.id)).catch(error => console.error(String(error))); }} />
  </View>;
}

export function ActionText(props: { label: string; onPress: () => void; testID?: string; disabled?: boolean }) {
  return <Button testID={props.testID} accessibilityLabel={props.label} onPress={props.onPress} disabled={props.disabled}
    class="h-11 justify-center pl-3 active:opacity-60 disabled:opacity-40">
    <Text class="text-accent-foreground text-[15px]">{props.label}</Text>
  </Button>;
}

export function SourcePage(props: { id: string; back: () => void; bottom: number; openEdit: () => void;
  openOverride?: (scope: string) => void; openProvider?: (host: string) => void }) {
  const store = subscriptionStore;
  const row = () => props.id.startsWith("provider:") ? null : store.listSubscriptions().find(item => item.id === props.id) ?? null;
  const plan = () => props.id.startsWith("provider:") ? profiles().find(item => item.key === props.id) ?? null : null;
  const detail = (): Detail | null => row() ? sourceDetail(row()!) : plan() ? planDetail(plan()!, host => props.openProvider?.(host)) : null;
  const removing = signal(false);
  const percent = () => detail()?.total ? Math.round((detail()!.used ?? 0) / detail()!.total! * 100) : null;
  return <View class="flex-1 bg-background">
    <CollapsingPage title={detail()?.title ?? ""} back={props.back} bottom={props.bottom}>
      <If when={detail()}>
        <If when={detail()!.failed || detail()!.broken}>
          <Group card class="mb-3">
            <Cell title={words.failed} note={words.expiredLink} tile={<IconTile path={glyphs.alert} tint={token("tile-orange")} size={tile} />}
              trailing={<Button testID="retry-update" accessibilityLabel={say(common.retry)} onPress={() => detail()!.update?.()} disabled={!detail()!.update || detail()!.updating}
                class="h-11 justify-center pl-3 active:opacity-60"><Text class="text-accent-foreground text-[15px] font-semibold">{say(common.retry)}</Text></Button>} />
          </Group>
        </If>
        <If when={detail()!.total}>
          <Group card class="mb-3">
            <Cell title={words.usage} note={detail()!.usage} value={`${percent()}%`} tile={<IconTile path={marks.chart} tint={token("tile-green")} size={tile} />} />
            <View class="pb-3 -mt-1.5" style={{ paddingLeft: android ? 72 : 56, paddingRight: 16 }}>
              <UsageBar value={percent() ?? 0} label={detail()!.usage ?? ""} class="w-full" />
            </View>
          </Group>
        </If>
        <Group card class="mb-3" note={detail()!.dropped ? home.droppedEdits(detail()!.dropped!) : undefined}>
          <Cell title={words.source} note={detail()!.source} chevron={!!detail()!.sourcePress} onPress={detail()!.sourcePress}
            tile={<IconTile path={glyphs.link} tint={token("tile-blue")} size={tile} />}
            trailing={<If when={!detail()!.sourcePress && (detail()!.url || ((detail()!.failed || detail()!.broken) && row()))}>
              <If when={detail()!.failed || detail()!.broken} else={<ActionText testID="copy-link" label={words.copyShort} onPress={() => void store.copy(detail()!.url!).catch(() => {})} />}>
                <ActionText testID="edit-link" label={words.editShort} onPress={props.openEdit} />
              </If>
            </If>} />
          <Cell title={words.updatedAt} note={detail()!.updated} divider tile={<IconTile path={marks.clock} tint={token("tile-orange")} size={tile} />}
            trailing={<If when={detail()!.update && !detail()!.failed && !detail()!.broken}>
              <ActionText testID="update-now" label={words.updateNow} disabled={detail()!.updating} onPress={() => detail()!.update!()} />
            </If>} />
          <Cell title={words.nodesRow} note={regionSummary(detail()!.list, detail()!.nodes)} divider tile={<IconTile path={glyphs.apps} tint={token("tile-gray")} size={tile} />} />
          <If when={detail()!.expires}>
            <Cell title={words.expires} note={detail()!.expires} divider tile={<IconTile path={marks.calendar} tint={token("tile-red")} size={tile} />} />
          </If>
        </Group>
        <If when={detail()!.setPool}>
          <Group card class="mb-3">
            <ToggleRow testID="pool" title={t.pool} note={words.poolNote} path={marks.pool} tint="tile-indigo" checked={!!detail()!.pool} onChange={on => detail()!.setPool!(on)} />
          </Group>
        </If>
        <If when={props.openOverride || (row() && row()!.id !== "manual" && !detail()!.failed && !detail()!.broken)}>
          <Group card class="mb-3">
            <If when={props.openOverride}>
              <Cell testID="edit-override" title={words.editOverride} note={overrideStore.has(detail()!.scope) ? t.globalSet : words.notSet} chevron
                onPress={() => props.openOverride!(detail()!.scope)} tile={<IconTile path={glyphs.code} tint={token("tile-gray")} size={tile} />} />
            </If>
            <If when={row() && row()!.id !== "manual" && !detail()!.failed && !detail()!.broken}>
              <Cell testID="edit-source" title={words.editInfo} chevron divider={!!props.openOverride} onPress={props.openEdit}
                tile={<IconTile path={glyphs.pencil} tint={token("tile-orange")} size={tile} />} />
            </If>
          </Group>
        </If>
        <If when={detail()!.remove}>
          <Group card class="mb-3">
            <Cell testID="delete-subscription" title={t.remove} destructive onPress={() => removing.set(true)} tile={<IconTile path={glyphs.trash} tint={token("tile-red")} size={tile} />} />
          </Group>
        </If>
      </If>
    </CollapsingPage>
    <ConfirmSheet open={removing()} icon={glyphs.trash} destructive confirm={t.deleteAction} cancel={t.cancel}
      title={t.deleteTitle(detail()?.title ?? "")} message={detail() ? t.deleteNote(detail()!.nodes) : undefined}
      onClose={() => removing.set(false)} onConfirm={() => { removing.set(false); void Promise.resolve(store.remove(props.id)).catch(error => console.error(String(error))); props.back(); }} />
  </View>;
}

function ErrorNote(props: { text: string }) {
  return <If when={!!props.text}><Text class="text-destructive text-[13px] mx-8 -mt-3 mb-5" accessibilityLiveRegion="assertive">{props.text}</Text></If>;
}

function TextField(props: { testID: string; label: string; value: string; placeholder: string; onChange: (value: string) => void; url?: boolean;
  paste?: () => void; onSubmit?: () => void; divider?: boolean }) {
  return <View class="min-h-[52px] flex-row items-center pl-4 pr-2.5 gap-4">
    <If when={props.divider}>{android ? <Gap /> : <View class="absolute top-0 left-4 right-4 h-[0.5px] bg-separator" />}</If>
    <FieldLabel text={props.label} class={android ? "text-foreground text-[16px]" : "text-foreground text-[17px]"} />
    <Input testID={props.testID} class={`flex-1 h-[52px] text-foreground ${android ? "text-[16px]" : "text-[17px]"}`} style={{ placeholderColor: token("faint") }} accessibilityLabel={props.label}
      placeholder={props.placeholder} keyboardType={props.url ? "url" : "default"} autoCapitalize="none" value={props.value}
      onChange={({ value }) => props.onChange(value)} onSubmit={props.onSubmit} />
    <If when={props.paste}>
      <If when={!!props.value} else={<PillButton label={t.pasteShort} icon={glyphs.paste} onPress={() => props.paste!()} />}>
        <Button accessibilityLabel={t.clear} onPress={() => props.onChange("")} class="size-8 items-center justify-center active:opacity-60">
          <Glyph path={glyphs.close} size={14} weight={2.4} color={token("muted-foreground")} />
        </Button>
      </If>
    </If>
  </View>;
}

export function AddPage(props: {
  prefill?: string; back: () => void; bottom: number; choose?: unknown; done?: () => void;
  addProvider: () => void; openNodes: (prefill?: string) => void; newNode?: (protocol: string) => void; openLink?: () => void;
}) {
  const store = subscriptionStore;
  const url = signal(untracked(() => props.prefill ?? ""));
  const name = signal("");
  const busy = signal(false);
  const error = signal("");
  const nodeLinks = () => !/^https?:\/\//i.test(url().trim()) && store.inspectNodes(url()).length > 0;
  const preview = () => store.previewLink(url().trim());
  async function confirm() {
    busy.set(true);
    error.set("");
    try {
      if (nodeLinks()) await store.importText(url(), name().trim() || t.imported);
      else await store.importFromLink(url().trim(), name().trim());
      (props.done ?? props.back)();
    } catch (failure) {
      error.set(refusal(failure, (failure as Error).message === "forbidden" ? words.forbidden : (failure as Error).message === "unsupported" ? words.unsupported : words.invalid));
    } finally {
      busy.set(false);
    }
  }
  async function paste() {
    const value = (await store.paste())?.trim();
    if (value) url.set(value);
  }
  async function scan() {
    let value: string | null;
    try { value = await host.call("scanCode", null, { timeout: 0 }) as string | null; }
    catch { value = store.scan(false); }
    if (!value) return;
    if (/^https?:\/\//i.test(value)) url.set(value); else props.openNodes(value);
  }
  async function importFile() {
    error.set("");
    try { await store.importFile(words.formats); (props.done ?? props.back)(); } catch (failure) { error.set(refusal(failure, words.unsupported)); }
  }
  return <View class="flex-1 bg-background">
    <CollapsingPage title={t.addTitle} back={props.back} bottom={props.bottom} actions={
      <BarAction testID="import-link" label={t.importAction} onPress={() => void confirm()} disabled={!url().trim()} busy={busy()} />
    }>
      <Group>
        <TextField testID="link-url" label={t.linkRow} placeholder="https://" url value={url()} onChange={value => { url.set(value); error.set(""); }}
          paste={() => void paste()} onSubmit={() => { if (url().trim()) void confirm(); }} />
        <If when={preview()}>
          <View class="min-h-11 flex-row items-center gap-2 px-4 py-2.5">
            <View class="absolute top-0 left-4 right-4 h-[0.5px] bg-separator" />
            <Glyph path={glyphs.check} size={16} weight={2.6} color={token("success")} />
            <Text class="text-success text-[15px] flex-1">{t.recognized(words.names[preview()!.nameKey], preview()!.nodes, preview()!.remaining, preview()!.expires)}</Text>
          </View>
        </If>
        <TextField testID="link-name" label={t.name} divider placeholder={preview() ? words.names[preview()!.nameKey] : t.optionalShort} value={name()} onChange={name.set} />
      </Group>
      <ErrorNote text={error()} />
      <Group card class="mb-5">
        <Cell title={words.signIn} chevron onPress={props.addProvider} tile={<IconTile path={glyphs.person} tint={token("tile-blue")} size={tile} />} />
        <Cell title={words.importFile} chevron divider onPress={() => void importFile()} tile={<IconTile path={glyphs.file} tint={token("tile-blue")} size={tile} />} />
        <Cell title={words.scanImport} chevron divider onPress={() => void scan()} tile={<IconTile path={glyphs.qr} tint={token("tile-gray")} size={tile} />} />
      </Group>
      <If when={props.newNode}>
        <Group title={words.nodesRow}>
          <Each of={protocols}>{(protocol, index) =>
            <Cell title={protocol().label} chevron={!unsupported(protocol().id)} divider={index() > 0} onPress={() => props.newNode?.(protocol().id)}
              disabled={unsupported(protocol().id)} note={unsupported(protocol().id) ? say(common.unsupported) : undefined} />
          }</Each>
        </Group>
      </If>
    </CollapsingPage>
  </View>;
}

export function AddTypePage(props: {
  back: () => void; bottom: number; addProvider: () => void; openLink: () => void; openNodes: (prefill?: string) => void;
  newNode: (protocol: string) => void; done?: () => void;
}) {
  return <AddPage back={props.back} bottom={props.bottom} addProvider={props.addProvider} openNodes={props.openNodes} newNode={props.newNode} done={props.done} />;
}

export function NodesImportPage(props: { prefill: string; back: () => void; bottom: number; done: () => void }) {
  const store = subscriptionStore;
  const text = signal(untracked(() => props.prefill));
  const name = signal<string | null>(null);
  const busy = signal(false);
  const error = signal("");
  const found = () => store.inspectNodes(text());
  async function paste() {
    const value = await store.paste();
    if (value) text.set(value);
  }
  async function confirm() {
    busy.set(true);
    error.set("");
    try {
      await store.importText(text(), (name() ?? "").trim() || t.imported);
      props.done();
    } catch (failure) {
      error.set(refusal(failure, words.unsupported));
    } finally {
      busy.set(false);
    }
  }
  return <View class="flex-1 bg-background">
    <CollapsingPage title={t.textTitle} back={props.back} bottom={props.bottom} actions={
      <BarAction testID="import-nodes" label={t.importAction} onPress={() => void confirm()} disabled={found().length === 0} busy={busy()} />
    }>
      <Group title={t.lines}>
        <View>
          <Input multiline class="h-[148px] px-4 py-3 text-foreground text-[13px] font-mono" accessibilityLabel={t.lines}
            autoCapitalize="none" value={text()} onChange={({ value }) => { text.set(value); error.set(""); }} />
          <If when={!text()}>
            <View class="absolute right-2.5 bottom-2.5"><PillButton label={t.pasteShort} icon={glyphs.paste} onPress={() => void paste()} /></View>
          </If>
        </View>
      </Group>
      <ErrorNote text={error()} />
      <If when={found().length > 0}>
        <Group title={t.found(found().length)}>
          <Each of={found()}>{(label, index) => {
            const [title, protocol] = label().split(" · ");
            return <Cell title={title} note={protocol} divider={index() > 0}
              trailing={<Glyph path={glyphs.check} size={16} weight={2.6} color={token("primary")} />} />;
          }}</Each>
        </Group>
      </If>
      <Group>
        <FieldCell label={t.saveAs} value={name() ?? t.imported} onChange={value => name.set(value)} />
      </Group>
    </CollapsingPage>
  </View>;
}

export function SourceEditPage(props: { id: string; back: () => void; bottom: number }) {
  const store = subscriptionStore;
  const row = untracked(() => store.listSubscriptions().find(item => item.id === props.id) ?? null);
  const name = signal(row ? row.name || untracked(() => words.names[row.nameKey ?? 0]) : "");
  const url = signal(row?.url ?? "");
  const error = signal("");
  async function save() {
    if (!row) return props.back();
    try {
      await store.edit(row.id, name().trim(), row.url === undefined ? undefined : url().trim());
      props.back();
    } catch (failure) {
      error.set(refusal(failure, (failure as Error).message === "required" ? words.required : words.invalid));
    }
  }
  return <View class="flex-1 bg-background">
    <CollapsingPage title={words.editInfo} back={props.back} bottom={props.bottom} actions={
      <BarAction testID="save-source" label={t.done} onPress={save} />
    }>
      <Group note={row?.url ? words.hint : undefined}>
        <FieldCell label={t.name} value={name()} onChange={value => { name.set(value); error.set(""); }} />
        <If when={row?.url !== undefined}>
          <FieldCell label={t.address} value={url()} keyboardType="url" onChange={value => { url.set(value); error.set(""); }} divider />
        </If>
      </Group>
      <ErrorNote text={error()} />
    </CollapsingPage>
  </View>;
}

export function OverridePage(props: { scope: string; title: string; back: () => void; bottom: number }) {
  const text = signal(untracked(() => overrideStore.read(props.scope)));
  const tried = signal(false);
  const problem = () => tried() ? check(text()) : null;
  function save() {
    tried.set(true);
    if (check(text()) || !overrideStore.write(props.scope, text())) return;
    props.back();
  }
  return <View class="flex-1 bg-background">
    <CollapsingPage title={props.scope === GLOBAL ? t.global : words.editOverride} back={props.back} bottom={props.bottom} actions={
      <BarAction testID="save-override" label={t.done} onPress={save} />
    }>
      <Group title={props.title || undefined} note={problem() ? undefined : overrideWords.overrideHelp}>
        <TextBlockCell label="YAML" value={text()} placeholder="# prepend-rules:" onChange={value => { text.set(value); tried.set(false); }} />
      </Group>
      <ErrorNote text={problem() ? overrideWords.overrideError(problem()!.line, problem()!.reason) : ""} />
    </CollapsingPage>
  </View>;
}
