import { signal } from "nsh";
import { FieldRow, IconButton, os, Row, Section, SelectRow, SwitchRow, TextField, type Option } from "../../../ui/Desktop";
import { Expander, NumberRow } from "../../../ui/DesktopForm";
import { dnsStore } from "../../state/dns";
import { latencyStore } from "../../state/latency";
import { goFingerprint, ipStacks, tunnelStore } from "../../state/tunnel";
import { say } from "../../strings/feedback";
import { ipStackStrings } from "../../strings/settings";
import type { DesktopApp } from "../app";
import { NetworkSections } from "./networks";
import { card } from "./shared";
import { t } from "./strings";

type Stack = "config" | "system" | "mixed";

export function SecretRow(props: { title: string; value: string; onChange: (value: string) => void; placeholder?: string; show: string; hide: string; icon?: Parameters<typeof Row>[0]["icon"]; mono?: boolean }) {
  const shown = signal(false);
  return <Row title={props.title} icon={props.icon} fill>
    <TextField label={props.title} value={props.value} onChange={props.onChange} placeholder={props.placeholder} masked={!shown()} mono={props.mono} inline />
    <IconButton label={shown() ? props.hide : props.show} icon={shown() ? "eyeOff" : "eye"} selected={shown()} onPress={() => shown.update(value => !value)} />
  </Row>;
}

export function Connection(props: { app: DesktopApp }) {
  const s = props.app.settings;
  const nav = props.app.navs[5];
  const prefs = () => s.prefs();
  const stacks = (): Option<Stack>[] => [{ value: "config", label: t.config }, { value: "system", label: "System" }, { value: "mixed", label: "Mixed" }];
  const proxy = () => tunnelStore.value().proxy;
  const front = () => proxy().front;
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
    <SwitchRow id="settings-lan" title={t.lan} icon={card("network")} checked={prefs().lan} onChange={on => s.save({ lan: on })} />
    <If when={prefs().lan}>
      <FieldRow title={t.user} value={proxy().user} placeholder={t.optional} onChange={user => tunnelStore.setProxy({ user: user.trim() })} />
      <SecretRow title={t.password} value={proxy().password} placeholder={t.optional} show={t.showPassword} hide={t.hidePassword} onChange={password => tunnelStore.setProxy({ password })} />
    </If>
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
