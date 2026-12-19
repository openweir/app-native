import { signal, View } from "nsh";
import { Button, Label, MenuButton, narrow, os, Page, Row, Section, SwitchRow, ToolbarGroup } from "../../../ui/Desktop";
import { Banner, BannerText } from "../../../ui/DesktopInputs";
import { SearchField } from "../../../ui/DesktopSearch";
import { accountStore } from "../../state/account";
import { overrideStore } from "../../state/overrides";
import { subscriptionStore } from "../../state/subscriptions";
import { planDetail, shortDate, sourceDetail, type Detail } from "../../state/subscriptionView";
import { byLatency, profiles } from "../../home/profiles";
import { nodeLabel } from "../../home/label";
import { bilingual, common, say } from "../../strings/feedback";
import { subscriptionStrings } from "../../strings/subscriptions";
import { zh as home } from "../../zh";
import { type SubscriptionsUi } from "./controller";
import { NodeRows } from "./List";
import { s } from "./strings";

const words = bilingual(subscriptionStrings);

export function SourcePage(props: { ui: SubscriptionsUi; id: string }) {
  const ui = props.ui;
  const plan = props.id.startsWith("provider:");
  const row = () => plan ? null : subscriptionStore.listSubscriptions().find(item => item.id === props.id) ?? null;
  const item = () => plan ? profiles().find(entry => entry.key === props.id) ?? null : null;
  const account = () => item() ? accountStore.listAccounts().find(entry => entry.provider.host === item()!.host) ?? null : null;
  const entitlement = () => account()?.subscriptions.find(entry => entry.id === item()!.plan) ?? null;
  const detail = (): Detail | null => row() ? sourceDetail(row()!) : item() ? planDetail(item()!, host => ui.nav.push("provider", host)) : null;
  const inUse = () => !!detail() && ui.isUsed(detail()!.key);
  const query = signal("");
  const nodes = () => {
    const list = byLatency(detail()?.list ?? []);
    const text = query().trim().toLowerCase();
    return text ? list.filter(node => [nodeLabel(node.name), node.region.name, node.protocol].some(part => part.toLowerCase().includes(text))) : list;
  };
  const menu = () => row() ? ui.sourceMenu(row()!, true) : account() && entitlement() ? ui.planMenu(account()!, entitlement()!, true) : [];
  const parents = () => [{ label: s.title, onPress: () => ui.nav.popTo(1) }];
  const failure = () => detail()!.broken ? words.expiredLink : words.failed;
  const edit = () => ui.editDialog.set(row() ? { kind: "source", id: props.id } : { kind: "plan", host: account()!.provider.host, id: entitlement()!.id });
  const actions = () => <If when={detail()}><ToolbarGroup>
    <If when={detail()!.update}>
      <Button id="source-update" label={s.update} icon="refresh" busy={detail()!.updating} caption={detail()!.updating ? s.updating : s.update}
        onPress={() => detail()!.update!()} />
    </If>
    <MenuButton id="source-more" label={s.more(detail()!.title)} icon="more" iconOnly items={menu} />
  </ToolbarGroup></If>;

  const info = () => <View class="flex-1 min-w-0" style={{ gap: os === "windows" ? 4 : 12, minWidth: 280 }}>
    <If when={detail()!.failed || detail()!.broken}>
      <Banner id="source-failed" tone={detail()!.broken ? "bad" : "warn"} title={failure()}
        action={detail()!.update && !detail()!.updating ? { label: s.retry, onPress: () => detail()!.update!() } : undefined}>
        <If when={!detail()!.broken}><BannerText>{words.expiredLink}</BannerText></If>
      </Banner>
    </If>
    <If when={detail()!.dropped}>
      <Banner id="source-dropped-edits" tone="info" title={home.droppedEdits(detail()!.dropped!)} />
    </If>
    <If when={detail()!.mesh}>
      <Banner id="source-mesh" tone="info"><BannerText>{detail()!.mesh!}</BannerText></Banner>
    </If>
    <If when={detail()!.total}>
      <Section list id="source-usage">
        <Row title={words.usage} subtitle={[`${detail()!.used} / ${detail()!.total} GB`, detail()!.expires ? words.expiresOn(shortDate(detail()!.expires!)) : ""].filter(Boolean).join(" · ")}
          value={`${Math.round(detail()!.used! / detail()!.total! * 100)}%`} icon="activity" />
      </Section>
    </If>
    <Section list id="source-facts">
      <Row id="source-origin" title={words.source} subtitle={detail()!.source} icon="link"
        onPress={detail()!.sourcePress} chevron={!!detail()!.sourcePress}>
        <If when={(detail()!.failed || detail()!.broken) && row()?.kind === "link"} else={
          <If when={detail()!.link}><Button id="source-copy" label={words.copyShort} variant="ghost" size="small" onPress={() => void ui.copy(detail()!.link!())} /></If>
        }>
          <Button id="source-edit-link" label={words.editShort} variant="ghost" size="small" onPress={edit} />
        </If>
      </Row>
      <Row id="source-updated" title={words.updatedAt} subtitle={detail()!.updated} icon="clock" />
      <If when={!detail()!.total && detail()!.expires}>
        <Row title={words.expires} subtitle={detail()!.expires!} icon="bell" />
      </If>
      <If when={detail()!.setPool}>
        <SwitchRow id="source-pool" title={s.poolRow} subtitle={s.poolNote} icon="layers"
          checked={!!detail()!.pool} onChange={on => detail()!.setPool!(on)} />
      </If>
    </Section>
    <Section list id="source-actions">
      <Row id="source-override" title={words.editOverride} subtitle={overrideStore.has(detail()!.scope) ? s.set : s.notSet} chevron
        icon="terminal" onPress={() => ui.overrideDialog.set({ scope: detail()!.scope, name: detail()!.title })} />
      <If when={row()?.kind !== "text"}>
        <Row id="source-rules" title={s.rules} chevron icon="routes" onPress={() => ui.app.go(1)} />
      </If>
    </Section>
  </View>;

  const list = () => <View class="min-w-0" style={{ flex: 1.2, gap: os === "windows" ? 4 : 10, minWidth: 300 }}>
    <SearchField id="source-search" label={words.search} placeholder={words.search} clearLabel={say(common.clear)} value={query()} onChange={query.set} />
    <If when={nodes().length} else={<Label tone="muted">{home.empty}</Label>}>
      <Section list id="source-nodes">
        <NodeRows ui={ui} subscription={detail()!.key} count={detail()!.nodes} nodes={nodes()} />
      </Section>
    </If>
  </View>;

  return <Page title={detail()?.title ?? ""} caption={detail() ? [words.nodes(detail()!.nodes), inUse() ? words.inUse : ""].filter(Boolean).join(" · ") : undefined}
    parents={parents()} id="source-page" actions={actions()} width="wide">
    <If when={detail()} else={<Label tone="muted">{words.broken}</Label>}>
      <View class={narrow() ? "" : "flex-row items-start"} style={{ gap: os === "windows" ? 16 : 12 }}>
        {info()}
        {list()}
      </View>
    </If>
  </Page>;
}
