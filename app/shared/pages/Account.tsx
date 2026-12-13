import { cleanup, Scroll, signal, Text, View, windowSize } from "nsh";
import { Button, Progress, Radio, RadioGroup } from "nsh/base";
import { Segments } from "../../ui/Controls";
import { Command, confirmRemoval, Field, Group, platforms, type PageProps } from "../../ui/PageControls";
import { feedback } from "../../ui/skin";
import type { AccountData, Provider } from "../fixtures/account";
import { accountStore, usable } from "../state/account";
import { accountStrings } from "../strings/account";
import { Subscriptions } from "./Subscriptions";

type Step = "overview" | "providers" | "credentials" | "factor" | "choose" | "import";
interface Props extends PageProps { store?: typeof accountStore; onImport?: () => void; startSignIn?: boolean }

export function Account(props: Props) {
  const store = props.store ?? accountStore;
  const skin = platforms[props.platform];
  const strings = accountStrings[props.language ?? "zh"];
  const accounts = store.listAccounts;
  const step = signal<Step>("overview");
  const directory = signal<Provider[]>([]);
  const loading = signal(false);
  const failed = signal(false);
  const manual = signal(false);
  const query = signal("");
  const address = signal("");
  const selected = signal<Provider | null>(null);
  const method = signal<"password" | "emailCode">("password");
  const email = signal("");
  const secret = signal("");
  const shown = signal(false);
  const recovery = signal(false);
  const seconds = signal(0);
  const sent = signal(false);
  const choice = signal<number | null>(null);
  const busy = signal(false);
  const error = signal("");
  let timer: ReturnType<typeof setInterval>;
  let request = 0;
  const matches = () => directory().filter(provider => `${provider.name} ${provider.host}`.toLowerCase().includes(query().toLowerCase().trim()));
  const added = (provider: Provider) => accounts().some(item => item.provider.host === provider.host);
  const pending = () => accounts().find(item => item.provider.host === selected()?.host);
  const title = () => step() === "overview" ? strings.title : step() === "factor" ? strings.two : step() === "choose" ? strings.choose : accounts().length ? strings.add : strings.login;
  function resetCode() {
    clearInterval(timer);
    seconds.set(0);
    sent.set(false);
  }
  cleanup(() => { request++; resetCode(); store.cancelChallenge(); });
  function go(next: Step) {
    error.set("");
    secret.set("");
    shown.set(false);
    recovery.set(false);
    if (next !== "credentials") resetCode();
    step.set(next);
  }
  async function load() {
    const id = ++request;
    loading.set(true);
    failed.set(false);
    try {
      const items = await store.listProviders();
      if (id === request) directory.set(items);
    } catch {
      if (id === request) { failed.set(true); manual.set(true); }
    } finally { if (id === request) loading.set(false); }
  }
  function start() {
    store.cancelChallenge();
    query.set("");
    address.set("");
    manual.set(false);
    email.set("");
    go("providers");
    selected.set(null);
    load();
  }
  if (!accounts().length || props.startSignIn) start();
  function cancel() {
    store.cancelChallenge();
    if (accounts().length) go("overview");
    else start();
  }
  async function run(action: () => Promise<void>) {
    if (busy()) return;
    busy.set(true);
    error.set("");
    try { await action(); }
    catch (reason) {
      const key = reason instanceof Error ? reason.message : "";
      switch (key) {
        case "added": case "invalid": case "badPassword": case "badCode": case "badRecovery": case "badEmail": case "sendFailed": case "openFailed":
          error.set(strings[key]); break;
        default: error.set(strings.failed);
      }
    } finally { busy.set(false); }
  }
  function verify(host: string) {
    run(async () => {
      selected.set(await store.verifyProvider(host));
      method.set("password");
      go("credentials");
    });
  }
  function send() {
    run(async () => {
      const cooldown = await store.sendCode(selected()!, email().trim());
      sent.set(true);
      seconds.set(cooldown);
      timer = setInterval(() => {
        seconds.update(value => value - 1);
        if (!seconds()) clearInterval(timer);
      }, 1000);
    });
  }
  function submit() {
    run(async () => {
      const result = step() === "factor" ? await store.verifyFactor(secret().trim(), recovery())
        : await store.signIn(selected()!, email().trim(), method(), secret());
      choice.set(result?.subscriptions.find(usable)?.id ?? null);
      go(!result ? "factor" : result.current !== null ? "overview" : "choose");
    });
  }
  function open(provider: Provider, section: Parameters<typeof store.openProvider>[1]) {
    run(() => store.openProvider(provider, section));
  }
  async function logout(item: AccountData) {
    if (!await confirmRemoval(strings.confirm(item.provider.name), strings.remove(item.email, item.subscriptions.length), strings.cancel, strings.logout)) return;
    store.signOut(item.provider.host);
    if (!accounts().length) start();
  }
  function Empty(props: { host: string }) {
    return <View class="p-4 gap-2 items-center">
      <Text class="text-foreground font-semibold">{strings.empty}</Text>
      <Text class="text-muted-foreground">{strings.emptyHint}</Text>
      <Command skin={skin} label={strings.refresh} disabled={busy()} onPress={() => run(async () => {
        await store.refresh(props.host);
        go("overview");
      })} />
    </View>;
  }
  function Choices(props: { item: AccountData; picking?: boolean }) {
    return <Group skin={skin} title={props.picking ? undefined : `${strings.all} (${props.item.subscriptions.length})`}>
      <If when={!props.item.subscriptions.length}><Empty host={props.item.provider.host} /></If>
      <RadioGroup accessibilityLabel={strings.choose}>
        <Each of={props.item.subscriptions}>{sub => {
          const checked = () => (props.picking ? choice() : props.item.current) === sub().id;
          const label = () => sub().name ?? strings.names[sub().id];
          return <View class="flex-row items-center px-4 py-3 border-b border-border gap-2">
            <View class="flex-1 gap-1">
              <Text class="text-foreground font-medium">{label()}</Text>
              <Text class="text-sm text-muted-foreground">{sub().total ? `${sub().used} / ${sub().total} GB · ` : ""}{sub().expires} {strings.expiry}</Text>
              <Text class={!usable(sub()) ? "text-destructive" : sub().status === "valid" ? "text-success" : "text-warning"}>{strings[sub().status]}</Text>
            </View>
            <If when={usable(sub())}>
              <Radio accessibilityLabel={`${strings.use} ${label()}`} checked={checked()} class={`min-h-9 android:min-h-12 min-w-12 items-center justify-center rounded-lg ${feedback}`}
                onChange={() => props.picking ? choice.set(sub().id) : store.choose(props.item.provider.host, sub().id)}>
                <Text class="text-accent-foreground font-medium">{props.picking ? checked() ? "◉" : "○" : checked() ? strings.active : strings.use}</Text>
              </Radio>
            </If>
          </View>;
        }}</Each>
      </RadioGroup>
    </Group>;
  }
  function Overview(props: { item: AccountData }) {
    const current = () => props.item.subscriptions.find(item => item.id === props.item.current && usable(item));
    const wide = () => !skin.mobile && !skin.glass && windowSize().width >= 1100;
    return <View class="gap-4">
      <View class="gap-1">
        <View class="flex-row items-center">
          <Text class="flex-1 text-xl text-foreground font-semibold">{props.item.provider.name}</Text>
          <If when={props.item.subscriptions.length}>
            <Command skin={skin} label={busy() ? strings.refreshing : strings.refresh} disabled={busy()} onPress={() => run(() => store.refresh(props.item.provider.host))} />
          </If>
        </View>
        <Text class="text-muted-foreground">{props.item.provider.host} · {props.item.email}</Text>
      </View>
      <View class="gap-5" classList={{ "flex-row": wide() }}>
        <View class="gap-4" classList={{ "flex-1": wide() }}>
          <If when={current()}>
            <Group skin={skin} title={strings.current}>
              <View class="gap-3 p-4">
                <Text class="font-semibold text-foreground">{current()!.name ?? strings.names[current()!.id]} · {strings[current()!.status]}</Text>
                <Text class="text-foreground">{strings.usage}　{current()!.used} / {current()!.total} GB</Text>
                <Progress accessibilityLabel={strings.usage} value={current()!.used / current()!.total * 100} trackClass="h-1.5 rounded-full bg-foreground/10" indicatorClass={current()!.status === "high" ? "h-1.5 rounded-full bg-warning" : "h-1.5 rounded-full bg-primary"} />
                <Each of={[[strings.reset, current()!.reset], [strings.expiry, current()!.expires], [strings.devices, `${props.item.online} / ${props.item.limit} ${strings.online}`]]}>{pair =>
                  <View class="flex-row justify-between"><Text class="text-muted-foreground">{pair()[0]}</Text><Text class="text-foreground">{pair()[1]}</Text></View>
                }</Each>
              </View>
            </Group>
          </If>
          <Choices item={props.item} />
        </View>
        <View class="gap-3" classList={{ "flex-1": wide() }}>
          <Group skin={skin} title={strings.security}>
            <Each of={["profile", "passwordSettings", "sessions"] as const}>{section =>
              <Button accessibilityLabel={strings[section()]} class={`flex-row px-4 items-center border-b border-border ${feedback}`} style={{ minHeight: skin.row + 8 }} onPress={() => open(props.item.provider, section())}>
                <Text class="text-foreground flex-1">{strings[section()]}</Text><Text class="text-muted-foreground">↗</Text>
              </Button>
            }</Each>
          </Group>
          <Text class="text-sm text-muted-foreground">{strings.external}</Text>
          <Command skin={skin} danger label={strings.logout} onPress={() => logout(props.item)} />
        </View>
      </View>
    </View>;
  }
  const credentials = () => step() === "credentials";
  const password = () => credentials() && method() === "password";
  const link = () => props.onImport ? props.onImport() : go("import");
  const web = () => credentials() && selected()?.mode === "web";
  const fieldError = () => [strings.badCode, strings.badRecovery, strings.badPassword].includes(error());
  return <View class="flex-1 bg-background">
    <If when={step() === "import"}>
      <Command skin={skin} label={strings.back} onPress={start} />
      <Subscriptions platform={props.platform} language={props.language} accounts={store} startImport />
    </If>
    <If when={step() !== "import"}>
      <View class="flex-row items-center p-4 gap-2">
        <Text role="header" class="flex-1 text-foreground font-semibold" style={{ fontSize: skin.title }}>{title()}</Text>
        <If when={step() === "overview"}><Command skin={skin} label={strings.add} primary onPress={start} /></If>
      </View>
      <Scroll class="flex-1">
        <View class="self-center w-full px-4 pb-6 gap-4" style={{ maxWidth: step() === "overview" && !skin.glass ? 960 : 560 }}>
          <If when={error() && !fieldError() && error() !== strings.badEmail}><Text class="text-destructive" accessibilityLiveRegion="polite">{error()}</Text></If>
          <If when={step() === "overview"}><Each of={accounts()}>{item => <Overview item={item()} />}</Each></If>
          <If when={step() === "providers"}>
            <If when={!accounts().length}><Text class="text-muted-foreground">{strings.intro}</Text></If>
            <Field label={strings.search} value={query()} change={query.set} />
            <If when={loading()}><Text class="text-muted-foreground">{strings.loading}</Text></If>
            <If when={failed()}>
              <Text class="text-warning">{strings.failed}</Text><Command skin={skin} label={strings.retry} onPress={load} />
            </If>
            <If when={!loading() && !failed()}>
              <If when={!matches().length}><Text class="text-muted-foreground">{strings.none}</Text></If>
              <Group skin={skin} title={`${strings.directory} · ${matches().length}`}>
                <Each of={matches()}>{provider => <Button accessibilityLabel={provider().name} disabled={added(provider()) || busy()}
                  class={`flex-row items-center gap-3 px-4 py-3 border-b border-border disabled:opacity-50 ${feedback}`} android={{ ripple: {} }} onPress={() => verify(provider().host)}>
                  <View class="flex-1 gap-1"><Text class="text-foreground font-semibold">{provider().name}</Text><Text class="text-sm text-muted-foreground">{provider().host}</Text></View>
                  <Text class="text-muted-foreground">{added(provider()) ? strings.added : "›"}</Text>
                </Button>}</Each>
              </Group>
            </If>
            <If when={manual()} else={<Command skin={skin} label={strings.manual} onPress={() => manual.set(true)} />}>
              <Field label={strings.address} value={address()} change={address.set} busy={busy()} submit={() => verify(address())} />
              <Command skin={skin} label={strings.validate} primary disabled={busy()} onPress={() => verify(address())} />
            </If>
            <If when={busy()}><Text class="text-info">{strings.verifying}</Text></If>
            <Command skin={skin} label={strings.link} disabled={busy()} onPress={link} />
          </If>
          <If when={credentials() || step() === "factor"}>
            <Text class="text-foreground font-semibold">{selected()!.name} · {credentials() ? selected()!.host : email()}</Text>
            <If when={web()} else={<View class="gap-3 bg-card p-4" style={{ borderRadius: skin.radius }}>
              <If when={credentials()} else={<Text class="text-muted-foreground">{recovery() ? strings.recover : strings.hint}</Text>}>
                <Segments skin={skin} label={strings.login} value={method()} options={{ password: strings.password, emailCode: strings.emailCode }} disabled={busy()}
                  choose={mode => { method.set(mode); secret.set(""); error.set(""); shown.set(false); }} />
                <Field label={strings.email} value={email()} busy={busy()} change={text => { email.set(text); resetCode(); error.set(""); }} error={error() === strings.badEmail ? error() : ""} />
                <If when={!password()}>
                  <Command skin={skin} disabled={busy() || seconds() > 0} label={sent() ? `${strings.resend}${seconds() ? ` (${seconds()})` : ""}` : strings.send} onPress={send} />
                  <If when={sent()}><Text class="text-sm text-muted-foreground">{strings.sent}</Text></If>
                </If>
              </If>
              <Field label={password() ? strings.password : recovery() ? strings.recover : strings.code} masked={password() && !shown()} value={secret()} busy={busy()}
                change={text => { secret.set(text); error.set(""); }} submit={submit} error={fieldError() ? error() : ""} />
              <If when={(skin.fluent || skin.header) && error() === strings.badPassword && store.remainingAttempts() !== null}>
                <Text class="text-sm text-destructive">{strings.attempts(store.remainingAttempts()!)}</Text>
              </If>
              <If when={password()}><View class="flex-row justify-between">
                <Command skin={skin} label={shown() ? strings.hide : strings.show} onPress={() => shown.set(!shown())} />
                <Command skin={skin} label={strings.forgot} disabled={busy()} onPress={() => open(selected()!, "forgot")} />
              </View></If>
              <If when={!credentials()}><Command skin={skin} label={recovery() ? strings.authenticator : strings.recovery} disabled={busy()} onPress={() => { recovery.set(!recovery()); secret.set(""); error.set(""); }} /></If>
              <Command skin={skin} primary label={busy() ? strings.busy : credentials() ? strings.submit : strings.verify} disabled={busy()} onPress={submit} />
            </View>}>
              <Text class="text-muted-foreground">{strings.web}</Text><Command skin={skin} primary label={strings.link} onPress={link} />
            </If>
            <Command skin={skin} label={strings.back} disabled={busy()} onPress={() => credentials() ? start() : go("credentials")} />
          </If>
          <If when={step() === "choose" && pending()}>
            <Text class="text-foreground">{selected()!.name} · {email()}</Text>
            <If when={pending()!.subscriptions.length}><Text class="text-muted-foreground">{strings.chooseHint}</Text></If>
            <Choices item={pending()!} picking />
            <View class="flex-row justify-end gap-2">
              <Command skin={skin} label={strings.later} disabled={busy()} onPress={() => go("overview")} />
              <If when={choice() !== null}><Command skin={skin} label={strings.use} primary onPress={() => { store.choose(selected()!.host, choice()!); go("overview"); }} /></If>
            </View>
          </If>
          <If when={credentials() || step() === "factor" || (step() === "providers" && accounts().length)}>
            <Command skin={skin} label={strings.cancel} disabled={busy()} onPress={cancel} />
          </If>
        </View>
      </Scroll>
    </If>
  </View>;
}
