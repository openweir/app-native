import { effect, signal, untracked, View } from "nsh";
import { ActionRow, Badge, Button, FieldRow, Label, os, Page, Row, Section, SelectRow, SwitchRow } from "../../../ui/Desktop";
import { Banner, BannerText, Checkbox } from "../../../ui/DesktopInputs";
import { confirmAction } from "../../../ui/Feedback";
import { groupName } from "../../fixtures/rules";
import { noWarpUsers, warpCheck, warpCheckable, warpFailed, warpReachable, warpRegistration, warpUsers, warpVia, warpVias } from "../../home/warp";
import { blankNetwork, gateCountries, networkLabels as kindLabels, networkProblems, networkStore, supports, type Network, type NetworkDraft, type NetworkKind,
  type NetworkStatus, type TailscaleOptions, type VpnGate, type Warp, type WarpProtocol } from "../../state/networks";
import { planStore } from "../../state/plans";
import type { DesktopApp } from "../app";
import { networkAction, takeNetworkAction } from "./live";
import { card, crumbs, language, rowButton } from "./shared";
import { networkWords as t } from "./strings";
import { zh as home } from "../../zh";

const kinds = Object.keys(kindLabels) as NetworkKind[];
const tones: Record<NetworkStatus, "ok" | "warn" | "info" | "idle"> = { online: "ok", waiting: "warn", connecting: "info", off: "idle" };
const device = os === "windows" ? "desktop-win" : os === "linux" ? "linux-laptop" : "macbook";

const networkOf = (kind: NetworkKind) => networkStore.networks().find(item => item.kind === kind);
const statusLabel = (network: Network) => network.status === "waiting" && network.kind === "tailscale" ? t.waitingSignIn : t.statuses[network.status];
const exitStatus = (on: boolean) => on ? t.ready : t.exitOff;

export function NetworkSections(props: { app: DesktopApp }) {
  const nav = props.app.navs[5];
  const status = (kind: NetworkKind) => {
    const network = networkOf(kind);
    return network ? statusLabel(network) : t.off;
  };
  const dropped = () => networkStore.dropped().map(item => home.meshDropped(kindLabels[item.kind], item.name)).join(" ");
  effect(() => { if (dropped()) untracked(networkStore.droppedSeen); });
  return <>
    <Section title={t.networks} note={dropped() || undefined}>
      <Each of={kinds.filter(supports.network)}>{kind =>
        <Row id={`settings-network-${kind()}`} title={kindLabels[kind()]} icon={card("waypoints")} value={status(kind())} chevron
          onPress={() => nav.push(`network-${kind()}`)} />
      }</Each>
    </Section>
    <Section title={t.exits}>
      <Row id="settings-exit-warp" title="WARP" icon={card("chain")} value={exitStatus(networkStore.warp().enabled)} chevron onPress={() => nav.push("exit-warp")} />
      <If when={supports.gate()}>
        <Row id="settings-exit-gate" title="VPN Gate" icon={card("chain")} value={exitStatus(networkStore.gate().enabled)} chevron onPress={() => nav.push("exit-gate")} />
      </If>
    </Section>
  </>;
}

export function NetworkPage(props: { app: DesktopApp; kind: NetworkKind }) {
  const id = () => networkOf(props.kind)?.id ?? null;
  return <Each of={[id()]}>{item => <NetworkForm app={props.app} kind={props.kind} id={item()} />}</Each>;
}

type Problem = keyof ReturnType<typeof networkProblems>;
const signature = (draft: NetworkDraft) => JSON.stringify([draft.name, draft.device, draft.login, draft.secret, draft.control, draft.network, draft.peers, draft.via,
  draft.tailscale.exitNode, draft.tailscale.alwaysDerp, draft.tailscale.acceptRoutes, draft.tailscale.lowPower].map(value => typeof value === "string" ? value.trim() : value));

function NetworkForm(props: { app: DesktopApp; kind: NetworkKind; id: string | null }) {
  const network = () => props.id ? networkStore.find(props.id) : undefined;
  const draft = signal<NetworkDraft>(untracked(() => {
    const kept = network();
    return kept ? { ...kept, device: kept.device || device, tailscale: { ...kept.tailscale } } : { ...blankNetwork(props.kind, device), name: kindLabels[props.kind] };
  }));
  const tried = signal(false);
  const problems = () => networkProblems(draft(), name => networkStore.networks().some(item => item.name === name && item.id !== props.id));
  const error = (key: Problem) => {
    const code = tried() ? problems()[key] : undefined;
    return code ? t.problems[code] : undefined;
  };
  const valid = () => Object.keys(problems()).length === 0;
  const set = (patch: Partial<NetworkDraft>) => draft.update(item => ({ ...item, ...patch }));
  const setOption = (patch: Partial<TailscaleOptions>) => draft.update(item => ({ ...item, tailscale: { ...item.tailscale, ...patch } }));
  function commit() {
    const kept = network();
    if (!kept) return;
    tried.set(true);
    if (valid() && signature(kept) !== signature(draft())) networkStore.update(kept.id, draft());
  }
  const apply = (patch: Partial<NetworkDraft>) => { set(patch); commit(); };
  const applyOption = (patch: Partial<TailscaleOptions>) => { setOption(patch); commit(); };
  function join(on: boolean) {
    if (!on) return;
    tried.set(true);
    if (valid()) networkStore.add(draft());
  }
  const statusNote = () => {
    const kept = network();
    if (kept?.status !== "waiting") return undefined;
    return kept.kind === "zerotier" ? t.approvalNote : t.signInNote;
  };
  const act = async (kept: Network) => props.app.settings.feedback.show(await takeNetworkAction(kept));
  async function resetIdentity(kept: Network) {
    if (!await confirmAction(language(props.app), t.resetIdentityTitle, t.resetIdentityNote, t.resetIdentityConfirm)) return;
    networkStore.resetIdentity(kept.id);
    set({ secret: "" });
  }
  async function remove(kept: Network) {
    if (await confirmAction(language(props.app), t.removeNetworkTitle(kept.name), t.removeNetworkNote, t.removeConfirm)) networkStore.remove(kept.id);
  }
  const vias = () => [{ value: "DIRECT", label: t.direct },
    ...planStore.plan().groups.filter(group => group.type === "select").map(group => ({ value: group.name, label: groupName(group.name) }))];
  const field = (key: Problem, id: string, title: string, look: { placeholder?: string; masked?: boolean; mono?: boolean } = {}) =>
    <FieldRow id={id} title={title} placeholder={look.placeholder} masked={look.masked} mono={look.mono} value={draft()[key]} invalid={!!error(key)} error={error(key)}
      onChange={value => draft.update(item => ({ ...item, [key]: value }))} onSubmit={commit} onBlur={commit} />;

  return <Page title={kindLabels[props.kind]} parents={crumbs(props.app)} id={`settings-${props.kind}-page`}>
    <Section note={statusNote()}>
      <If when={network()} else={<SwitchRow id="network-enabled" title={t.enable} checked={false} onChange={join} />}>{kept => <>
        <SwitchRow id="network-enabled" title={t.enable} checked={kept().enabled} onChange={on => networkStore.setEnabled(kept().id, on)} />
        <Row id="network-status" title={t.status}>
          <If when={networkAction(kept()) === "signIn"}>
            <Button id="network-sign-in" size={rowButton} label={t.signIn} onPress={() => void act(kept())} />
          </If>
          <Badge label={statusLabel(kept())} tone={tones[kept().status]} />
        </Row>
        <If when={kept().kind === "zerotier" && kept().address && kept().status !== "off"}>
          <Row id="network-node-id" title={t.nodeId} value={kept().address}>
            <If when={networkAction(kept()) === "copyId"}>
              <Button id="network-copy" size={rowButton} label={t.copy} onPress={() => void act(kept())} />
            </If>
          </Row>
        </If>
        <If when={kept().kind !== "zerotier" && kept().status === "online" && kept().address}>
          <Row id="network-address" title={t.address} value={kept().address} />
        </If>
        <If when={kept().status === "online" && kept().devices}>
          <Row title={t.devices} value={t.devicesValue(kept().devices!)} />
        </If>
      </>}</If>
    </Section>

    <Section>
      {field("name", "network-name", t.name, { placeholder: t.namePlaceholder })}
      {field("device", "network-device", t.device, { placeholder: t.required })}
    </Section>

    <Section>
      <If when={props.kind === "tailscale"}>
        <SelectRow id="network-login" title={t.login} value={draft().login} options={(["browser", "key"] as const).map(login => ({ value: login, label: t.logins[login] }))}
          onChange={login => apply({ login })} />
        <If when={draft().login === "key"}>
          {field("secret", "network-key", t.authKey, { placeholder: "tskey-auth-…", masked: true, mono: true })}
        </If>
        {field("control", "network-control", t.control, { placeholder: "https://headscale.example", mono: true })}
      </If>
      <If when={props.kind === "zerotier"}>
        {field("network", "network-id", t.networkId, { placeholder: "8f2a91c3d04e5b17", mono: true })}
      </If>
      <If when={props.kind === "easytier"}>
        {field("network", "network-net", t.networkName, { placeholder: t.required })}
        {field("secret", "network-secret", t.networkSecret, { placeholder: t.required, masked: true })}
        {field("peers", "network-peers", t.peers, { placeholder: "tcp://public.example.com:11010", mono: true })}
      </If>
      <SelectRow id="network-via" title={t.via} value={draft().via} options={vias()} onChange={via => apply({ via })} />
    </Section>

    <If when={props.kind === "tailscale"}>
      <Section>
        <FieldRow id="network-exit" title={t.exitNode} value={draft().tailscale.exitNode} placeholder={t.optional}
          onChange={exitNode => setOption({ exitNode })} onSubmit={commit} onBlur={commit} />
        <SwitchRow id="network-derp" title={t.derp} checked={draft().tailscale.alwaysDerp} onChange={alwaysDerp => applyOption({ alwaysDerp })} />
        <SwitchRow id="network-subnets" title={t.subnets} checked={draft().tailscale.acceptRoutes} onChange={acceptRoutes => applyOption({ acceptRoutes })} />
      </Section>
    </If>

    <If when={network()}>{kept =>
      <Section>
        <If when={kept().kind === "tailscale"}>
          <ActionRow id="network-reset" title={t.resetIdentity} label={t.resetIdentityAction} onPress={() => void resetIdentity(kept())} />
        </If>
        <ActionRow id="network-remove" title={t.removeNetwork} label={t.removeAction} variant="danger" onPress={() => void remove(kept())} />
      </Section>
    }</If>
  </Page>;
}

const exitVias = () => planStore.plan().groups.filter(group => group.nodes).map(group => ({ value: group.name, label: groupName(group.name) }));
const protocols: WarpProtocol[] = ["masque-h2", "masque-h3", "wireguard"];

export function WarpPage(props: { app: DesktopApp }) {
  const warp = () => networkStore.warp();
  const set = (patch: Partial<Omit<Warp, "registered">>) => networkStore.setWarp({ enabled: warp().enabled, via: warp().via, protocol: warp().protocol, ...patch });
  const account = () => warp().registered;
  const checked = () => warpCheck();
  const open = (name: string) => name === "GLOBAL" ? props.app.go(0) : props.app.go(1, "group", name);
  return <Page title="WARP" parents={crumbs(props.app)} id="settings-warp-page">
    <Section>
      <SwitchRow id="warp-enabled" title={t.enable} checked={warp().enabled} onChange={enabled => set({ enabled })} />
    </Section>
    <Section>
      <SelectRow id="warp-via" title={t.via} value={warpVia().id} options={warpVias().map(({ id, label }) => ({ value: id, label }))} onChange={via => set({ via })} />
      <SelectRow id="warp-protocol" title={t.protocol} value={warp().protocol}
        options={protocols.map(protocol => ({ value: protocol, label: t.warpProtocols[protocol] }))} onChange={protocol => set({ protocol })} />
    </Section>
    <Section>
      <Row id="warp-account" title={t.account} subtitle={warpRegistration() ?? (account() ? t.registered(account()!.date, account()!.device) : t.notRegistered)}>
        <If when={warpReachable() && (account() || warpFailed())}>
          <Button id="warp-register" size={rowButton} label={account() ? t.registerAgain : t.retry} disabled={networkStore.registering()}
            onPress={() => void networkStore.resetWarp()} />
        </If>
        <If when={account()}><Badge label={t.ready} tone="ok" /></If>
      </Row>
      <If when={warp().enabled}>
        <ActionRow id="warp-check" title={t.checkTitle} subtitle={[checked().note, checked().latency === undefined ? "" : `${checked().latency} ms`].filter(Boolean).join(" · ") || undefined}
          label={t.checkAction} disabled={!warpCheckable()} onPress={() => void networkStore.checkWarp()} />
      </If>
    </Section>
    <If when={warp().enabled}>
      <Section title={t.usedBy}>
        <Each of={warpUsers()} key={group => group.name}>{group =>
          <Row id={`warp-used-${group().name}`} title={group().label} chevron onPress={() => open(group().name)} />
        }</Each>
        <If when={!warpUsers().length}><Row title={noWarpUsers()} /></If>
      </Section>
    </If>
  </Page>;
}

export function GatePage(props: { app: DesktopApp }) {
  const gate = () => networkStore.gate();
  const set = (patch: Partial<Omit<VpnGate, "servers">>) => networkStore.setGate({ enabled: gate().enabled, via: gate().via, count: gate().count,
    countries: gate().countries, assign: gate().assign, ...patch });
  const refused = signal(false);
  function choose(country: string, on: boolean) {
    refused.set(!on && gate().countries.length === 1);
    if (refused()) return;
    set({ countries: on ? gateCountries.filter(item => item === country || gate().countries.includes(item)) : gate().countries.filter(item => item !== country) });
  }
  const servers = () => gate().servers;
  return <Page title="VPN Gate" parents={crumbs(props.app)} id="settings-gate-page">
    <Banner tone="warn" title={t.gateWarnTitle}><BannerText>{t.gateWarn}</BannerText></Banner>
    <Section>
      <SwitchRow id="gate-enabled" title={t.enable} checked={gate().enabled} onChange={enabled => set({ enabled })} />
    </Section>
    <Section>
      <SelectRow id="gate-via" title={t.via} value={gate().via} options={exitVias()} onChange={via => set({ via })} />
      <SelectRow id="gate-count" title={t.serverCount} value={String(gate().count)} options={[1, 2, 3, 4, 5].map(n => ({ value: String(n), label: t.servers(n) }))}
        onChange={count => set({ count: Number(count) })} />
      <SelectRow id="gate-assign" title={t.assign} value={gate().assign}
        options={(["site", "rotate"] as const).map(assign => ({ value: assign, label: t.assigns[assign] }))} onChange={assign => set({ assign })} />
    </Section>
    <Section note={refused() ? t.countriesEmpty : undefined}>
      <Row title={t.countries}>
        <View class="flex-row flex-wrap gap-4">
          <Each of={gateCountries}>{country =>
            <Checkbox id={`gate-${country()}`} label={t.countryNames[country()]} checked={gate().countries.includes(country())} onChange={on => choose(country(), on)} />
          }</Each>
        </View>
      </Row>
    </Section>
    <Section title={(gate().assign === "rotate" ? t.serverPool : t.serverList)(servers().length)} list
      actions={<Button id="gate-refresh" size="small" icon="refresh" label={networkStore.refreshing() ? t.refreshing : t.refresh} busy={networkStore.refreshing()}
        onPress={() => void networkStore.refresh(gate().countries, gate().count)} />}>
      <If when={servers().length} else={<Row title={t.noServers} />}>
        <Each of={servers()} key={server => server.name}>{server =>
          <Row title={server().name} subtitle={t.countryNames[server().country]}><Label tone="success" mono>{`${server().latency} ms`}</Label></Row>
        }</Each>
      </If>
    </Section>
  </Page>;
}
