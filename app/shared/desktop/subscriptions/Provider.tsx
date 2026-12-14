import { View } from "nsh";
import { ActionRow, Badge, Button, Icon, IconButton, Label, MenuButton, metrics, narrow, os, Page, Row, Section, ToolbarGroup } from "../../../ui/Desktop";
import { Avatar, ItemRow, Meter, Spinner } from "../../../ui/DesktopItems";
import type { AccountData, Entitlement } from "../../fixtures/account";
import { accountStore, usable } from "../../state/account";
import { accountStrings, phoneAccountStrings } from "../../strings/account";
import { bilingual } from "../../strings/feedback";
import { planKey, planName, type SubscriptionsUi } from "./controller";
import { popup } from "./List";
import { s } from "./strings";

// A provider's page (D45, D10): who — its logo or initial, name, address and email; its plans with their
// usage, reset and expiry; the devices; the provider's user centre (its website); refresh; signing out,
// asked first. Nothing to buy, renew or top up: plans are only read here.

const w = bilingual(accountStrings);
const pa = bilingual(phoneAccountStrings);
type Tone = "ok" | "warn" | "bad" | "idle";
const tones: Record<Entitlement["status"], Tone> = { valid: "ok", high: "warn", expiring: "warn", expired: "bad", disabled: "bad", reauth: "warn" };
export const statusOf = (plan: Entitlement) => plan.status === "high" ? pa.high(Math.round(plan.used / plan.total * 100)) : (w as unknown as Record<string, string>)[plan.status] ?? w.valid;
export const toneOf = (plan: Entitlement) => tones[plan.status];
/** A plan's usage line: used of total and its end, or a trial's end. */
export const usageOf = (plan: Entitlement) => plan.total ? s.usageLine(plan.used, plan.total, plan.expires) : s.trial(plan.expires);

export function ProviderPage(props: { ui: SubscriptionsUi; host: string }) {
  const ui = props.ui;
  const account = () => accountStore.listAccounts().find(item => item.provider.host === props.host) ?? null;
  const busy = () => ui.refreshing().includes(props.host);
  const parents = () => [{ label: s.title, onPress: () => ui.nav.popTo(1) }];
  const actions = () => <If when={account()}><ToolbarGroup>
    <If when={busy()} else={<IconButton id="provider-refresh" label={w.refresh} icon="refresh" onPress={() => void ui.refresh(props.host)} />}>
      <Spinner label={s.refreshing} box={os === "macos" ? 28 : os === "linux" ? 34 : 32} />
    </If>
    <Button id="provider-profile" label={pa.profile} icon="external" onPress={() => void ui.openProfile(account()!)} />
    <MenuButton id="provider-more" label={s.more(account()!.provider.name)} icon="more" iconOnly items={() => ui.accountMenu(account()!).slice(1)} />
  </ToolbarGroup></If>;
  return <Page title={account()?.provider.name ?? ""} parents={parents()} id="provider-page" width="wide" actions={actions()}>
    <If when={account()} else={<Label tone="muted">{w.empty}</Label>}>
      <View class="flex-row items-center gap-3">
        <Avatar initial={account()!.provider.name.slice(0, 1)} icon={props.host === "cloud.example" ? "cloud" : undefined} image={account()!.provider.logo} size={os === "macos" ? 40 : 48} />
        <View class="flex-1 min-w-0 gap-0.5">
          <Label size="heading" weight="bold" role="header">{account()!.provider.name}</Label>
          <Label tone="muted" selectable>{busy() ? s.refreshing : `${props.host} · ${account()!.email}`}</Label>
        </View>
      </View>
      <View class={narrow() ? "gap-5" : "flex-row items-start gap-5"}>
        <View class="flex-1 min-w-0 gap-5"><Plans ui={ui} account={account()!} /></View>
        <View class="gap-5" style={{ width: narrow() ? undefined : os === "windows" ? 330 : 300 }}><Account ui={ui} account={account()!} /></View>
      </View>
    </If>
  </Page>;
}

/** The plan in use with its figures, then every plan of the account (expired ones say so and do nothing). */
function Plans(props: { ui: SubscriptionsUi; account: AccountData }) {
  const ui = props.ui;
  const current = () => props.account.subscriptions.find(plan => ui.isUsed(planKey(props.account, plan)))
    ?? props.account.subscriptions.find(plan => plan.id === props.account.current) ?? null;
  return <>
    <If when={current()} else={
      <Section title={s.current}><Row title={props.account.subscriptions.length ? w.choose : s.emptyAccount} subtitle={props.account.subscriptions.length ? undefined : w.emptyHint} /></Section>
    }>
      <Section title={s.current} list id="provider-current">
        <Row title={planName(current()!)} subtitle={ui.isUsed(planKey(props.account, current()!)) ? s.inUse : undefined}>
          <Badge label={statusOf(current()!)} tone={toneOf(current()!)} />
        </Row>
        <Row title={w.usage} value={current()!.total ? `${current()!.used} / ${current()!.total} GB` : "—"} />
        <If when={current()!.total}>
          <View style={{ paddingHorizontal: metrics.inset, paddingBottom: metrics.inset }}><Meter value={current()!.used / current()!.total * 100} label={w.usage} /></View>
        </If>
        <Row title={w.reset} value={current()!.reset} />
        <Row title={w.expiry} value={current()!.expires} />
        <Row title={w.devices} value={`${props.account.online} / ${props.account.limit} ${w.online}`} />
      </Section>
    </If>
    <If when={props.account.subscriptions.length}>
      <Section title={s.plans(props.account.subscriptions.length)} list id="provider-plans">
        <Each of={props.account.subscriptions} key={plan => plan.id}>{plan => {
          const key = () => planKey(props.account, plan());
          const used = () => ui.isUsed(key());
          return <ItemRow id={`provider-plan-${plan().id}`} title={planName(plan())} lines={[{ text: usageOf(plan()) }]} disabled={!usable(plan())}
            badges={<Badge label={used() ? s.inUse : statusOf(plan())} tone={used() ? "ok" : toneOf(plan())} />}
            onContextMenu={usable(plan()) ? event => popup(ui.planMenu(props.account, plan(), true), event) : undefined}
            trailing={<If when={usable(plan()) && !used() && ui.canUse(key())}>
              <Button id={`use-plan-${plan().id}`} label={w.use} size={os === "macos" ? "small" : "medium"} describe={s.usePlan(planName(plan()))}
                onPress={() => ui.usePlan(props.account, plan())} />
            </If>} />;
        }}</Each>
      </Section>
    </If>
  </>;
}

/** The provider's website for the profile and security, then signing out. */
function Account(props: { ui: SubscriptionsUi; account: AccountData }) {
  return <>
    <Section title={w.security}>
      <Row title={pa.profile} subtitle={s.profileNote} icon="globe" onPress={() => void props.ui.openProfile(props.account)} id="provider-site">
        <Icon name="external" size={14} tone="muted" />
      </Row>
    </Section>
    <Section>
      <ActionRow id="sign-out" title={s.signOutAction} subtitle={s.signOutNote} icon="logOut" label={s.signOut} variant="danger"
        onPress={() => void props.ui.signOut(props.account)} />
    </Section>
  </>;
}
