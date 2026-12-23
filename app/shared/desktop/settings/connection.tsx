import { signal } from "nsh";
import { ActionRow, FieldRow, IconButton, os, Row, Section, SelectRow, SwitchRow, TextField, type Option } from "../../../ui/Desktop";
import { Expander, NumberRow } from "../../../ui/DesktopForm";
import { dnsStore } from "../../state/dns";
import { latencyStore } from "../../state/latency";
import { createDraft } from "../../state/draft";
import { goFingerprint, ipStacks, loginFrom, loginProblem, tunnelStore, validLogin } from "../../state/tunnel";
import { say } from "../../strings/feedback";
import { ipStackStrings, loginStrings } from "../../strings/settings";
import type { DesktopApp } from "../app";
import { NetworkSections } from "./networks";
import { card } from "./shared";
import { t } from "./strings";

type Stack = "config" | "system" | "mixed";

export function SecretRow(props: { title: string; value: string; onChange: (value: string) => void; placeholder?: string; show: string; hide: string; icon?: Parameters<typeof Row>[0]["icon"]; mono?: boolean; onCommit?: () => void; error?: string }) {
  const shown = signal(false);
  return <Row title={props.title} subtitle={props.error} subtitleTone={props.error ? "destructive" : undefined} icon={props.icon} fill>
    <TextField label={props.title} value={props.value} onChange={props.onChange} onSubmit={props.onCommit} onBlur={props.onCommit} placeholder={props.placeholder}
      masked={!shown()} mono={props.mono} inline />
    <IconButton label={shown() ? props.hide : props.show} icon={shown() ? "eyeOff" : "eye"} selected={shown()} onPress={() => shown.update(value => !value)} />
  </Row>;
}

/** The login of the local proxy when it is open to the network; saved when a field is left. */
function ShareLogin() {
  const proxy = () => tunnelStore.value().proxy;
  const field = (name: "user" | "password") => {
    const draft = createDraft(() => proxy()[name], text => loginFrom(name, text), text => tunnelStore.setProxy({ [name]: text }));
    return {
      ...draft,
      error() {
        if (draft.refused() || !validLogin(name, proxy()[name])) return say(loginStrings.invalid);
        return !proxy()[name] && !tunnelStore.unreadable() && loginProblem(proxy()) === "incomplete" ? say(loginStrings.incomplete) : undefined;
      },
    };
  };
  const user = field("user");
  const password = field("password");
  return <>
    <FieldRow id="settings-lan-user" title={t.user} value={user.value()} placeholder={t.optional} onChange={user.change} onSubmit={user.commit} onBlur={user.commit} error={user.error()} />
    <SecretRow title={t.password} value={password.value()} placeholder={t.optional} show={t.showPassword} hide={t.hidePassword} onChange={password.change}
      onCommit={password.commit} error={password.error()} />
    <If when={tunnelStore.unreadable()}>
      <ActionRow id="settings-lan-forget" title={say(loginStrings.unreadable)} label={say(loginStrings.forget)} onPress={() => void tunnelStore.forgetPassword()} />
    </If>
  </>;
}

export function Connection(props: { app: DesktopApp }) {
  const s = props.app.settings;
  const nav = props.app.navs[5];
  const prefs = () => s.prefs();
  const stacks = (): Option<Stack>[] => [{ value: "config", label: t.config }, { value: "system", label: "System" }, { value: "mixed", label: "Mixed" }];
  const front = () => tunnelStore.value().proxy.front;
  const port = () => s.port() === "" ? null : Number(s.port());

  const tun = () => os === "macos"
    ? <Row title={t.tun} subtitle={t.tunAlways} value={t.enabled} />
    : <SwitchRow id="settings-tun" title={t.tun} checked={prefs().tun} onChange={on => s.save({ tun: on })} />;
  const systemProxy = () => <SwitchRow id="settings-system-proxy" title={t.proxy} checked={prefs().proxy} onChange={on => s.save({ proxy: on })} />;
  const stack = () => <SelectRow title={t.stack} options={stacks()} value={prefs().stack} onChange={value => s.save({ stack: value })} />;
  const ipv6 = () => <SelectRow id="settings-ip-stack" title="IPv6" value={tunnelStore.value().ipStack}
    options={ipStacks.map(value => ({ value, label: say(ipStackStrings[value].label) }))} onChange={ipStack => tunnelStore.set({ ipStack })} />;
  const mixedPort = () => <NumberRow id="settings-port" title={t.port} icon={card("server")} value={port()} min={1} max={65535}
    onChange={value => s.port.set(value === null ? "" : String(value))} onCommit={s.savePort} error={s.invalid() ? t.portInvalid : undefined} />;
  const lan = () => <>
    <SwitchRow id="settings-lan" title={t.lan} subtitle={tunnelStore.refusal("share")} subtitleTone="destructive" icon={card("network")} checked={prefs().lan}
      onChange={on => { tunnelStore.forgetRefusal(); s.save({ lan: on }); }} />
    <If when={prefs().lan}><ShareLogin /></If>
  </>;

  return <>
    {os === "macos" ? <Section title={t.takeover}>
      {tun()}
      {stack()}
      <SwitchRow title={t.networks} checked={prefs().networks} onChange={on => s.save({ networks: on })} />
      {ipv6()}
      {mixedPort()}
      {lan()}
    </Section> : os === "windows" ? <Section title={t.connectionGroup}>
      <Expander title={t.takeover} icon="shield" defaultOpen>
        {tun()}
        {systemProxy()}
        {stack()}
        {ipv6()}
      </Expander>
      {mixedPort()}
      {lan()}
    </Section> : <>
      <Section title={t.takeover}>
        {tun()}
        {systemProxy()}
        {stack()}
        {ipv6()}
      </Section>
      <Section title={t.ports}>
        {mixedPort()}
        {lan()}
      </Section>
    </>}

    <Section title={t.proxyGroup}>
      <Row id="settings-latency" title={t.latency} icon={card("gauge")} value={t.methods[latencyStore.value().method]} chevron onPress={() => nav.push("latency")} />
      <Row id="settings-front" title={t.front} icon={card("chain")} value={front().enabled && front().server ? `${front().server}:${front().port}` : t.off}
        chevron onPress={() => nav.push("front")} />
    </Section>

    <Section title={t.protocols}>
      <Row id="settings-dns" title="DNS" icon={card("globe")} value={t.modes[dnsStore.value().mode]} chevron onPress={() => nav.push("dns")} />
      <Row id="settings-tcp" title="TCP" icon={card("arrows")} value={t.fingerprints[goFingerprint(tunnelStore.value().tcp.fingerprint) || "none"]} chevron onPress={() => nav.push("tcp")} />
      <Row id="settings-udp" title="UDP" icon={card("zap")} value={tunnelStore.value().udp.forward ? t.on : t.off} chevron onPress={() => nav.push("udp")} />
    </Section>

    <NetworkSections app={props.app} />
  </>;
}
