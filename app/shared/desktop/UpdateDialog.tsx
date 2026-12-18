import { Scroll, Text, token, View } from "nsh";
import { Button, FormDialog, Label, os } from "../../ui/Desktop";
import { AppIcon } from "../../ui/DesktopForm";
import { Meter } from "../../ui/DesktopItems";
import { appUpdate } from "../state/appUpdate";
import { say } from "../strings/feedback";
import { noteTitle } from "../strings/settings";
import { updateWords as w } from "../strings/update";

function Notes() {
  const notes = () => appUpdate.offer()?.notes ?? [];
  return <View class={`border border-foreground/10 ${os === "windows" ? "bg-background" : "bg-foreground/5"}`}
    style={{ borderRadius: os === "windows" ? 4 : os === "linux" ? 10 : 8, maxHeight: 240 }}>
    <Scroll class="shrink">
      <View class="gap-3" style={{ padding: 12 }}>
        <If when={notes().length} else={<Label tone="muted">{w.noNotes}</Label>}>
          <Each of={notes()}>{section =>
            <View class="gap-1.5">
              <If when={section().title}><Label weight="bold">{say(noteTitle(section().title))}</Label></If>
              <Each of={section().items}>{item =>
                <View class="flex-row gap-2 items-start">
                  <View class="rounded-full bg-primary" style={{ width: 4, height: 4, marginTop: os === "macos" ? 6 : 8 }} />
                  <Text class="flex-1 text-foreground" style={{ fontSize: os === "macos" ? 13 : 14, lineHeight: os === "macos" ? 17 : 20 }}>{item()}</Text>
                </View>
              }</Each>
            </View>
          }</Each>
        </If>
      </View>
    </Scroll>
  </View>;
}

/** The new-version prompt: macOS downloads and installs in place, then relaunches; Windows and
 * Linux download the update in the browser. */
export function UpdateDialog() {
  const offer = () => appUpdate.offer();
  const phase = () => appUpdate.phase();
  const kind = () => phase().kind;
  const done = () => { const now = phase(); return now.kind === "downloading" ? now.done : null; };
  const status = () => {
    const now = phase();
    if (now.kind === "downloading") return now.done == null ? w.downloadingStart : w.downloading(Math.round(now.done * 100));
    if (now.kind === "ready") return w.ready;
    if (now.kind === "installing") return w.installing;
    if (now.kind === "failed") return w.failed;
    return "";
  };
  const submit = () => ({
    label: kind() === "ready" || kind() === "installing" ? w.relaunch : kind() === "failed" ? w.retry : offer()?.way === "install" ? w.install : w.download,
    disabled: kind() === "downloading" || kind() === "installing",
    onPress: () => void appUpdate.install(),
  });
  return <If when={offer()}>
    <FormDialog id="update-dialog" title={w.title} open={appUpdate.shown()} width={os === "windows" ? 520 : 500}
      onClose={() => appUpdate.later()} cancel={kind() === "downloading" ? w.cancel : os === "macos" ? w.remind : w.later}
      busy={kind() === "installing"} submit={submit()}
      extra={kind() === "idle" ? <Button id="update-skip" label={w.skip} variant={os === "windows" ? undefined : "ghost"} onPress={() => void appUpdate.skip()} /> : undefined}>
      <View class="flex-row gap-4 items-center">
        <AppIcon size={os === "linux" ? 56 : 60} />
        <View class="flex-1 gap-1">
          <Text class="text-foreground font-semibold" style={{ fontSize: os === "windows" ? 15 : 14 }}>{w.intro(offer()!.version, offer()!.current)}</Text>
          <Label size="small" tone="muted">{w.whatsNew}</Label>
        </View>
      </View>
      <Notes />
      <If when={status()}>
        <View class="gap-2">
          <If when={kind() === "downloading"}><Meter value={(done() ?? 0) * 100} label={status()} /></If>
          <Text accessibilityLiveRegion="polite" style={{ fontSize: 12, color: token(kind() === "failed" ? "destructive" : "muted-foreground") }}>{status()}</Text>
        </View>
      </If>
    </FormDialog>
  </If>;
}
