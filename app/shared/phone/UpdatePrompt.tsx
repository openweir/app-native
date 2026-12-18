import { platform, Scroll, Text, token, View } from "nsh";
import { Mark } from "../../ui/Controls";
import { ConfirmSheet, glyphs, UsageBar } from "../../ui/Mobile";
import { appUpdate } from "../state/appUpdate";
import { say } from "../strings/feedback";
import { noteTitle } from "../strings/settings";
import { updateWords as w } from "../strings/update";

const android = platform.os === "android";

/** The new version's notes: each section's title, then its items with a dot before each. */
function Notes() {
  const notes = () => appUpdate.offer()?.notes ?? [];
  return <View class={android ? "px-4" : "rounded-[18px] bg-field px-4 py-3"} style={{ maxHeight: android ? 220 : 260 }}>
    <Text class={android ? "text-foreground text-[14px] font-medium mb-1" : "text-foreground text-[15px] font-semibold mb-1.5"}>{w.whatsNew}</Text>
    <Scroll class="shrink">
      <If when={notes().length} else={<Text class="text-muted-foreground text-[14px]">{w.noNotes}</Text>}>
        <View class="gap-2.5 pb-1">
          <Each of={notes()}>{section =>
            <View class="gap-1">
              <If when={section().title}>
                <Text class="text-muted-foreground text-[13px] font-medium">{say(noteTitle(section().title))}</Text>
              </If>
              <Each of={section().items}>{item =>
                <View class="flex-row gap-2.5 items-start">
                  <View class="rounded-full bg-primary" style={{ width: 5, height: 5, marginTop: 8 }} />
                  <Text class="flex-1 text-foreground text-[14px] leading-5">{item()}</Text>
                </View>
              }</Each>
            </View>
          }</Each>
        </View>
      </If>
    </Scroll>
  </View>;
}

/** Where the download or install has got to, under the notes. */
function Status() {
  const phase = () => appUpdate.phase();
  const done = () => { const now = phase(); return now.kind === "downloading" ? now.done : null; };
  const line = () => {
    const now = phase();
    if (now.kind === "downloading") return now.done == null ? w.downloadingStart : w.downloading(Math.round(now.done * 100));
    if (now.kind === "ready") return w.ready;
    if (now.kind === "installing") return android ? w.confirmInstall : w.installing;
    if (now.kind === "permission") return w.permission;
    if (now.kind === "failed") return w.failed;
    return "";
  };
  return <If when={line()}>
    <View class={android ? "px-4 gap-2" : "gap-2 px-1"}>
      <If when={phase().kind === "downloading"}><UsageBar value={(done() ?? 0) * 100} label={line()} /></If>
      <Text accessibilityLiveRegion="polite" class="text-[13px]" style={{ color: token(phase().kind === "failed" ? "destructive" : "muted-foreground") }}>{line()}</Text>
    </View>
  </If>;
}

/** The new-version prompt: iOS opens the App Store, Android downloads the update and hands it to
 * the system installer. */
export function UpdatePrompt() {
  const offer = () => appUpdate.offer();
  const phase = () => appUpdate.phase().kind;
  const confirm = () => offer()?.way === "store" ? w.store : phase() === "failed" || phase() === "permission" ? w.retry : w.androidInstall;
  return <If when={offer()}>
    <ConfirmSheet open={appUpdate.shown()} title={w.title} message={w.intro(offer()!.version, offer()!.current)}
      icon={glyphs.download} art={<View class="rounded-[16px] overflow-hidden"><Mark size={64} tile /></View>}
      cancel={phase() === "downloading" ? w.cancel : w.later} confirm={confirm()} busy={phase() === "downloading"}
      onClose={() => appUpdate.later()} onConfirm={() => void appUpdate.install()}
      neutral={phase() === "idle" ? { label: w.skip, onPress: () => void appUpdate.skip() } : undefined}>
      <View class="gap-3"><Notes /><Status /></View>
    </ConfirmSheet>
  </If>;
}
