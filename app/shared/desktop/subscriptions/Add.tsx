import { effect, signal, untracked, View } from "nsh";
import { FieldColumn } from "../../../ui/FieldLabel";
import { Button, Field, narrow, os, Page, Row, Section, TextField, ToolbarGroup } from "../../../ui/Desktop";
import { protocols } from "../../protocols";
import { subscriptionStore } from "../../state/subscriptions";
import { bilingual } from "../../strings/feedback";
import { phoneSubscriptionStrings, subscriptionStrings } from "../../strings/subscriptions";
import { refusal, type SubscriptionsUi } from "./controller";
import { s } from "./strings";

const words = bilingual(subscriptionStrings);
const t = bilingual(phoneSubscriptionStrings);
export const addKeys = os === "macos" ? { link: "mod+n", file: "mod+o", text: "mod+shift+v" } : { link: "ctrl+l", file: "ctrl+o", text: "ctrl+shift+v" };
const shown = os === "macos" ? { file: "⌘O", text: "⇧⌘V" } : { file: "Ctrl+O", text: "Ctrl+Shift+V" };

export function AddPage(props: { ui: SubscriptionsUi }) {
  const ui = props.ui;
  const store = subscriptionStore;
  const url = signal("");
  const name = signal("");
  const busy = signal(false);
  const error = signal("");
  effect(() => {
    const prefill = ui.addPrefill();
    untracked(() => { url.set(prefill.url); name.set(prefill.name); error.set(""); });
  });
  const preview = () => store.previewLink(url().trim());
  const nodeLinks = () => !/^https?:\/\//i.test(url().trim()) && store.inspectNodes(url()).length > 0;
  const leave = () => ui.nav.pop();
  async function submit() {
    if (busy()) return;
    error.set("");
    const value = url().trim();
    if (!nodeLinks() && !/^https?:\/\/\S+$/i.test(value)) { error.set(s.invalid); return; }
    busy.set(true);
    try {
      if (nodeLinks()) await store.importText(url(), name().trim() || s.nodesName);
      else await store.importFromLink(value, name().trim());
      leave();
      ui.feedback.show({ message: s.saved });
    } catch (failure) {
      error.set(refusal(failure, (failure as Error).message === "forbidden" ? s.forbidden : s.invalid));
    } finally { busy.set(false); }
  }
  const actions = () => <ToolbarGroup>
    <Button id="add-cancel" label={s.cancel} onPress={leave} />
    <Button id="import-link" label={busy() ? s.importing : s.importAction} variant="primary" busy={busy()} disabled={!url().trim()} onPress={() => void submit()} />
  </ToolbarGroup>;
  return <Page title={t.addTitle} parents={[{ label: s.title, onPress: leave }]} id="add-page" actions={actions()} width="wide">
    <View class={narrow() ? "" : "flex-row items-start"} style={{ gap: os === "windows" ? 16 : 12 }}>
      <View class="flex-1 min-w-0" style={{ gap: 14, minWidth: 280, paddingTop: os === "macos" ? 4 : 0 }}>
        <FieldColumn>
        <Field label={s.url} error={error()}
          help={preview() ? s.recognized(words.names[preview()!.nameKey], preview()!.nodes, preview()!.remaining, preview()!.expires) : undefined}>
          <TextField id="link-url" label={s.url} value={url()} placeholder="https://" invalid={!!error()} disabled={busy()}
            onChange={value => { url.set(value); error.set(""); }} onSubmit={() => void submit()} />
        </Field>
        <Field label={s.nameLabel}>
          <TextField id="link-name" label={s.nameLabel} value={name()} disabled={busy()} placeholder={preview() ? words.names[preview()!.nameKey] : t.optionalShort}
            onChange={name.set} onSubmit={() => void submit()} />
        </Field>
        </FieldColumn>
      </View>
      <View class="flex-1 min-w-0" style={{ gap: os === "windows" ? 4 : 12, minWidth: 280 }}>
        <Section list id="add-other">
          <Row id="add-provider" title={s.signIn} chevron icon="user" onPress={() => ui.nav.push("signin")} />
          <Row id="add-file" title={s.file} subtitle={shown.file} icon="file" onPress={() => void ui.importFile()} />
          <Row id="add-nodes" title={s.text} subtitle={shown.text} icon="clipboard" onPress={() => ui.nodesDialog.set(true)} />
        </Section>
        <Section title={words.nodesRow} list id="add-protocols">
          <Each of={protocols}>{protocol => <Row id={`add-${protocol().id}`} title={protocol().label} chevron onPress={() => ui.newNode(protocol().id)} />}</Each>
        </Section>
      </View>
    </View>
  </Page>;
}
