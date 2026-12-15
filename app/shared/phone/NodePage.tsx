import { Clipboard, signal, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import { Glyph } from "../../ui/Controls";
import { BarAction, Cell, type Choice, CollapsingPage, ConfirmSheet, FieldCell, glyphs, Group, TextBlockCell, Toggle } from "../../ui/Mobile";
import type { Node } from "../fixtures/home";
import { profiles } from "../home/profiles";
import { createNodeDraft, editable, failureText, fieldLabel, formSections, optionLabel, shownValue } from "../nodeForm";
import { isRequired, protocols, protocolText, unsupported, type Field } from "../protocols";
import { subscriptionStore } from "../state/subscriptions";
import { common, say } from "../strings/feedback";
import { zh } from "../zh";

export function NodePage(props: { server: Node | null; back: () => void; bottom: number; choose: (request: Choice) => void;
  subscription?: string; protocol?: string; done?: () => void }) {
  const node = props.server;
  const creating = node === null;
  const canEdit = editable(node);
  const error = signal("");
  const form = createNodeDraft(node, props.protocol ?? "ss", message => error.set(message));
  const draft = form.draft;
  const busy = signal(false);
  const removing = signal(false);
  const revealed = signal<string[]>([]);

  async function save() {
    if (!canEdit || !form.valid() || !form.changed() || busy()) return;
    busy.set(true);
    error.set("");
    try {
      if (creating) await subscriptionStore.addManualNode(form.trimmed(), zh.manualSource);
      else await subscriptionStore.editManualNode(node.name, form.trimmed());
    } catch (failure) {
      error.set(failureText(failure));
      return;
    } finally { busy.set(false); }
    (creating ? props.done ?? props.back : props.back)();
  }
  async function remove() {
    if (!node) return;
    removing.set(false);
    try { await subscriptionStore.removeManualNode(node.name); }
    catch (failure) { error.set(failureText(failure)); return; }
    props.back();
  }
  function openChoice(field: Field) {
    props.choose({ title: fieldLabel(field), value: () => String(draft().values[field.key] ?? ""),
      options: (field.options ?? []).map(id => field.key === "plugin" && unsupported(id, "plugins")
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
  function ViewRow(props: { field: Field; divider: boolean }) {
    const field = props.field;
    const secret = field.kind === "secret";
    const shown = () => !secret || revealed().includes(field.key);
    const reveal = () => revealed.update(list => list.includes(field.key) ? list.filter(key => key !== field.key) : [...list, field.key]);
    return <Cell title={fieldLabel(field)} value={shown() ? shownValue(field, draft().values[field.key] ?? "") : "••••••••"} divider={props.divider}
      trailing={secret ? <Button accessibilityLabel={`${shown() ? say(hide) : say(show)}${fieldLabel(field)}`} onPress={reveal}
        class="size-9 -mr-2 items-center justify-center active:opacity-60">
        <Glyph path={shown() ? glyphs.eyeOff : glyphs.eye} size={20} weight={1.6} color={token("muted-foreground")} />
      </Button> : undefined} />;
  }
  const shownFields = (section: Parameters<typeof form.fields>[0]) => form.fields(section).filter(field => canEdit || String(draft().values[field.key] ?? "") !== "");

  return <View class="flex-1 bg-background">
    <CollapsingPage title={creating ? zh.newNode : node.name} back={props.back} bottom={props.bottom}
      actions={canEdit ? <BarAction testID="save-node" label={zh.save} onPress={() => void save()} disabled={!form.changed() || !form.valid()} busy={busy()} /> : undefined}>
      <If when={!!error()}>
        <Text class="text-destructive text-[13px] mx-8 mb-3" accessibilityLiveRegion="assertive">{error()}</Text>
      </If>
      <If when={form.loaded()}>
        <Group>
          <Cell title={zh.protocolRow} value={canEdit ? form.protocol().label : protocolText(draft())} chevron={canEdit} field={canEdit}
            onPress={canEdit ? () => props.choose({
              title: zh.protocolRow, value: () => draft().protocol, choose: form.switchTo,
              options: protocols.map(item => unsupported(item.id) ? { id: item.id, label: item.label, disabled: true, detail: say(common.unsupported) } : { id: item.id, label: item.label }),
            }) : undefined} />
        </Group>
        <Group note={canEdit ? undefined : zh.fromSubscription(profiles().find(item => item.key === props.subscription)?.title ?? "")}>
          <If when={canEdit} else={<>
            <Cell title={zh.nameRow} value={draft().name} />
            <Cell title={zh.regionRow} value={node!.region.name} divider />
            <If when={form.addressed()}>
              <Cell title={zh.serverRow} value={draft().server} divider />
              <Cell title={zh.portRow} value={draft().port} divider />
            </If>
          </>}>
            <FieldCell label={zh.nameRow} value={draft().name} placeholder={zh.required} onChange={value => form.set({ name: value })} />
            <If when={form.addressed()}>
              <FieldCell label={zh.serverRow} value={draft().server} placeholder={zh.serverHint} keyboardType="url" mono divider onChange={value => form.set({ server: value })} />
              <FieldCell label={zh.portRow} value={draft().port} keyboardType="number-pad" mono divider onChange={value => form.set({ port: value })} />
            </If>
          </If>
        </Group>
        <If when={canEdit && form.addressed() && !!draft().port && !form.portValid() && !!draft().name.trim() && !!draft().server.trim()}>
          <Text class="text-destructive text-[13px] mx-8 -mt-5 mb-6">{zh.portInvalid}</Text>
        </If>
        <Each of={formSections}>{section => {
          const fields = () => shownFields(section().id);
          return <If when={fields().length > 0}>
            <Group title={section().title()}>
              <Each of={fields()} key={field => field.key + field.kind + (field.options?.join() ?? "")}>{(field, index) =>
                canEdit ? <EditRow field={field()} divider={index() > 0} /> : <ViewRow field={field()} divider={index() > 0} />
              }</Each>
            </Group>
          </If>;
        }}</Each>
        <If when={!creating}>
          <Group>
            <Cell title={zh.copyInfo} accent onPress={() => void Clipboard.writeText(`${node!.name} · ${node!.region.name} · ${protocolText(draft())}`)} />
          </Group>
          <If when={canEdit}>
            <Group><Cell title={zh.deleteNode} destructive onPress={() => removing.set(true)} /></Group>
          </If>
        </If>
      </If>
    </CollapsingPage>
    <ConfirmSheet open={removing()} icon={glyphs.trash} destructive confirm={zh.deleteNode} cancel={say(common.cancel)}
      title={node ? zh.deleteNodeTitle(node.name) : ""} message={zh.deleteNodeNote}
      onClose={() => removing.set(false)} onConfirm={() => void remove()} />
  </View>;
}

const show = ["显示", "Show "] as const;
const hide = ["隐藏", "Hide "] as const;
