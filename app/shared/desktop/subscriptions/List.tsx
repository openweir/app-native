import { signal, View } from "nsh";
import { Menu, type MenuItem } from "nsh/desktop";
import type { ContextMenuEvent, PressEvent } from "nsh/types";
import { Button, Icon, IconButton, Label, os, Page, Row, Section, SwitchRow } from "../../../ui/Desktop";
import { Avatar, Disclosure, ItemRow, Spinner } from "../../../ui/DesktopItems";
import { Flag } from "../../../ui/Flag";
import type { AccountData, Entitlement, Provider } from "../../fixtures/account";
import { providers } from "../../fixtures/account";
import type { Node } from "../../fixtures/home";
import type { Source } from "../../fixtures/subscriptions";
import { accountKey, byLatency, combine, nodesOf, profiles, setCombine, setSortByLatency, sortByLatency, updateQueue } from "../../home/profiles";
import { nodeLabel } from "../../home/label";
import { protocols } from "../../protocols";
import { accountStore } from "../../state/account";
import { GLOBAL, overrideStore } from "../../state/overrides";
import { subscriptionStore } from "../../state/subscriptions";
import { planLine, sourceLine } from "../../state/subscriptionView";
import { bilingual } from "../../strings/feedback";
import { subscriptionStrings } from "../../strings/subscriptions";
import { business } from "../../live";
import { zh as home } from "../../zh";
import { nodeRoute, planKey, planName, sourceName, type SubscriptionsUi } from "./controller";
import { s } from "./strings";

const words = bilingual(subscriptionStrings);
const shown = 4;
const box = os === "macos" ? 22 : os === "linux" ? 34 : 32;

export const popup = (items: (MenuItem | false)[], event?: ContextMenuEvent) => void Menu.popup(items, event?.pagePosition);

export function Latency(props: { value: number | null | undefined }) {
  const tone = () => props.value == null || props.value > 300 ? "destructive" : props.value >= 100 ? "warning" : "success";
  return <If when={props.value !== undefined}>
    <Label size="small" weight="medium" tone={tone()}>{props.value == null ? home.timeout : s.latency(props.value)}</Label>
  </If>;
}

function Used(props: { on: boolean }) {
  return <View class="items-center justify-center" style={{ width: box }}>
    <If when={props.on}><Icon name="check" size={os === "macos" ? 13 : 15} tone="primary" weight={2.2} /></If>
  </View>;
}

function Refresh(props: { id?: string; label: string; busy: boolean; onPress: () => void }) {
  return <If when={props.busy} else={<IconButton id={props.id} label={props.label} icon="refresh" tone="primary" size={os === "macos" ? 22 : undefined} onPress={props.onPress} />}>
    <Spinner label={props.label} box={box} tone="accent" />
  </If>;
}

export function NodeRows(props: { ui: SubscriptionsUi; subscription: string; count: number; nodes?: Node[]; all?: boolean; open?: () => void }) {
  const whole = signal(false);
  const list = () => props.nodes ?? byLatency(nodesOf(props.subscription, props.count));
  const visible = () => props.all || whole() ? list() : list().slice(0, shown);
  const rest = () => list().length - visible().length;
  return <>
    <Each of={visible()} key={node => node.name}>{(node, index) =>
      <ItemRow nested lane strong={false} title={nodeLabel(node().name)} id={`node-${props.subscription}-${index()}`}
        lines={[{ text: node().edited ? `${node().protocol} · ${home.editedNode}` : node().protocol }]}
        describe={s.join([nodeLabel(node().name), node().edited ? home.editedNode : "", node().region.name, node().protocol, node().latency === undefined ? "" : node().latency === null ? home.timeout : s.latency(node().latency!)])}
        leading={<Flag code={node().region.code} size={18} />} trailing={<Latency value={node().latency} />}
        onPress={node().editable === false ? undefined : () => props.ui.nav.push("node", nodeRoute(props.subscription, node().name))} />
    }</Each>
    <If when={rest() > 0}>
      <ItemRow nested lane strong={false} id={`more-${props.subscription}`} title={words.moreNodes(rest())} onPress={() => whole.set(true)}
        leading={<Label tone="muted">···</Label>} />
    </If>
    <If when={props.open}>
      <ItemRow nested lane strong={false} id={`details-${props.subscription}`} title={words.detailsRow} chevron onPress={() => props.open!()}
        leading={<Icon name="info" size={os === "macos" ? 14 : 16} tone="muted" />} />
    </If>
  </>;
}

function ProviderStack() {
  const listed = signal<Provider[]>(business() ? [] : providers);
  if (business()) void accountStore.listProviders().then(list => listed.set(list)).catch(() => {});
  const size = os === "macos" ? 18 : 22;
  return <View class="flex-row items-center">
    <Each of={listed().slice(0, 3)}>{(provider, index) =>
      <View style={{ marginLeft: index() ? -size / 3 : 0, zIndex: 3 - index() }}>
        <Avatar initial={[...provider().name][0] ?? ""} image={provider().logo} size={size} />
      </View>
    }</Each>
  </View>;
}

export function SubscriptionList(props: { ui: SubscriptionsUi; loading: boolean }) {
  const ui = props.ui;
  const accounts = () => accountStore.listAccounts();
  const rows = () => subscriptionStore.listSubscriptions();
  const plansOf = (account: AccountData) => account.subscriptions.filter(plan => ui.canUse(planKey(account, plan)));
  const count = () => profiles().length;
  const empty = () => !accounts().length && !rows().length;
  const progress = () => updateQueue.progress();
  const updating = () => progress() ? s.updatingAll(progress()!.done + progress()!.running.length, progress()!.total) : s.updateAll;
  const actions = () => <>
    <If when={!empty()}><If when={os === "linux"} else={
      <Button id="update-all" label={s.updateAll} caption={updating()} icon="refresh" busy={!!progress()} onPress={() => void ui.updateAll()} />
    }>
      <If when={progress()} else={<IconButton id="update-all" label={s.updateAll} icon="refresh" onPress={() => void ui.updateAll()} />}>
        <Spinner label={updating()} box={34} />
      </If>
    </If></If>
    <Button id="add-subscription" label={s.add} icon="plus" variant="primary" onPress={() => ui.nav.push("add")} />
  </>;
  return <Page title={s.title} id="subscriptions-page" width="wide" actions={actions()}>
    <If when={!props.loading} else={
      <View class="flex-row items-center justify-center gap-2 py-16"><Spinner label={s.loading} /><Label tone="muted">{s.loading}</Label></View>
    }>
      <If when={count() > 0}>
        <Section list id="list-options">
          <If when={count() > 1}>
            <SwitchRow id="combine" title={s.combine} subtitle={words.mergeNote} icon="layers" checked={combine()} onChange={setCombine} />
          </If>
          <SwitchRow id="sort-latency" title={words.sort} subtitle={words.sortNote} icon="gauge" checked={sortByLatency()} onChange={setSortByLatency} />
        </Section>
      </If>
      <Each of={accounts()} key={account => account.provider.host}>{account =>
        <Section title={account().provider.name} list id={`provider-${account().provider.host}`}>
          <AccountRow ui={ui} account={account()} />
          <Each of={plansOf(account())} key={plan => plan.id}>{plan => <PlanRow ui={ui} account={account()} plan={plan()} />}</Each>
        </Section>
      }</Each>
      <If when={!accounts().length}>
        <Section title={words.providers} list id="providers-empty">
          <Row id="empty-sign-in" title={s.signIn} icon="user" chevron onPress={() => ui.nav.push("signin")}><ProviderStack /></Row>
        </Section>
      </If>
      <If when={rows().length} else={<>
        <Section title={s.imported} list id="imports-empty">
          <Row id="empty-add" title={words.addSubscription} icon="plus" chevron onPress={() => ui.nav.push("add")} />
          <Row id="empty-file" title={s.file} icon="file" onPress={() => void ui.importFile()} />
          <Row id="empty-nodes" title={s.text} icon="clipboard" onPress={() => ui.nodesDialog.set(true)} />
        </Section>
        <Section title={words.nodesRow} list id="protocols-empty">
          <Each of={protocols}>{protocol => <Row id={`empty-${protocol().id}`} title={protocol().label} chevron onPress={() => ui.newNode(protocol().id)} />}</Each>
        </Section>
      </>}>
        <Each of={rows()} key={row => row.id}>{(row, index) =>
          <Section title={index() === 0 ? s.imported : undefined} list id={`imported-${row().id}`}><SourceRow ui={ui} row={row()} /></Section>
        }</Each>
      </If>
      <Section title={s.overrides} list>
        <Row title={s.global} subtitle={s.overrideNote(overrideStore.has(GLOBAL))} icon="terminal">
          <Button id="edit-global" label={s.editShort} size={os === "macos" ? "small" : "medium"} describe={s.join([s.global, s.editShort])} onPress={ui.openGlobal} />
        </Row>
      </Section>
    </If>
  </Page>;
}

function AccountRow(props: { ui: SubscriptionsUi; account: AccountData }) {
  const host = () => props.account.provider.host;
  const busy = () => props.ui.refreshing().includes(host()) || updateQueue.running(accountKey(host()));
  const open = () => props.ui.nav.push("provider", host());
  const line = () => busy() ? words.refreshingRow : props.account.limit ? words.devicesOnline(props.account.online, props.account.limit) : "";
  return <ItemRow id={`account-${host()}`} lane title={props.account.email} lines={line() ? [{ text: line() }] : []}
    describe={s.join([props.account.provider.name, props.account.email, line()])}
    leading={<Avatar initial={[...props.account.provider.name][0] ?? ""} icon={host() === "cloud.example" ? "cloud" : undefined} image={props.account.provider.logo} size={os === "macos" ? 20 : 28} />}
    onPress={open} onContextMenu={event => popup(props.ui.accountMenu(props.account), event)}
    trailing={<>
      <Refresh id={`account-${host()}-refresh`} label={s.refresh(props.account.provider.name)} busy={busy()} onPress={() => void props.ui.refresh(host())} />
      <IconButton id={`account-${host()}-info`} label={s.join([props.account.provider.name, s.details])} icon="info" tone="primary" size={os === "macos" ? 22 : undefined} onPress={open} />
    </>} />;
}

function Subscription(props: {
  ui: SubscriptionsUi; id: string; keyName: string; title: string; count: number; line: { text: string; warn: boolean };
  updating: boolean; update?: () => void; menu: () => (MenuItem | false)[]; use: () => void; details: () => void;
}) {
  const ui = props.ui;
  const open = () => ui.opened().includes(props.keyName);
  const inUse = () => ui.isUsed(props.keyName);
  const press = (event?: PressEvent) => event?.clickCount === 2 ? props.details() : props.use();
  return <>
    <ItemRow id={props.id} title={props.title} lines={props.line.text ? [{ text: props.line.text, tone: props.line.warn ? "warning" : undefined }] : []} expanded={open()}
      describe={s.join([props.title, words.nodes(props.count), inUse() ? words.inUse : "", props.line.text])}
      badges={<Label size="small" tone="muted">{words.nodes(props.count)}</Label>}
      leading={<Disclosure id={`${props.id}-nodes`} label={open() ? s.collapse(props.title) : s.expand(props.title)} open={open()} onPress={() => ui.toggle(props.keyName)} />}
      onPress={press} onContextMenu={event => popup(props.menu(), event)}
      trailing={<>
        <If when={props.update}>
          <Refresh id={`${props.id}-update`} label={s.join([s.update, props.title])} busy={props.updating} onPress={() => props.update!()} />
        </If>
        <Used on={inUse()} />
      </>} />
    <If when={open()}><NodeRows ui={ui} subscription={props.keyName} count={props.count} open={props.details} /></If>
  </>;
}

function PlanRow(props: { ui: SubscriptionsUi; account: AccountData; plan: Entitlement }) {
  const key = () => planKey(props.account, props.plan);
  return <Subscription ui={props.ui} id={`plan-${props.account.provider.host}-${props.plan.id}`} keyName={key()} title={planName(props.plan)} count={props.plan.nodes}
    line={planLine(props.plan)} updating={!!props.plan.updating} update={() => void accountStore.updatePlan(props.account.provider.host, props.plan.id)}
    menu={() => props.ui.planMenu(props.account, props.plan)} use={() => props.ui.usePlan(props.account, props.plan)}
    details={() => props.ui.nav.push("source", key())} />;
}

function SourceRow(props: { ui: SubscriptionsUi; row: Source }) {
  const key = () => `source:${props.row.id}`;
  return <Subscription ui={props.ui} id={`source-${props.row.id}`} keyName={key()} title={sourceName(props.row)} count={props.row.nodes}
    line={sourceLine(props.row, key())} updating={props.row.state === "updating" || updateQueue.running(key())}
    update={props.row.kind === "link" ? () => void subscriptionStore.update(props.row) : undefined}
    menu={() => props.ui.sourceMenu(props.row)} details={() => props.ui.nav.push("source", props.row.id)}
    use={() => props.ui.canUse(key()) ? props.ui.use(key()) : props.ui.nav.push("source", props.row.id)} />;
}
