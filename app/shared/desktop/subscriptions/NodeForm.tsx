import { Clipboard, signal, untracked } from "nsh";
import { ActionRow, Button, Field, FieldRow, IconButton, os, Page, Row, Section, SelectRow, SwitchRow, TextField, type Crumb } from "../../../ui/Desktop";
import { regions, type Node } from "../../fixtures/home";
import { nodesOf, profiles } from "../../home/profiles";
import { fieldNames, initialValues, isRequired, protocolOf, protocols, visibleFields, type Field as FormField, type Section as FormSection, type Value } from "../../protocols";
import { subscriptionStore } from "../../state/subscriptions";
import { say } from "../../strings/feedback";
import { zh } from "../../zh";
import { sourceName, type SubscriptionsUi } from "./controller";
import { addNode, isEdited, nodeTitle, protocolText, restoreNode, saveNode, settingsOf, subscribed, type NodeSettings } from "./nodes";
import { s } from "./strings";

// A node's form (D38, D41, D84), a page of its own: the protocol first, since it decides the rest; then the
// name, server and port (none for nodes that join a network); then the protocol's own fields, section by
// section, each shown only where it applies. Secrets hide behind an eye, certificates and keys take several
// lines, empty fields say whether they are needed, and 保存 stays off until every needed one is set. A
// subscription's node keeps its changes on this device and can go back to the subscription's settings.

/** Where a node's form opens: a node of a subscription (`<key>#<index>`), or a new one (`new:<protocol>`). */
export function resolveNode(arg: string): { node: Node | null; key: string; protocol?: string } {
  if (arg.startsWith("new:")) return { node: null, key: "source:manual", protocol: arg.slice(4) };
  const at = arg.lastIndexOf("#");
  const key = arg.slice(0, at);
  const index = Number(arg.slice(at + 1));
  const count = key.startsWith("source:")
    ? subscriptionStore.listSubscriptions().find(row => `source:${row.id}` === key)?.nodes ?? 0
    : profiles().find(item => item.key === key)?.nodes ?? 0;
  return { node: nodesOf(key, count)[index] ?? null, key };
}
/** The name of the subscription a node comes from. */
const subscriptionTitle = (key: string) => {
  if (key.startsWith("source:")) { const row = subscriptionStore.listSubscriptions().find(item => `source:${item.id}` === key); return row ? sourceName(row) : ""; }
  return profiles().find(item => item.key === key)?.title ?? "";
};

const NONE = "∅";
const sections: { id: FormSection; title: () => string }[] = [
  { id: "auth", title: () => zh.auth }, { id: "transport", title: () => zh.transportSection }, { id: "tls", title: () => "TLS" }, { id: "advanced", title: () => zh.advanced },
];

export function NodeForm(props: { ui: SubscriptionsUi; arg: string; parents: Crumb[] }) {
  const ui = props.ui;
  const target = untracked(() => resolveNode(props.arg));
  const creating = target.node === null;
  const node = target.node;
  const region = signal("0");
  const start = (): NodeSettings => creating
    ? { name: "", protocol: protocolOf(target.protocol ?? "ss").id, server: "", port: "443", values: initialValues(protocolOf(target.protocol ?? "ss")) }
    : settingsOf(node!);
  const draft = signal<NodeSettings>(untracked(start));
  const revealed = signal<string[]>([]);
  const set = (patch: Partial<NodeSettings>) => draft.update(value => ({ ...value, ...patch }));
  const setValue = (key: string, value: Value) => draft.update(current => {
    const values = { ...current.values, [key]: value };
    const field = protocolOf(current.protocol).fields.find(item => item.key === key);
    return { ...current, values: { ...values, ...field?.implies?.(values) } };
  });
  const protocol = () => protocolOf(draft().protocol);
  const addressed = () => protocol().address !== false;
  const port = () => Number(draft().port);
  const portValid = () => Number.isInteger(port()) && port() >= 1 && port() <= 65535;
  const filled = () => visibleFields(protocol(), draft().values)
    .every(field => !isRequired(field, draft().values) || String(draft().values[field.key] ?? "").trim() !== "");
  const valid = () => !!draft().name.trim() && (!addressed() || (!!draft().server.trim() && portValid())) && filled();
  const changed = () => creating || JSON.stringify(draft()) !== JSON.stringify(settingsOf(node!));
  /** Another protocol: its own fields, keeping what both share (a password, the SNI). */
  function switchTo(id: string) {
    const values = initialValues(protocolOf(id));
    for (const key of Object.keys(values)) if (key in draft().values) values[key] = draft().values[key];
    set({ protocol: id, values });
  }
  function save() {
    if (!valid() || !changed()) return;
    const value = { ...draft(), name: draft().name.trim(), server: draft().server.trim() };
    if (creating) {
      const made: Node = { region: regions[Number(region())], name: value.name, protocol: protocolText(value), latency: null };
      addNode(made, value, zh.manualSource);
      ui.nav.popTo(1);
    } else {
      saveNode(node!, value);
      ui.nav.pop();
    }
    ui.feedback.show({ message: s.nodeSaved });
  }
  function restore() {
    if (!node) return;
    restoreNode(node);
    draft.set(subscribed(node));
  }
  async function copyInfo() {
    if (!node) return;
    const done = await Clipboard.writeText(`${nodeTitle(node)} · ${node.region.name} · ${protocolText(draft())}`).catch(() => "failed");
    ui.feedback.show(done === "failed" ? { message: s.clipboard, error: true } : { message: s.copiedInfo });
  }
  const label = (field: FormField) => say(field.label ?? fieldNames[field.key] ?? fieldNames[field.key.split(".").pop()!] ?? [field.key, field.key]);
  const optionLabel = (field: FormField, id: string) => field.labels?.[id] ? say(field.labels[id]) : id === "" ? zh.none : id;
  const hint = (field: FormField) => {
    const needed = isRequired(field, draft().values);
    if (field.kind === "list") return needed ? zh.requiredList : zh.listHint;
    if (field.kind === "multiline") return `${needed ? zh.required : zh.optional} · ${zh.pasteHint}`;
    return needed ? zh.required : zh.optional;
  };

  /** One field of the protocol, as its kind is edited on a desktop. */
  function Value(props: { field: FormField }) {
    const field = props.field;
    const value = () => draft().values[field.key] ?? "";
    const id = `node-field-${field.key}`;
    if (field.kind === "toggle") return <SwitchRow id={id} title={label(field)} checked={value() === true} onChange={next => setValue(field.key, next)} />;
    if (field.kind === "choice") return <SelectRow id={id} title={label(field)} value={String(value()) === "" ? NONE : String(value())}
      options={(field.options ?? []).map(option => ({ value: option === "" ? NONE : option, label: optionLabel(field, option) }))}
      onChange={next => setValue(field.key, next === NONE ? "" : next)} />;
    const secret = () => field.kind === "secret";
    const shown = () => revealed().includes(field.key);
    return <Row title={label(field)}>
      <TextField id={id} label={label(field)} value={String(value())} placeholder={hint(field)} mono={field.kind !== "text"} masked={secret() && !shown()}
        width={field.kind === "number" ? 140 : 260} align={os === "macos" ? "right" : "left"} onChange={next => setValue(field.key, next)} onSubmit={save} />
      <If when={secret()}>
        <IconButton label={shown() ? s.hideValue(label(field)) : s.showValue(label(field))} icon={shown() ? "eyeOff" : "eye"} selected={shown()}
          onPress={() => revealed.update(list => list.includes(field.key) ? list.filter(key => key !== field.key) : [...list, field.key])} />
      </If>
    </Row>;
  }

  const title = () => creating ? s.newNode(protocol().label) : nodeTitle(node!);
  return <Page title={title()} parents={props.parents} id="node-page"
    actions={<Button id="save-node" label={creating ? s.addNode : s.save} variant="primary" disabled={!changed() || !valid()} onPress={save} />}>
    <Section>
      <SelectRow id="node-protocol" title={s.protocol} value={draft().protocol} options={protocols.map(item => ({ value: item.id, label: item.label }))} onChange={switchTo} />
    </Section>
    <Section note={creating ? undefined : zh.fromSubscription(subscriptionTitle(target.key))}>
      <FieldRow id="node-name" title={s.nodeName} value={draft().name} placeholder={zh.required} width={260} onChange={value => set({ name: value })} onSubmit={save} />
      <If when={creating}>
        <SelectRow id="node-region" title={s.region} value={region()} options={regions.map(item => ({ value: String(item.index), label: item.name }))} onChange={region.set} />
      </If>
      <If when={addressed()}>
        <FieldRow id="node-server" title={s.server} value={draft().server} placeholder={zh.serverHint} width={260} onChange={value => set({ server: value })} onSubmit={save} />
        <FieldRow id="node-port" title={s.port} value={draft().port} width={140} onChange={value => set({ port: value })} onSubmit={save}
          invalid={!!draft().port && !portValid()} error={!!draft().port && !portValid() ? s.badPort : undefined} />
      </If>
    </Section>
    <Each of={sections}>{section => {
      const fields = () => visibleFields(protocol(), draft().values).filter(field => field.section === section().id);
      const rows = () => fields().filter(field => field.kind !== "multiline");
      const blocks = () => fields().filter(field => field.kind === "multiline");
      return <If when={fields().length > 0}>
        <If when={rows().length > 0}>
          <Section title={section().title()}>
            <Each of={rows()} key={field => field.key + field.kind + (field.options?.join() ?? "")}>{field => <Value field={field()} />}</Each>
          </Section>
        </If>
        <Each of={blocks()} key={field => field.key}>{field =>
          <Field label={label(field())} help={hint(field())}>
            <TextField id={`node-field-${field().key}`} label={label(field())} value={String(draft().values[field().key] ?? "")} multiline mono height={96}
              onChange={next => setValue(field().key, next)} />
          </Field>
        }</Each>
      </If>;
    }}</Each>
    <If when={!creating}>
      <Section>
        <ActionRow id="copy-node" title={s.copyInfo} icon="copy" label={s.copyShort} onPress={() => void copyInfo()} />
        <If when={isEdited(node!)}>
          <ActionRow id="restore-node" title={s.restore} icon="undo" label={s.restoreShort} variant="danger" onPress={restore} />
        </If>
      </Section>
    </If>
  </Page>;
}
