import { Scroll, signal, Text, View } from "nsh";
import { Action, Segments } from "../../ui/Controls";
import { Feedback } from "../../ui/Feedback";
import { Choice, Field, Group, Panel, Row, skins, Toggle, type Platform } from "../../ui/FormControls";
import type { SettingsScenario } from "../fixtures/settings";
import { createSettings } from "../state/settings";

export function Settings(props: { platform: Platform; scenario?: SettingsScenario }) {
  const { platform } = props;
  const skin = skins[platform];
  const state = createSettings(platform, props.scenario);
  const { prefs, save, text, shared, snapshot } = state;
  const tab = signal<"general" | "connection" | "advanced">("general");
  const panel = signal<"licences" | "notes" | "guide" | "apps" | "preview" | null>(null);
  const preview = signal<"on" | "off" | "failed">("on");
  const mode = signal<"smart" | "global" | "direct">("smart");
  const node = signal<"hk" | "tokyo">("tokyo");
  const query = signal("");
  const systemApps = signal(false);
  const apps = () => snapshot().applications.filter(app => (systemApps() || !app.system) && app.name.toLowerCase().includes(query().trim().toLowerCase()));
  const proxied = (name: string) => prefs().routing === "all" || (prefs().routing === "only") === prefs().apps.includes(name);
  const appearanceOptions = () => ({ system: text("system"), light: text("light"), dark: text("dark") });
  const close = () => panel.set(null);
  const cancel = () => state.backups.set([]);
  const provider = skin.glass ? "iCloud" : "Google Drive";
  const service = skin.glass ? "extension" : "service";
  const remove = skin.glass ? "disable" : "uninstall";
  return <View class="flex-1 bg-background gap-3 pt-4">
    <Text class="text-foreground font-semibold px-5" style={{ fontSize: skin.mobile ? 24 : skin.title }}>{text("title")}</Text>
    <If when={!skin.mobile}>
      <View class="self-center w-full max-w-[420px] px-4">
        <Segments skin={skin} label={text("title")} value={tab()} disabled={false} choose={tab.set}
          options={{ general: text("general"), connection: text("connection"), advanced: text("advanced") }} />
      </View>
    </If>
    <If when={state.phase() !== "ready"}>
      <Text class="self-center text-muted-foreground">{shared(state.phase() === "loading" ? "loading" : "failed")}</Text>
      <If when={state.phase() === "error"}><Action label={shared("retry")} onPress={state.load} /></If>
    </If>
    <If when={state.phase() === "ready"}>
      <Scroll class="flex-1" testID="settings-scroll">
        <View class="self-center w-full gap-5 p-4 pb-8" style={{ maxWidth: skin.fluent ? 840 : skin.header ? 640 : 580 }}>
          <If when={skin.mobile || tab() === "general"}>
            <Group skin={skin} title={text(skin.mobile ? "general" : "interface")}>
              <Row label={text("appearance")}>
                <If when={skin.glass || skin.header} else={<Choice label={text("appearance")} options={appearanceOptions()}
                  value={prefs().appearance} change={appearance => save({ appearance })} />}>
                  <View class="w-60"><Segments skin={skin} label={text("appearance")} options={appearanceOptions()}
                    value={prefs().appearance} disabled={false} choose={appearance => save({ appearance })} /></View>
                </If>
              </Row>
              <Row label={text("language")}><Choice label={text("language")} options={{ system: text("system"), zh: "简体中文", en: "English" }}
                value={prefs().language} change={language => save({ language })} /></Row>
            </Group>
            <If when={!skin.mobile}>
              <Group skin={skin} title={text("startup")}>
                <Toggle label={text("login")} checked={prefs().login} change={login => save({ login })} />
                <Toggle label={text("background")} note={text("stay")} checked={prefs().background} change={background => save({ background })} />
              </Group>
            </If>
          </If>
          <If when={skin.mobile || tab() === "connection"}>
            <Group skin={skin} title={text("takeover")}>
              <If when={skin.mobile}>
                <Row label={text("permission")} note={text("granted")} />
                <Row label={text("alwaysOn")}><Action label={text("systemSettings")} onPress={() => state.system("systemSettings")} /></Row>
                <Toggle label={text("boot")} checked={prefs().login} change={login => save({ login })} />
                <Row label={text("apps")} note={text(prefs().routing)}><Action label={text("manage")} onPress={() => panel.set("apps")} /></Row>
              </If>
              <If when={!skin.mobile}>
                <If when={skin.glass} else={<View class="gap-px">
                  <Toggle label={text("tun")} checked={prefs().tun} change={tun => save({ tun })} />
                  <Toggle label={text("proxy")} note={text(!prefs().tun && !prefs().proxy ? "portOnly" : "udp")} checked={prefs().proxy} change={proxy => save({ proxy })} />
                </View>}>
                  <Row label={text("tun")} note={text("always")} />
                  <Toggle label={text("networks")} note={text("next")} checked={prefs().networks} change={networks => save({ networks })} />
                </If>
                <Row label={text("stack")}><Choice label={text("stack")} options={{ config: text("config"), system: "System", mixed: "Mixed" }}
                  value={prefs().stack} change={stack => save({ stack })} /></Row>
                <Row label={text("port")} note={state.invalid() ? text("invalid") : undefined} warning={state.invalid()}>
                  <View class="w-24"><Field label={text("port")} value={state.port()} change={state.port.set} save={state.savePort} /></View>
                </Row>
                <Toggle label={text("lan")} checked={prefs().lan} note={prefs().lan ? text("warning") : undefined} warning change={lan => save({ lan })} />
              </If>
            </Group>
            <Group skin={skin} title={text("latency")}>
              <Row label={text("latency")} note={prefs().latency === "tcp" ? text("http") : undefined}>
                <Choice label={text("latency")} options={{ http: "HTTP", tcp: text("tcp") }} value={prefs().latency} change={latency => save({ latency })} />
              </Row>
              <If when={skin.mobile}><Row label={text("sync")}><Choice label={text("sync")} options={{ six: text("six"), daily: text("daily") }}
                value={prefs().refresh} change={refresh => save({ refresh })} /></Row></If>
            </Group>
          </If>
          <If when={skin.mobile || tab() === "advanced"}>
            <Group skin={skin} title={text("backup")}>
              <Row label={text("file")}><Action label={shared("export")} disabled={state.busy()} onPress={() => state.backup("file")} /></Row>
              <Each of={["fromFile", "legacy"] as const}>{source => <Row label={source() === "legacy" ? ".json" : ".owbak"}>
                <Action label={text(source())} disabled={state.busy()} onPress={() => state.select(source())} />
              </Row>}</Each>
              <If when={snapshot().signedIn} else={<Row label={provider}><Action label={text("signIn")} onPress={() => state.session(true)} /></Row>}>
                <Row label={provider} note={snapshot().cloud[0]?.name ?? text("noBackup")}><Action label={text("create")} disabled={state.busy()} onPress={() => state.backup("cloud")} /></Row>
                <View class="flex-row flex-wrap items-center bg-card px-2">
                  <Action label={text("cloud")} disabled={!snapshot().cloud.length || state.busy()} onPress={() => state.select("cloud")} />
                  <If when={!skin.glass}><Action label={text("signOut")} disabled={state.busy()} onPress={() => state.session(false)} /></If>
                  <Action label={text("remove")} disabled={!snapshot().cloud.length || state.busy()} onPress={state.remove} />
                </View>
              </If>
            </Group>
            <If when={!skin.mobile}>
              <Group skin={skin} title={text(service)}>
                <Row label={text(service)} note={text(snapshot().running ? "running" : "stopped")}>
                  <If when={skin.glass}><Action label={text("guide")} onPress={() => panel.set("guide")} /></If>
                  <If when={!snapshot().running}><Action label={text("enable")} onPress={() => state.service("enable")} /></If>
                  <If when={snapshot().running && !skin.glass}><Action label={text("restart")} onPress={() => state.service("restart")} /></If>
                </Row>
                <If when={snapshot().running && !skin.header}><Row label={text("interrupt")}><Action label={text(remove)} onPress={() => state.service(remove)} /></Row></If>
              </Group>
            </If>
          </If>
          <If when={skin.mobile || tab() === "general"}>
            <Group skin={skin} title={text("integration")}>
              <If when={!skin.mobile}><Toggle label={text(platform)} note={skin.header ? text("portal") : undefined} checked={prefs().tray} change={tray => save({ tray })} /></If>
              <Toggle label={text("notifications")} note={text("notifyHint")} checked={prefs().notifications} change={notifications => save({ notifications })} />
              <Row label={text(platform)}><Action label={text("preview")} onPress={() => panel.set("preview")} /></Row>
            </Group>
            <Group skin={skin} title={text("about")}>
              <Row label={`OpenWeir ${snapshot().version}`} note="GPL-3.0-only">
                <If when={skin.header} else={<Action label={text("update")} disabled={state.busy()} onPress={state.update} />}>
                  <Action label={text("software")} onPress={() => state.system("software")} />
                </If>
              </Row>
              <If when={state.available()}><Row label={text("available")}><Action label={text("install")} onPress={state.install} /></Row></If>
              <If when={snapshot().version === "1.1.0"}><Row label={text("latest")} /></If>
              <If when={!skin.header && !skin.mobile}>
                <Toggle label={text("auto")} checked={prefs().auto} change={auto => save({ auto })} />
                <If when={prefs().auto}><Row label={text("frequency")}><Choice label={text("frequency")} options={{ daily: text("daily"), weekly: text("weekly") }}
                  value={prefs().frequency} change={frequency => save({ frequency })} /></Row></If>
              </If>
              <View class="bg-card self-stretch"><Action label={text("notes")} onPress={() => panel.set("notes")} /></View>
              <Row label={text("licences")} note={text("legal")}><Action label={text("view")} onPress={() => panel.set("licences")} /></Row>
              <Row label={text("diagnostics")} note={text("privacy")}><Action label={text("exportDiagnostics")} onPress={() => state.report("diagnostics")} /></Row>
              <Row label={text("crashes")} note={snapshot().reports ? "crash.zip" : text("noCrash")}>
                <If when={snapshot().reports}><Action label={text("clearCrash")} onPress={state.clearReports} />
                  <Action label={text("exportCrashes")} onPress={() => state.report("crashes")} /></If>
              </Row>
            </Group>
          </If>
        </View>
      </Scroll>
    </If>
    <Feedback skin={skin} state={state.feedback} language={prefs().language} />
    <If when={state.backups().length > 0}>
      <Panel skin={skin} title={text("restore")} close={cancel}>
        <Text class="text-foreground text-lg font-semibold">{text("restore")}</Text>
        <If when={state.backups().length > 1} else={<Text class="text-foreground">{state.backups()[0]?.name}</Text>}>
          <Choice label={text("cloud")} value={String(state.chosen())} options={Object.fromEntries(state.backups().map((item, index) => [String(index), item.name]))}
            change={value => state.chosen.set(Number(value))} />
        </If>
        <Text class="text-muted-foreground">{`${text("records")} · ${state.backups()[state.chosen()]?.records.length}  /  ${text("local")} · ${snapshot().local.records.length}`}</Text>
        <Segments skin={skin} label={text("restore")} options={{ merge: text("merge"), replace: text("replace") }} value={state.mode()} disabled={false} choose={state.mode.set} />
        <Text class="text-foreground text-sm">{text(state.mode() === "merge" ? "mergeHint" : "replaceHint")}</Text>
        <View class="flex-row justify-end"><Action label={shared("cancel")} onPress={cancel} /><Action label={text("restore")} onPress={state.restore} /></View>
      </Panel>
    </If>
    <If when={panel()}>
      <Panel skin={skin} title={text(panel() ?? "about")} close={close}>
        <Text class="text-foreground text-lg font-semibold">{text(panel() ?? "about")}</Text>
        <If when={panel() === "licences"}><Each of={snapshot().licences}>{item => <Text class="text-foreground">{item()}</Text>}</Each></If>
        <If when={panel() === "notes"}><Text class="text-foreground">{text("changes")}</Text></If>
        <If when={panel() === "guide"}><Text class="text-foreground">{text("steps")}</Text>
          <Action label={text("systemSettings")} onPress={() => { close(); void state.system("systemSettings"); }} /></If>
        <If when={panel() === "apps"}>
          <Segments skin={skin} label={text("apps")} options={{ all: text("all"), only: text("only"), exclude: text("exclude") }} value={prefs().routing} disabled={false} choose={routing => save({ routing })} />
          <Field label={text("search")} value={query()} change={query.set} />
          <Text class="text-muted-foreground text-xs">{text("immediate")}</Text>
          <Toggle label={text("showSystem")} checked={systemApps()} change={systemApps.set} />
          <If when={!apps().length}><Text class="text-muted-foreground">{text("noApps")}</Text></If>
          <Each of={apps()}>{app => <Toggle label={app().name} note={text(proxied(app().name) ? "via" : "direct")} checked={prefs().apps.includes(app().name)} change={checked => save({
            routing: prefs().routing === "all" ? "only" : prefs().routing,
            apps: checked ? [...prefs().apps, app().name] : prefs().apps.filter(item => item !== app().name),
          })} />}</Each>
        </If>
        <If when={panel() === "preview"}>
          <If when={!skin.mobile && !prefs().tray}><Text class="text-muted-foreground">{`${text(platform)} · ${text("hidden")}`}</Text></If>
          <If when={skin.header && prefs().background}><Text class="text-muted-foreground">{text("backgroundApps")}</Text></If>
          <Segments skin={skin} label={text(platform)} options={{ on: text("on"), off: text("off"), failed: text("failed") }} value={preview()} disabled={false} choose={preview.set} />
          <Text class="text-foreground font-semibold">{`OpenWeir · ${text(preview())} · ${text(node())}`}</Text>
          <If when={preview() === "on"}><Text class="text-muted-foreground">48 ms · 01:24:08 · ↓ 12.4 MB/s · ↑ 860 KB/s</Text></If>
          <If when={preview() === "failed"}><Text class="text-muted-foreground">{text(prefs().notifications ? "notifications" : "muted")}</Text><Text class="text-destructive">{text("error")}</Text>
            <Action label={text("switch")} onPress={() => { node.set("hk"); preview.set("on"); }} /></If>
          <Segments skin={skin} label={text("mode")} options={{ smart: text("smart"), global: text("global"), direct: text("direct") }} value={mode()} disabled={false} choose={mode.set} />
          <Action label={preview() === "failed" ? shared("retry") : text(preview() === "on" ? "disconnect" : "connect")} onPress={() => preview.set(preview() === "on" ? "off" : "on")} />
          <If when={!skin.mobile}><Text class="text-muted-foreground">{`${text("open")}     ${text("quit")}`}</Text></If>
        </If>
        <Action label={shared("done")} onPress={close} />
      </Panel>
    </If>
  </View>;
}
