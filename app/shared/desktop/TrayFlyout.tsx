import { cleanup, signal, Text, token, View } from "nsh";
import { Window } from "nsh/desktop";
import { Mark, Status } from "../../ui/Controls";
import { Button, IconButton, Label, Segmented } from "../../ui/Desktop";
import { windows as skin } from "../../ui/skins/windows";
import type { Mode } from "../state";
import { zh } from "../zh";
import type { DesktopApp } from "./app";
import { shell } from "./strings";
import { nodeLabel } from "../home/label";
import { idleRate, longRate } from "../traffic";

const size = { width: 320, height: 226 };
export const flyoutOpen = signal(false);

export function openTrayFlyout(app: DesktopApp, at: { origin: { x: number; y: number }; size: { width: number; height: number } } | null, show: () => void) {
  const x = at ? Math.round(at.origin.x + at.size.width / 2 - size.width / 2) : undefined;
  const y = at ? Math.round(at.origin.y - size.height - 12) : undefined;
  Window.open(() => <Flyout app={app} show={show} />, {
    id: "tray-flyout", kind: "popup", frame: "none", backdrop: "popover", closeOnBlur: true, closeOnEscape: true, taskbar: false, resizable: false,
    level: "floating", defaultSize: size, defaultPosition: x !== undefined && y !== undefined ? { x, y } : "center",
  });
}

function Flyout(props: { app: DesktopApp; show: () => void }) {
  const home = props.app.home;
  const phase = () => home.phase();
  const on = () => phase() === "on";
  const busy = () => phase() === "connecting" || phase() === "disconnecting";
  const tone = () => token(on() ? "success" : busy() ? "info" : "destructive").slice(0, 7);
  const rates = () => home.traffic().bytesPerSecond;
  const detail = () => home.mode() === "smart" ? shell.byRules : home.mode() === "direct" ? shell.direct : [home.node().region.name, nodeLabel(home.node().name)].filter(Boolean).join(" · ");
  const open = () => { Window.get("tray-flyout")?.close(); props.show(); };
  flyoutOpen.set(true);
  cleanup(() => flyoutOpen.set(false));
  return <View class="flex-1 bg-card/80 p-4 gap-3">
    <View class="flex-row items-center gap-2">
      <Mark size={18} tile />
      <Text class="flex-1 text-foreground" style={{ fontSize: 12 }}>{zh.brand}</Text>
      <Label size="small" tone={on() ? "success" : "muted"}>{zh.title[phase()]}</Label>
    </View>
    <View class="flex-row items-center gap-2">
      <View class="flex-1 gap-0.5">
        <Status label={on() && home.mode() === "direct" ? zh.modes.direct : zh.title[phase()]} tone={tone()} skin={skin} busy={busy()} protected={on()} failed={phase() === "failed"} />
        <Label size="small" tone="muted" lines={1}>{on() || phase() === "connecting" ? detail() : zh.unprotected}</Label>
      </View>
      <If when={on()}>
        <View class="items-end gap-0.5">
          <Label size="small" tone={idleRate(rates().up) ? "muted" : "warning"} class="tabular-nums">{`↑ ${longRate(rates().up)}`}</Label>
          <Label size="small" tone={idleRate(rates().down) ? "muted" : "accent"} class="tabular-nums">{`↓ ${longRate(rates().down)}`}</Label>
        </View>
      </If>
    </View>
    <Segmented wide label={zh.mode} options={(Object.keys(zh.modes) as Mode[]).map(mode => ({ value: mode, label: zh.modes[mode] }))}
      value={home.mode()} onChange={mode => home.mode.set(mode)} />
    <View class="flex-row items-center gap-2">
      <View class="flex-1"><Button wide variant={on() ? "stop" : "primary"} icon="power" label={on() ? shell.disconnect : zh.action[phase()]}
        disabled={phase() === "disconnecting"} onPress={home.activate} /></View>
      <IconButton label={shell.showWindow} icon="external" onPress={open} />
      <IconButton label={zh.tabs[5]} icon="gear" onPress={() => { props.app.go(5); open(); }} />
    </View>
  </View>;
}
