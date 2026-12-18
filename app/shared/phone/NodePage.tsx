import { Clipboard, effect, signal, Text, token, untracked, View } from "nsh";
import { BarAction, Cell, type Choice, CollapsingPage, ConfirmSheet, FieldCell, glyphs, Group, IconTile, Latency, TextBlockCell, Toggle } from "../../ui/Mobile";
import { Flag } from "../../ui/Flag";
import type { Node } from "../fixtures/home";
import { businessHome } from "../home/business";
import { nodeLabel } from "../home/label";
import { idOf, isUsed, nodesOf, profiles } from "../home/profiles";
import { business } from "../live";
import type { NodeSettings } from "../protocols";
import { bilingual } from "../strings/feedback";
import { subscriptionStrings } from "../strings/subscriptions";
import { marks } from "./marks";
import { ActionText } from "./Subscriptions";
import { choicesOf, createNodeDraft, failureText, fieldLabel, formSections, optionLabel, shownValue } from "../nodeForm";
import { isRequired, protocols, protocolText, unsupported, type Field } from "../protocols";
import { subscriptionStore } from "../state/subscriptions";
import { common, say } from "../strings/feedback";
import { zh } from "../zh";

export function NodePage(props: { server: Node | null; back: () => void; bottom: number; choose: (request: Choice) => void;
  subscription?: string; protocol?: string; done?: () => void; saved?: (server: Node) => void }) {
  const node = props.server;
  const creating = node === null;
  const profile = idOf(props.subscription ?? "source:manual");
  const fromSubscription = !creating && profile !== "manual";
  const error = signal("");
  const form = createNodeDraft(node, profile, props.protocol ?? "ss", message => error.set(message));
  const draft = form.draft;
  const busy = signal(false);
  const restoring = signal(false);

  async function save() {
    if (!form.valid() || !form.changed() || busy()) return;
    busy.set(true);
    error.set("");
    try {
      if (creating) await subscriptionStore.addManualNode(form.trimmed(), zh.manualSource);
      else await subscriptionStore.editNode(profile, node.name, form.trimmed());
    } catch (failure) {
      error.set(failureText(failure));
      return;
    } finally { busy.set(false); }
    if (!creating) props.saved?.({ ...node, name: form.trimmed().name || node.name });
    (creating ? props.done ?? props.back : props.back)();
  }
  async function restore() {
    restoring.set(false);
    if (!node || busy()) return;
    busy.set(true);
    error.set("");
    try { await subscriptionStore.restoreNode(profile, node.name); }
    catch (failure) { error.set(failureText(failure)); return; }
    finally { busy.set(false); }
    props.back();
  }
  function openChoice(field: Field) {
    props.choose({ title: fieldLabel(field), value: () => String(draft().values[field.key] ?? ""),
      options: choicesOf(field, draft().values[field.key] ?? "").map(id => field.key === "plugin" && unsupported(id, "plugins")
        ? { id, label: optionLabel(field, id), disabled: true, detail: say(common.unsupported) } : { id, label: optionLabel(field, id) }),
      choose: id => form.setValue(field.key, id) });
  }

  function EditRow(props: { field: Field; divider: boolean }) {
    const field = props.field;
    const value = () => draft().values[field.key] ?? "";
    const needed = () => isRequired(field, draft().values);
    if (field.kind === "toggle") return <Cell title={fieldLabel(field)} divider={props.divider}
      trailing={<Toggle checked={value() === true} label={fieldLabel(field)} onChange={next => form.setValue(field.key, next)} />} />;
    if (field.kind === "choice") return <Cell title={fieldLabel(field)} value={shownValue(field, value())} chevron field divider={props.divider}
      onPress={() => openChoice(field)} />;
    if (field.kind === "multiline") return <TextBlockCell label={fieldLabel(field)} value={String(value())} divider={props.divider}
      placeholder={needed() ? `${zh.required} · ${zh.pasteHint}` : `${zh.optional} · ${zh.pasteHint}`} onChange={next => form.setValue(field.key, next)} />;
    return <FieldCell label={fieldLabel(field)} value={String(value())} mono={field.kind !== "text"} divider={props.divider}
      masked={field.kind === "secret"}
      placeholder={field.kind === "list" ? (needed() ? zh.requiredList : zh.listHint) : needed() ? zh.required : zh.optional}
      keyboardType={field.kind === "number" ? "number-pad" : "default"} onChange={next => form.setValue(field.key, next)} />;
  }
  return <View class="flex-1 bg-background">
    <CollapsingPage title={creating ? zh.newNode : node.name} back={props.back} bottom={props.bottom}
      actions={<BarAction testID="save-node" label={zh.save} onPress={() => void save()} disabled={!form.changed() || !form.valid()} busy={busy()} />}>
      <If when={!!error()}>
        <Text class="text-destructive text-[13px] mx-8 mb-3" accessibilityLiveRegion="assertive">{error()}</Text>
      </If>
      <If when={form.loaded()}>
        <Group>
          <Cell title={zh.protocolRow} value={form.protocol().label} chevron field
            onPress={() => props.choose({
              title: zh.protocolRow, value: () => draft().protocol, choose: form.switchTo,
              options: protocols.map(item => unsupported(item.id) ? { id: item.id, label: item.label, disabled: true, detail: say(common.unsupported) } : { id: item.id, label: item.label }),
            })} />
        </Group>
        <Group note={fromSubscription ? zh.fromSubscription(profiles().find(item => item.key === props.subscription)?.title ?? "") : undefined}>
          <If when={fromSubscription} else={<FieldCell label={zh.nameRow} value={draft().name} placeholder={zh.required} onChange={value => form.set({ name: value })} />}>
            <Cell title={zh.nameRow} value={draft().name} />
          </If>
          <If when={form.addressed()}>
            <FieldCell label={zh.serverRow} value={draft().server} placeholder={zh.serverHint} keyboardType="url" mono divider onChange={value => form.set({ server: value })} />
            <FieldCell label={zh.portRow} value={draft().port} keyboardType="number-pad" mono divider onChange={value => form.set({ port: value })} />
          </If>
        </Group>
        <If when={form.addressed() && !!draft().port && !form.portValid() && !!draft().name.trim() && !!draft().server.trim()}>
          <Text class="text-destructive text-[13px] mx-8 -mt-5 mb-6">{zh.portInvalid}</Text>
        </If>
        <Each of={formSections}>{section => {
          const fields = () => form.fields(section().id);
          return <If when={fields().length > 0}>
            <Group title={section().title()}>
              <Each of={fields()} key={field => field.key + field.kind + (field.options?.join() ?? "")}>{(field, index) =>
                <EditRow field={field()} divider={index() > 0} />
              }</Each>
            </Group>
          </If>;
        }}</Each>
        <If when={!creating}>
          <Group>
            <Cell title={zh.copyInfo} accent onPress={() => void Clipboard.writeText(`${node!.name} · ${node!.region.name} · ${protocolText(draft())}`)} />
          </Group>
          <If when={fromSubscription && node!.edited}>
            <Group><Cell title={zh.restoreNode} destructive onPress={() => restoring.set(true)} /></Group>
          </If>
        </If>
      </If>
    </CollapsingPage>
    <ConfirmSheet open={restoring()} icon={glyphs.refresh} destructive confirm={zh.restoreAction} cancel={say(common.cancel)}
      title={node ? zh.restoreNodeTitle(node.name) : ""} message={zh.restoreNodeNote}
      onClose={() => restoring.set(false)} onConfirm={() => void restore()} />
  </View>;
}

const words = bilingual(subscriptionStrings);
const tile = 28;
const testedAt = signal<Record<string, number>>({});
const testing = signal<string[]>([]);
const minutesSince = (at: number) => Math.floor((Date.now() - at) / 60_000);

export function NodeDetailPage(props: { server: Node; subscription: string; back: () => void; bottom: number; edit: () => void }) {
  const key = props.subscription;
  const profile = () => profiles().find(item => item.key === key);
  const node = () => nodesOf(key, profile()?.nodes ?? 0).find(item => item.name === props.server.name) ?? props.server;
  const manual = key === "source:manual";
  const settings = signal<NodeSettings | null>(null);
  effect(() => {
    const server = node();
    untracked(() => void subscriptionStore.nodeSettings(idOf(key), server).then(found => settings.set(found)).catch(() => {}));
  });
  const removing = signal(false);
  const error = signal("");
  const name = () => props.server.name;
  if (!business() && testedAt()[name()] === undefined) testedAt.update(all => ({ ...all, [name()]: Date.now() - 2 * 60_000 }));
  const measuring = () => testing().includes(name()) || (business() ? businessHome().measuring(name()) && isUsed(key) : false);
  async function test() {
    if (testing().includes(name())) return;
    testing.update(list => [...list, name()]);
    try {
      const api = business();
      if (api && isUsed(key)) await api.Home.testNodes([name()]);
      else if (api) await subscriptionStore.test(idOf(key));
      else await new Promise(resolve => setTimeout(resolve, 600));
      testedAt.update(all => ({ ...all, [name()]: Date.now() }));
    } catch (failure) { console.error(`node test: ${String(failure)}`); }
    finally { testing.update(list => list.filter(item => item !== name())); }
  }
  const lastTested = () => Math.max(testedAt()[name()] ?? 0, node().testedAt ?? 0) || undefined;
  if (business() && isUsed(key) && (lastTested() ?? 0) < Date.now() - 5 * 60_000) void test();
  const tested = () => measuring() ? words.testing : lastTested() !== undefined ? words.tested(minutesSince(lastTested()!))
    : node().latency === undefined ? words.untested : "";
  const groups = () => business()
    ? businessHome().groups().filter(group => group.regions.some(row => row.nodes.some(item => item.name === name()))).map(group => group.name)
    : isUsed(key) ? zh.groups.slice(0, 3) : [];
  const address = () => settings() && settings()!.server ? `${settings()!.server}:${settings()!.port}` : "";
  async function remove() {
    removing.set(false);
    try { await subscriptionStore.removeManualNode(name()); }
    catch (failure) { error.set(failureText(failure)); return; }
    props.back();
  }
  return <View class="flex-1 bg-background">
    <CollapsingPage title={nodeLabel(node().name)} back={props.back} bottom={props.bottom}>
      <If when={!!error()}><Text class="text-destructive text-[13px] mx-8 mb-3" accessibilityLiveRegion="assertive">{error()}</Text></If>
      <Group card class="mb-3">
        <Cell title={nodeLabel(node().name)} note={words.from(profile()?.title ?? zh.manualSource)}
          tile={<View class="items-center justify-center" style={{ width: tile, height: tile }}><Flag code={node().region.code} size={26} ring={token("flag-ring")} /></View>}
          trailing={<Latency value={node().latency} timeout={zh.timeout} size={15} />} />
      </Group>
      <Group card class="mb-3">
        <If when={address()}>
          <Cell title={words.addressRow} note={address()} tile={<IconTile path={marks.pin} tint={token("tile-pink")} size={tile} />}
            trailing={<ActionText testID="copy-address" label={words.copyShort} onPress={() => void Clipboard.writeText(address())} />} />
        </If>
        <Cell title={words.protocol} note={settings() ? protocolText(settings()!) : node().protocol} divider={!!address()}
          tile={<IconTile path={glyphs.shield} tint={token("tile-indigo")} size={tile} />} />
        <Cell title={words.region} note={`${node().region.name} · ${words.detected}`} divider tile={<IconTile path={glyphs.globe} tint={token("tile-blue")} size={tile} />} />
        <Cell title={words.latency} note={tested()} divider tile={<IconTile path={glyphs.pulse} tint={token("tile-green")} size={tile} />}
          trailing={<If when={!business() || !manual || isUsed(key)}><ActionText testID="test-node" label={words.test} disabled={measuring()} onPress={() => void test()} /></If>} />
      </Group>
      <If when={groups().length}>
        <Group card class="mb-3">
          <Cell title={words.groupsUsing} note={groups().join(words.listJoin)} tile={<IconTile path={marks.folder} tint={token("tile-orange")} size={tile} />} />
        </Group>
      </If>
      <If when={node().editable !== false}>
        <Group card class="mb-3">
          <Cell testID="edit-node" title={words.editNode} note={manual ? undefined : words.editNote} chevron onPress={props.edit}
            tile={<IconTile path={glyphs.pencil} tint={token("tile-orange")} size={tile} />} />
        </Group>
      </If>
      <If when={manual}>
        <Group card class="mb-3">
          <Cell testID="delete-node" title={words.deleteNode} destructive onPress={() => removing.set(true)} tile={<IconTile path={glyphs.trash} tint={token("tile-red")} size={tile} />} />
        </Group>
      </If>
    </CollapsingPage>
    <ConfirmSheet open={removing()} icon={glyphs.trash} destructive confirm={zh.deleteNode} cancel={say(common.cancel)}
      title={zh.deleteNodeTitle(name())} message={zh.deleteNodeNote}
      onClose={() => removing.set(false)} onConfirm={() => void remove()} />
  </View>;
}
