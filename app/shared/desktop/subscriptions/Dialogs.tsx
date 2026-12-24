import { batch, effect, signal, untracked } from "nsh";
import { Field, FormDialog, Label, os, TextField } from "../../../ui/Desktop";
import { CodeField } from "../../../ui/DesktopCode";
import { BusinessError } from "../../live";
import { accountStore } from "../../state/account";
import { check, GLOBAL, overrideStore } from "../../state/overrides";
import { fileStem, subscriptionStore } from "../../state/subscriptions";
import { planName, sourceName, type SubscriptionsUi } from "./controller";
import { s } from "./strings";

const widths = {
  short: os === "windows" ? 416 : os === "linux" ? 420 : 368,
  code: 576,
};

export function Dialogs(props: { ui: SubscriptionsUi }) {
  return <>
    <NodesDialog ui={props.ui} />
    <EditDialog ui={props.ui} />
    <OverrideDialog ui={props.ui} />
    <FileDialog ui={props.ui} />
  </>;
}

function NodesDialog(props: { ui: SubscriptionsUi }) {
  const ui = props.ui;
  const text = signal("");
  const name = signal("");
  const busy = signal(false);
  const error = signal("");
  effect(() => {
    if (ui.nodesDialog()) untracked(() => batch(() => { text.set(""); name.set(""); error.set(""); busy.set(false); }));
  });
  const found = () => subscriptionStore.inspectNodes(text()).length;
  async function submit() {
    if (busy()) return;
    if (!text().trim()) { error.set(s.noNodes); return; }
    if (!found()) { error.set(s.unsupported); return; }
    busy.set(true);
    try {
      const count = found();
      await subscriptionStore.importText(text(), name().trim() || s.nodesName);
      ui.nodesDialog.set(false);
      ui.feedback.show({ message: s.nodesSaved(count) });
      if (ui.nav.top().id === "add") ui.nav.pop();
    } catch { error.set(s.unsupported); }
    finally { busy.set(false); }
  }
  return <FormDialog id="nodes-dialog" title={s.nodesTitle} open={ui.nodesDialog()} onClose={() => ui.nodesDialog.set(false)} cancel={s.cancel} busy={busy()}
    width={widths.short} submit={{ label: busy() ? s.importing : s.importAction, onPress: () => void submit() }}>
    <Field label={s.nodeLinks} error={error()} help={found() ? s.found(found()) : s.nodeHelp}>
      <TextField id="nodes-text" label={s.nodeLinks} value={text()} multiline mono height={os === "macos" ? 120 : 132} invalid={!!error()}
        placeholder="vless://…#香港 01" onChange={value => { text.set(value); error.set(""); }} />
    </Field>
    <Field label={s.name}>
      <TextField id="nodes-name" label={s.nameLabel} value={name()} placeholder={s.nodesName} onChange={name.set} />
    </Field>
  </FormDialog>;
}

function EditDialog(props: { ui: SubscriptionsUi }) {
  const ui = props.ui;
  const name = signal("");
  const url = signal("");
  const original = signal("");
  const nameError = signal("");
  const urlError = signal("");
  const target = () => ui.editDialog();
  const source = () => { const value = target(); return value?.kind === "source" ? subscriptionStore.listSubscriptions().find(row => row.id === value.id) ?? null : null; };
  const plan = () => {
    const value = target();
    if (value?.kind !== "plan") return null;
    return accountStore.listAccounts().find(account => account.provider.host === value.host)?.subscriptions.find(item => item.id === value.id) ?? null;
  };
  effect(() => {
    if (!target()) return;
    untracked(() => batch(() => {
      name.set(source() ? sourceName(source()!) : plan() ? planName(plan()!) : "");
      url.set(source()?.url ?? ""); original.set(url());
      nameError.set(""); urlError.set("");
    }));
    const value = untracked(target);
    if (value?.kind === "source" && untracked(source)?.kind === "link") void subscriptionStore.link(value.id).then(link => {
      if (ui.editDialog() !== value) return;
      if (url() === original()) url.set(link);
      original.set(link);
    });
  });
  async function submit() {
    const value = target();
    if (!value) return;
    nameError.set(""); urlError.set("");
    if (!name().trim()) { nameError.set(s.required); return; }
    try {
      if (value.kind === "source") await subscriptionStore.edit(value.id, name().trim(), source()?.kind === "link" && url().trim() !== original() ? url().trim() : undefined);
      else accountStore.editSource(value.host, value.id, { localName: name().trim() });
      ui.editDialog.set(null);
    } catch (failure) {
      if ((failure as Error).message === "required") nameError.set(s.required); else urlError.set(s.invalid);
    }
  }
  return <FormDialog id="edit-dialog" title={s.editTitle} open={!!target()} onClose={() => ui.editDialog.set(null)} cancel={s.cancel}
    width={widths.short} submit={{ label: s.save, onPress: submit }}>
    <Field label={s.nameLabel} error={nameError()}>
      <TextField id="edit-name" label={s.nameLabel} value={name()} invalid={!!nameError()} onChange={value => { name.set(value); nameError.set(""); }} onSubmit={submit} />
    </Field>
    <If when={source()?.kind === "link"}>
      <Field label={s.address} error={urlError()}>
        <TextField id="edit-url" label={s.address} value={url()} invalid={!!urlError()} onChange={value => { url.set(value); urlError.set(""); }} onSubmit={() => void submit()} />
      </Field>
    </If>
  </FormDialog>;
}

function OverrideDialog(props: { ui: SubscriptionsUi }) {
  const ui = props.ui;
  const text = signal("");
  const tried = signal(false);
  effect(() => {
    const request = ui.overrideDialog();
    if (request) untracked(() => batch(() => { text.set(overrideStore.read(request.scope)); tried.set(false); }));
  });
  const problem = () => tried() ? check(text()) : null;
  function submit() {
    const request = ui.overrideDialog();
    if (!request) return;
    tried.set(true);
    if (check(text()) || !overrideStore.write(request.scope, text())) return;
    ui.overrideDialog.set(null);
  }
  const title = () => ui.overrideDialog()?.scope === GLOBAL ? s.globalTitle : s.overrideTitle(ui.overrideDialog()?.name ?? "");
  return <FormDialog id="override-dialog" title={title()} open={!!ui.overrideDialog()} onClose={() => ui.overrideDialog.set(null)} cancel={s.cancel}
    width={widths.code} submit={{ label: s.save, onPress: submit }}>
    <CodeField id="override-text" label={title()} value={text()} height={os === "macos" ? 262 : 268} placeholder="# prepend-rules:"
      error={problem() ? { line: problem()!.line, message: s.overrideError(problem()!.line, problem()!.reason) } : null} onChange={text.set} />
    <Label size="small" tone={problem() ? "destructive" : "muted"}>{problem() ? s.overrideError(problem()!.line, problem()!.reason) : s.overrideHelp}</Label>
  </FormDialog>;
}

function FileDialog(props: { ui: SubscriptionsUi }) {
  const ui = props.ui;
  const name = signal("");
  const busy = signal(false);
  const error = signal("");
  effect(() => {
    const request = ui.fileDialog();
    if (request) untracked(() => batch(() => { name.set(fileStem(request.name)); error.set(request.text.trim() ? "" : s.unsupported); busy.set(false); }));
  });
  async function submit() {
    const request = ui.fileDialog();
    if (!request?.text.trim() || busy()) return;
    busy.set(true);
    try {
      await subscriptionStore.importFileText(request.name, request.text, name());
      ui.fileDialog.set(null);
      ui.feedback.show({ message: s.saved });
    } catch (failure) { error.set(failure instanceof BusinessError ? failure.message : s.unsupported); }
    finally { busy.set(false); }
  }
  return <FormDialog id="file-dialog" title={s.fileTitle} open={!!ui.fileDialog()} onClose={() => ui.fileDialog.set(null)} cancel={s.cancel} busy={busy()}
    width={widths.short} submit={{ label: busy() ? s.importing : s.importAction, onPress: () => void submit(), disabled: !ui.fileDialog()?.text.trim() }}>
    <Label tone="muted" selectable>{ui.fileDialog()?.path ?? ""}</Label>
    <Field label={s.nameLabel} error={error()} help={ui.fileDialog()?.nodes ? s.found(ui.fileDialog()!.nodes) : s.configuration}>
      <TextField id="file-name" label={s.nameLabel} value={name()} onChange={name.set} onSubmit={() => void submit()} />
    </Field>
  </FormDialog>;
}
