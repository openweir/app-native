import { View } from "nsh";
import { ActionRow, Badge, Button, IconButton, Label, MenuButton, metrics, os, Page, Row, Section, SelectRow, SwitchRow, ToolbarGroup } from "../../../ui/Desktop";
import { Banner } from "../../../ui/DesktopInputs";
import { Meter } from "../../../ui/DesktopItems";
import { overrideStore } from "../../state/overrides";
import { subscriptionStore } from "../../state/subscriptions";
import { bilingual } from "../../strings/feedback";
import { phoneSubscriptionStrings, subscriptionStrings } from "../../strings/subscriptions";
import { bytes, day, unlimited } from "../../traffic";
import { sourceName, sourceOrigin, type SubscriptionsUi } from "./controller";
import { NodeRows } from "./List";
import { chooseInterval, intervalOf } from "./nodes";
import { s, type Interval } from "./strings";

// An imported subscription's page (D44): what it holds — usage and expiry, its nodes, where it comes from,
// when it updated — then everything done with it: updating it and how often, the node pool, its override,
// its rules, its name and link, deleting it. A failed update or a dead link says so at the top.

const words = bilingual(subscriptionStrings);
const t = bilingual(phoneSubscriptionStrings);
const choices: Interval[] = ["1h", "6h", "12h", "24h"];

export function SourcePage(props: { ui: SubscriptionsUi; id: string }) {
  const ui = props.ui;
  const store = subscriptionStore;
  const row = () => store.listSubscriptions().find(item => item.id === props.id) ?? null;
  const link = () => row()?.kind === "link";
  const updated = () => !row() ? "" : row()!.state === "updating" ? words.updating : row()!.updated < 0 ? t.whenNow : t.when[row()!.updated] ?? "";
  const usage = () => row()?.traffic;
  const parents = () => [{ label: s.title, onPress: () => ui.nav.popTo(1) }];
  const actions = () => <If when={row()}><ToolbarGroup>
    <If when={link()}>
      <Button id="source-update" label={s.update} icon="refresh" busy={row()!.state === "updating"} caption={row()!.state === "updating" ? s.updating : s.update}
        onPress={() => void store.update(row()!)} />
    </If>
    <MenuButton id="source-more" label={s.more(sourceName(row()!))} icon="more" iconOnly items={() => ui.sourceMenu(row()!, true)} />
  </ToolbarGroup></If>;
  return <Page title={row() ? sourceName(row()!) : ""} parents={parents()} id="source-page" actions={actions()}>
    <If when={row()}>
      <If when={row()!.state === "broken"}>
        <Banner id="source-broken" tone="bad" title={s.unusable} action={{ label: s.edit, onPress: () => ui.editDialog.set({ kind: "source", id: props.id }) }} />
      </If>
      <If when={row()!.state === "warning"}>
        <Banner id="source-warning" tone="warn" title={s.updateFailed} action={{ label: s.retry, onPress: () => void store.update(row()!) }} />
      </If>
      <Section list id="source-facts">
        <If when={usage()}>
          <Row title={s.usage} value={usage()!.total ? s.usedOf(bytes(usage()!.upload + usage()!.download), bytes(usage()!.total)) : `${bytes(usage()!.upload + usage()!.download)} / ${unlimited}`} />
          <If when={usage()!.total}>
            <View style={{ paddingHorizontal: metrics.inset, paddingBottom: metrics.inset }}>
              <Meter value={(usage()!.upload + usage()!.download) / usage()!.total * 100} label={s.usage} />
            </View>
          </If>
          <Row title={s.expires} value={usage()!.expire ? day(usage()!.expire) : unlimited} />
        </If>
        <Row title={s.nodes} value={s.nodeCount(row()!.nodes)} />
        <Row title={s.source} value={row()!.kind === "file" ? `${s.local} · ${sourceOrigin(row()!)}` : sourceOrigin(row()!)}>
          <If when={row()!.kind === "file"}><Badge label={s.fileTag} /></If>
        </Row>
        <Row title={s.updatedAt} value={updated()} />
      </Section>
      <If when={row()!.url}>
        <Section title={s.url}>
          <Row title={row()!.url!} id="source-url">
            <IconButton id="source-copy" label={s.copy} icon="copy" onPress={() => void ui.copy(row()!.url!)} size={os === "macos" ? 22 : undefined} />
          </Row>
        </Section>
      </If>
      <Section>
        <If when={link()}>
          <SwitchRow id="source-auto" title={s.autoUpdate} icon="clock" checked={row()!.autoUpdate !== false}
            onChange={on => store.configure(props.id, { autoUpdate: on, inPool: row()!.inPool })} />
          <If when={row()!.autoUpdate !== false}>
            <SelectRow id="source-interval" title={s.interval} nested value={intervalOf(props.id) === "off" ? "6h" : intervalOf(props.id)}
              options={choices.map(value => ({ value, label: s.intervals[value] }))} onChange={value => chooseInterval(props.id, value)} />
          </If>
        </If>
        <SwitchRow id="source-pool" title={s.poolRow} subtitle={s.poolNote} icon="layers" checked={row()!.inPool !== false}
          onChange={on => store.configure(props.id, { autoUpdate: row()!.autoUpdate, inPool: on })} />
      </Section>
      <Section>
        <Row id="source-override" title={s.overrideRow} icon="terminal" value={overrideStore.has(props.id) ? s.set : s.notSet}
          onPress={() => ui.overrideDialog.set({ scope: props.id, name: sourceName(row()!) })} />
        <Row id="source-rules" title={s.rules} icon="routes" chevron disabled={row()!.kind === "text"} onPress={() => ui.app.go(1)} />
        <Row id="source-edit" title={s.edit} icon="pencil" onPress={() => ui.editDialog.set({ kind: "source", id: props.id })} />
      </Section>
      <Section title={s.nodeCount(row()!.nodes)} list>
        <NodeRows ui={ui} subscription={`source:${props.id}`} count={row()!.nodes} />
      </Section>
      <Section>
        <ActionRow id="source-delete" title={s.deleteAction} subtitle={s.deleteBody(row()!.nodes)} icon="trash" label={s.remove} variant="danger"
          onPress={() => void ui.remove(row()!)} />
      </Section>
    </If>
    <If when={!row()}><Label tone="muted">{words.broken}</Label></If>
  </Page>;
}
