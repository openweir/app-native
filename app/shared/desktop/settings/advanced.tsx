import { signal, View, type Signal } from "nsh";
import { ActionRow, Button, Field, FormDialog, Label, MenuButton, Mono, os, RadioList, Row, Section } from "../../../ui/Desktop";
import { updateStore } from "../../state/updates";
import { common, say } from "../../strings/feedback";
import type { DesktopApp } from "../app";
import { card, glyph, rowButton } from "./shared";
import { t } from "./strings";

interface Restoring { source: Signal<"file" | "cloud">; file: Signal<string | null> }
const restorings = new WeakMap<DesktopApp, Restoring>();
export function restoringOf(app: DesktopApp): Restoring {
  let state = restorings.get(app);
  if (!state) {
    state = { source: signal<"file" | "cloud">("file"), file: signal<string | null>(null) };
    restorings.set(app, state);
  }
  return state;
}

export async function startRestore(app: DesktopApp, source: "file" | "cloud", path?: string) {
  const state = restoringOf(app);
  state.source.set(source);
  state.file.set(path ? path.split(/[\\/]/).pop() ?? path : null);
  await app.settings.select(source === "file" ? "fromFile" : "cloud", path);
}

export function RestoreDialog(props: { app: DesktopApp }) {
  const s = props.app.settings;
  const state = restoringOf(props.app);
  const backup = () => s.backups()[s.chosen()];
  const cloud = () => state.source() === "cloud";
  return <FormDialog id="settings-restore" title={cloud() ? t.restoreCloudTitle : t.restoreFileTitle} open={s.backups().length > 0}
    onClose={s.cancelRestore} cancel={say(common.cancel)} busy={s.busy()} width={os === "windows" ? 448 : 460}
    submit={{ label: t.restore, onPress: () => void s.restore() }}>
    <If when={cloud()} else={<View class="gap-1">
      <Mono>{state.file() ?? backup()?.name ?? ""}</Mono>
      <Label size="small" tone="muted">{t.records(backup()?.records.length ?? 0)}</Label>
    </View>}>
      <Field label={t.backups}>
        <RadioList label={t.backups} value={String(s.chosen())} onChange={value => s.chosen.set(Number(value))}
          options={s.backups().map((item, index) => ({ value: String(index), label: item.name, note: t.records(item.records.length) }))} />
      </Field>
    </If>
    <Label size="small" tone="muted">{t.localHas(s.snapshot().local.records.length)}</Label>
    <Field label={t.howRestore}>
      <RadioList label={t.howRestore} value={s.mode()} onChange={s.mode.set}
        options={[{ value: "merge", label: t.merge, note: t.mergeNote }, { value: "replace", label: t.replace, note: t.replaceNote }]} />
    </Field>
  </FormDialog>;
}

export function Advanced(props: { app: DesktopApp }) {
  const s = props.app.settings;
  const nav = props.app.navs[5];
  const snapshot = () => s.snapshot();
  const busy = () => s.busy();
  const cloudLine = () => snapshot().signedIn ? (snapshot().cloud.length ? t.cloudCount(snapshot().cloud.length) : t.noCloud) : t.off;
  const hasCloud = () => snapshot().cloud.length > 0;
  const updates = () => {
    const value = updateStore.value();
    if (!value.subscriptions.auto && !value.rules.auto) return t.off;
    return t.updatesValue(value.subscriptions.auto ? t.every(value.subscriptions.every) : t.off, value.rules.auto ? t.every(value.rules.every) : t.off);
  };

  return <>
    <Section title={t.data}>
      <Row id="settings-updates" title={t.updates} icon={card("refresh")} value={updates()} chevron onPress={() => nav.push("updates")} />
    </Section>

    <Section title={os === "macos" ? t.backup : t.backups} id="settings-backup">
      <ActionRow id="settings-export" title={t.exportFile} icon={glyph("upload")} label={t.exportAction} disabled={busy()}
        onPress={() => void s.backup("file")} />
      <ActionRow id="settings-from-file" title={t.fromFile} icon={glyph("download")} label={t.restoreAction} disabled={busy()}
        onPress={() => void startRestore(props.app, "file")} />
      {os === "macos" ? <If when={snapshot().signedIn} else={
        <Row title="iCloud" subtitle={cloudLine()} icon={glyph("cloud")}>
          <Button id="settings-cloud-on" size={rowButton} label={t.turnOn} describe={`iCloud，${t.turnOn}`}
            disabled={busy()} onPress={() => void s.session(true)} />
        </Row>
      }>
        <Row title="iCloud" subtitle={cloudLine()} icon={card("cloud")}>
          <Button size={rowButton} label={t.backupNow} disabled={busy()} onPress={() => void s.backup("cloud")} />
          <Button size={rowButton} label={t.fromCloud} disabled={busy() || !hasCloud()} onPress={() => void startRestore(props.app, "cloud")} />
          <MenuButton iconOnly id="settings-cloud-more" label={t.more("iCloud")} items={() => [
            { label: t.turnOff, disabled: busy(), onSelect: () => void s.session(false) },
            { label: t.removeCloud, destructive: true, disabled: busy() || !hasCloud(), onSelect: () => void s.remove() },
          ]} />
        </Row>
      </If> : null}
    </Section>

    <Section>
      <Row id="settings-diagnostics" title={t.diagnosticsPage} icon={glyph("bug")} chevron onPress={() => nav.push("diagnostics")} />
      <Row id="settings-reset" title={t.reset} icon={glyph("undo")} chevron onPress={() => nav.push("reset")} />
    </Section>
  </>;
}
