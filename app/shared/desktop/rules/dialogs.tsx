import { batch, effect, signal, untracked, View } from "nsh";
import { Radio, RadioGroup } from "nsh/base";
import { ColorTile } from "../../../ui/Tile";
import { freeIcon, iconName, planIconIds, planIcons } from "../../ruleLook";
import { Badge, Button, Field, FormDialog, Label, Row, Section, Segmented, Select, SelectRow, SwitchRow, TextField, os } from "../../../ui/Desktop";
import { Banner, BannerText, Checkbox, CheckList } from "../../../ui/DesktopInputs";
import { confirmAction } from "../../../ui/Feedback";
import { groupName, ruleName, templateRules } from "../../fixtures/rules";
import { blankSource, copyName } from "../../state/planSources";
import { outbounds, type Rule } from "../../state/plans";
import { language } from "../../strings/feedback";
import { ruleFault } from "../../ruleMatch";
import { blankNetwork, exitTargets, gateCountries, networkProblems, networkStore, type Network, type NetworkDraft, type NetworkKind, type WarpProtocol } from "../../state/networks";
import type { DesktopGroup, RulesPage } from "./state";
import { t } from "./strings";

function useDraft<R, D>(request: () => R | null, make: (request: R) => D) {
  const last = signal<R | null>(untracked(request));
  const draft = signal<D | null>(null);
  const tried = signal(false);
  effect(() => {
    const next = request();
    if (next) untracked(() => { last.set(next); draft.set(make(next)); tried.set(false); });
  });
  return { last: () => last(), draft: () => draft()!, set: (patch: Partial<D>) => draft.update(old => ({ ...old!, ...patch })), tried, open: () => !!request() };
}

export { exitTargets };
export function targetName(target: string) {
  if (target === exitTargets.warp) return t.warp;
  if (target === exitTargets.gate) return t.gate;
  return groupName(target);
}

const problemText = { empty: t.valueEmpty, comma: t.valueComma, domain: t.valueDomain, cidr: t.valueCidr, country: t.valueCountry, port: t.valuePort };
export const ruleProblem = (rule: Rule) => { const code = ruleFault(rule); return code ? problemText[code] : ""; };

const testUrl = "https://www.gstatic.com/generate_204";
const tested = (type: string) => type !== "select";

export function GroupDialog(props: { page: RulesPage }) {
  const page = props.page;
  const store = page.store;
  const existing = () => { const name = form.last()?.name; return name ? (store.plan().groups.find(group => group.name === name) as DesktopGroup | undefined) ?? null : null; };
  const form = useDraft(() => page.group(), request => {
    const group = request.name ? store.plan().groups.find(item => item.name === request.name) as DesktopGroup | undefined : undefined;
    return group ? { ...group, name: groupName(group.name), options: [...group.options], url: group.url ?? testUrl, interval: group.interval ?? 300 }
      : { name: "", key: "", type: "select", options: [store.plan().groups[0]?.name ?? "DIRECT", "DIRECT"], nodes: true, url: testUrl, interval: 300 } as DesktopGroup;
  });
  const uses = () => existing() ? store.uses(existing()!.name) : 0;
  const nameProblem = () => {
    const name = form.draft().name.trim();
    if (!name) return t.groupNameEmpty;
    if (existing() && name === groupName(existing()!.name)) return "";
    if (store.plan().groups.some(group => group.name !== existing()?.name && (group.name === name || groupName(group.name) === name))) return t.groupNameTaken;
    return "";
  };
  const membersProblem = () => form.draft().options.length || form.draft().nodes ? "" : t.membersEmpty;
  const urlProblem = () => !tested(form.draft().type) || /^https?:\/\/[^\s/]+/.test(form.draft().url ?? "") ? "" : t.urlInvalid;
  const shownProblem = (problem: () => string) => form.tried() ? problem() || undefined : undefined;
  const candidates = () => [...store.plan().groups.map(group => group.name).filter(name => name !== existing()?.name), ...outbounds];
  const close = () => page.group.set(null);
  function save() {
    form.tried.set(true);
    if (nameProblem() || membersProblem() || urlProblem()) return;
    const draft = form.draft();
    const typed = draft.name.trim();
    const name = existing() && typed === groupName(existing()!.name) ? existing()!.name : typed;
    const group: DesktopGroup = { ...draft, name, key: existing()?.key ?? name };
    if (!tested(group.type)) { delete group.url; delete group.interval; }
    const old = existing()?.name;
    if (old) batch(() => {
      store.updateGroup(old, group);
      if (page.groupShown() === old) page.groupShown.set(name);
    });
    else store.addGroup(group);
    close();
  }
  function remove() {
    const name = existing()?.name;
    close();
    if (name) page.deleteGroup(name);
  }
  const toggle = (id: string) => form.set({ options: form.draft().options.includes(id) ? form.draft().options.filter(item => item !== id) : [...form.draft().options, id] });
  return <FormDialog id="group-dialog" title={existing() ? t.editGroup : t.addGroup} open={form.open()} onClose={close} cancel={t.cancel} width={os === "windows" ? 480 : 520}
    submit={{ label: existing() ? t.save : t.add, onPress: save }}
    extra={<If when={existing()}><Button id="delete-group" label={t.deleteGroup} variant={os === "windows" ? "secondary" : "danger"} disabled={uses() > 0} onPress={remove} /></If>}>
    <If when={form.draft()}>
      <Field label={t.name} error={shownProblem(nameProblem)}>
        <TextField id="group-name" label={t.name} value={form.draft().name} invalid={!!shownProblem(nameProblem)} placeholder={t.addGroup} onChange={name => form.set({ name })} />
      </Field>
      <Field label={t.groupKind} help={t.groupKindNotes[form.draft().type]}>
        <Select id="group-kind" label={t.groupKind} value={form.draft().type} options={Object.keys(t.groupKinds).map(kind => ({ value: kind, label: t.groupKinds[kind] }))}
          onChange={type => form.set({ type })} />
      </Field>
      <Field label={t.groupMembers} error={shownProblem(membersProblem)}
        help={form.draft().options.length ? t.chosen(t.list(form.draft().options.map(groupName))) : t.noneChosen}>
        <CheckList label={t.groupMembers} options={candidates().map(id => ({ value: id, label: groupName(id) }))} chosen={form.draft().options} toggle={toggle} />
      </Field>
      <Checkbox id="group-nodes" label={t.allNodes} note={t.allNodesNote} checked={form.draft().nodes} onChange={nodes => form.set({ nodes })} />
      <If when={tested(form.draft().type)}>
        <View class="flex-row gap-3">
          <View class="flex-1"><Field label={t.testUrl} error={shownProblem(urlProblem)}>
            <TextField id="group-url" label={t.testUrl} mono value={form.draft().url ?? ""} invalid={!!shownProblem(urlProblem)} onChange={url => form.set({ url })} />
          </Field></View>
          <Field label={t.interval}>
            <Select id="group-interval" label={t.interval} value={String(form.draft().interval ?? 300)} options={Object.keys(t.intervals).map(seconds => ({ value: seconds, label: t.intervals[seconds] }))}
              onChange={seconds => form.set({ interval: Number(seconds) })} />
          </Field>
        </View>
      </If>
      <If when={existing() && uses() > 0}><Label size="small" tone="muted">{t.inUse(uses())}</Label></If>
    </If>
  </FormDialog>;
}

export function PlanNameDialog(props: { page: RulesPage }) {
  const page = props.page;
  const store = page.store;
  const form = useDraft(() => page.naming(), mode => {
    const from = mode === "duplicate" ? page.shown() : store.plans().find(plan => plan.builtin)?.id ?? "default";
    const subject = store.plans().find(plan => plan.id === page.shown());
    const icon = mode === "rename" && subject?.icon ? subject.icon : freeIcon(store.plans());
    return { name: mode === "rename" ? page.nameOf(page.shown()) : "", from, icon };
  });
  const mode = () => form.last() ?? "new";
  const sources = () => [...store.plans().map(plan => ({ value: plan.id,
    label: plan.readOnly ? t.tagged(page.nameOf(plan.id), t.subscriptionTag) : page.nameOf(plan.id) })), { value: blankSource, label: t.blank }];
  const unnamed = () => copyName(form.draft().from === blankSource ? t.blank : page.nameOf(form.draft().from),
    store.plans().map(plan => page.nameOf(plan.id)));
  const named = () => form.draft().name.trim() || (mode() === "rename" ? "" : unnamed());
  const problem = () => {
    const name = named();
    if (!name) return t.nameEmpty;
    const self = mode() === "rename" ? page.shown() : "";
    if (name === t.defaultPlan || store.plans().some(plan => plan.id !== self && !plan.builtin && plan.name === name)) return t.nameTaken;
    return "";
  };
  const shownProblem = () => form.tried() ? problem() || undefined : undefined;
  const close = () => page.naming.set(null);
  async function save() {
    form.tried.set(true);
    if (problem()) return;
    const name = named();
    if (mode() === "rename") store.rename(name, form.draft().icon);
    else await store.newPlan(name, form.draft().from, form.draft().icon);
    if (mode() !== "rename") page.show(store.current());
    close();
  }
  return <FormDialog id="plan-dialog" title={mode() === "rename" ? t.renameTitle : mode() === "duplicate" ? t.duplicateTitle : t.newTitle} open={form.open()} onClose={close}
    cancel={t.cancel} width={os === "windows" ? 368 : 400}
    submit={{ label: mode() === "rename" ? t.renameAction : mode() === "duplicate" ? t.copy : t.create, onPress: save }}>
    <If when={form.draft()}>
      <Field label={t.name} error={shownProblem()}>
        <TextField id="plan-name" label={t.name} value={form.draft().name} invalid={!!shownProblem()}
          placeholder={mode() === "rename" ? t.namePlaceholder : unnamed()} onChange={name => form.set({ name })} onSubmit={save} />
      </Field>
      <If when={mode() !== "rename"}>
        <Field label={t.basedOn}>
          <Select id="plan-from" label={t.basedOn} value={form.draft().from} options={sources()} onChange={from => form.set({ from })} />
        </Field>
      </If>
      <Field label={t.icon}>
        <RadioGroup axis="horizontal" accessibilityLabel={t.icon} class="flex-row flex-wrap gap-1.5">
          <Each of={planIconIds}>{id =>
            <Radio testID={`plan-icon-${id()}`} checked={form.draft().icon === id()} accessibilityLabel={iconName(id())}
              onChange={() => form.set({ icon: id() })} class="items-center justify-center rounded-lg border-2 focus-visible:ring-2 focus-visible:ring-ring"
              classList={{ "border-primary": form.draft().icon === id(), "border-transparent": form.draft().icon !== id() }} style={{ width: 34, height: 34 }}>
              <ColorTile path={planIcons[id()].path} tint={planIcons[id()].tint} size={24} />
            </Radio>
          }</Each>
        </RadioGroup>
      </Field>
    </If>
  </FormDialog>;
}

const kinds: NetworkKind[] = ["tailscale", "zerotier", "easytier"];
const kindLabels: Record<NetworkKind, string> = { tailscale: "Tailscale", zerotier: "ZeroTier", easytier: "EasyTier" };

export function NetworkDialog(props: { page: RulesPage }) {
  const page = props.page;
  const store = page.store;
  const existing = () => { const id = form.last()?.id; return id ? networkStore.networks().find(item => item.id === id) ?? null : null; };
  const form = useDraft(() => page.network(), request => {
    const network = request.id ? networkStore.networks().find(item => item.id === request.id) : undefined;
    return network ? { ...network, tailscale: { ...network.tailscale } } as NetworkDraft
      : blankNetwork("tailscale", os === "windows" ? "desktop-win" : os === "linux" ? "linux-laptop" : "macbook");
  });
  const draft = () => form.draft();
  const problems = (): Record<string, string> => {
    const found = networkProblems(draft(), name => networkStore.networks().some(item => item.name === name && item.id !== existing()?.id));
    const words: Record<string, string> = { nameRequired: t.nameRequired, nameTaken: t.nameTaken, deviceRequired: t.deviceRequired, keyRequired: t.keyRequired,
      controlInvalid: t.controlInvalid, networkIdInvalid: t.networkIdInvalid, networkNameRequired: t.nameRequired, secretRequired: t.secretRequired, peersRequired: t.peersRequired };
    return Object.fromEntries(Object.entries(found).map(([key, code]) => [key, words[code!]]));
  };
  const error = (key: string) => form.tried() ? problems()[key] : undefined;
  const close = () => page.network.set(null);
  function save() {
    form.tried.set(true);
    if (Object.keys(problems()).length) return;
    if (existing()) networkStore.update(existing()!.id, draft());
    else networkStore.add(draft());
    close();
  }
  const vias = () => [{ value: "DIRECT", label: t.direct }, ...store.plan().groups.filter(group => group.type === "select").map(group => ({ value: group.name, label: groupName(group.name) }))];
  return <FormDialog id="network-dialog" title={existing() ? t.editNetwork(existing()!.name) : t.addNetworkTitle} open={form.open()} onClose={close} cancel={t.cancel}
    width={os === "windows" ? 448 : 520} submit={{ label: existing() ? t.save : t.add, onPress: save }}>
    <If when={form.draft()}>
      <Field label={t.networkKind}>
        <Segmented label={t.networkKind} wide value={draft().kind} options={kinds.map(kind => ({ value: kind, label: kindLabels[kind] }))}
          onChange={kind => form.set({ kind, secret: "" })} />
      </Field>
      <View class="flex-row gap-3">
        <View class="flex-1"><Field label={t.name} error={error("name")}>
          <TextField id="network-name" label={t.name} value={draft().name} invalid={!!error("name")} placeholder={t.networkPlaceholder} onChange={name => form.set({ name })} />
        </Field></View>
        <View class="flex-1"><Field label={t.device} error={error("device")}>
          <TextField id="network-device" label={t.device} value={draft().device} invalid={!!error("device")} onChange={device => form.set({ device })} />
        </Field></View>
      </View>
      <If when={draft().kind === "tailscale"}>
        <Field label={t.login}>
          <Segmented label={t.login} wide value={draft().login} options={[{ value: "browser", label: t.browserLogin }, { value: "key", label: t.keyLogin }]}
            onChange={login => form.set({ login })} />
        </Field>
        <If when={draft().login === "key"}>
          <Field label={t.authKey} error={error("secret")}>
            <TextField id="network-key" label={t.authKey} value={draft().secret} masked mono invalid={!!error("secret")} placeholder="tskey-auth-…" onChange={secret => form.set({ secret })} />
          </Field>
        </If>
        <Field label={t.control} help={t.controlHelp} error={error("control")}>
          <TextField id="network-control" label={t.control} value={draft().control} mono invalid={!!error("control")} placeholder="https://headscale.example" onChange={control => form.set({ control })} />
        </Field>
        <Field label={t.exitNode} help={t.exitNodeHelp}>
          <TextField id="network-exit" label={t.exitNode} value={draft().tailscale.exitNode} placeholder={t.optional}
            onChange={exitNode => form.set({ tailscale: { ...draft().tailscale, exitNode } })} />
        </Field>
        <Checkbox id="network-derp" label={t.derp} note={t.derpNote} checked={draft().tailscale.alwaysDerp}
          onChange={alwaysDerp => form.set({ tailscale: { ...draft().tailscale, alwaysDerp } })} />
        <Checkbox id="network-subnets" label={t.subnets} note={t.subnetsNote} checked={draft().tailscale.acceptRoutes}
          onChange={acceptRoutes => form.set({ tailscale: { ...draft().tailscale, acceptRoutes } })} />
      </If>
      <If when={draft().kind === "zerotier"}>
        <Field label={t.networkId} help={t.networkIdHelp} error={error("network")}>
          <TextField id="network-id" label={t.networkId} value={draft().network} mono invalid={!!error("network")} placeholder="8f2a91c3d04e5b17" onChange={network => form.set({ network })} />
        </Field>
      </If>
      <If when={draft().kind === "easytier"}>
        <View class="flex-row gap-3">
          <View class="flex-1"><Field label={t.networkName} error={error("network")}>
            <TextField id="network-net" label={t.networkName} value={draft().network} invalid={!!error("network")} onChange={network => form.set({ network })} />
          </Field></View>
          <View class="flex-1"><Field label={t.networkSecret} error={error("secret")}>
            <TextField id="network-secret" label={t.networkSecret} value={draft().secret} masked invalid={!!error("secret")} onChange={secret => form.set({ secret })} />
          </Field></View>
        </View>
        <Field label={t.peers} help={t.peersHelp} error={error("peers")}>
          <TextField id="network-peers" label={t.peers} value={draft().peers} mono invalid={!!error("peers")} placeholder="tcp://public.example.com:11010" onChange={peers => form.set({ peers })} />
        </Field>
      </If>
      <Field label={t.via} help={t.viaHelp}>
        <Select id="network-via" label={t.via} value={draft().via} options={vias()} onChange={via => form.set({ via })} />
      </Field>
      <Label size="small" tone="muted">{t.networkFoot}</Label>
    </If>
  </FormDialog>;
}

export async function removeNetwork(network: Network) {
  if (await confirmAction(language(), t.removeNetworkTitle(network.name), t.removeNetworkNote, t.removeAction)) networkStore.remove(network.id);
}

export async function resetIdentity(network: Network) {
  if (await confirmAction(language(), t.resetIdentityTitle, t.resetIdentityNote, t.resetConfirm, true)) networkStore.resetIdentity(network.id);
}

const exitVias = (page: RulesPage) => page.store.plan().groups.filter(group => group.nodes).map(group => ({ value: group.name, label: groupName(group.name) }));

export function WarpDialog(props: { page: RulesPage }) {
  const page = props.page;
  const form = useDraft(() => page.exit() === "warp" ? "warp" : null, () => {
    const warp = networkStore.warp();
    return { enabled: warp.enabled, via: warp.via, protocol: warp.protocol as WarpProtocol };
  });
  const close = () => page.exit.set(null);
  function save() { networkStore.setWarp(form.draft()); close(); }
  const account = () => networkStore.warp().registered;
  return <FormDialog id="warp-dialog" title={t.warp} open={form.open()} onClose={close} cancel={t.cancel} width={os === "windows" ? 400 : 420}
    submit={{ label: t.done, onPress: save }}>
    <If when={form.draft()}>
      <Label tone="muted">{t.warpIntro}</Label>
      <Section>
        <SwitchRow id="warp-enabled" title={t.enable} checked={form.draft().enabled} onChange={enabled => form.set({ enabled })} />
        <SelectRow title={t.via} value={form.draft().via} options={exitVias(page)} onChange={via => form.set({ via })} />
        <SelectRow title={t.protocol} subtitle={t.warpProtocolNotes[form.draft().protocol]} value={form.draft().protocol}
          options={Object.keys(t.warpProtocols).map(id => ({ value: id as WarpProtocol, label: t.warpProtocols[id] }))} onChange={protocol => form.set({ protocol })} />
        <Row title={t.account} subtitle={account() ? t.registered(account()!.date, account()!.device) : t.notRegistered}>
          <If when={account()}><Badge label={t.ready} tone="ok" /></If>
        </Row>
      </Section>
    </If>
  </FormDialog>;
}

export function GateDialog(props: { page: RulesPage }) {
  const page = props.page;
  const form = useDraft(() => page.exit() === "gate" ? "gate" : null, () => {
    const gate = networkStore.gate();
    return { enabled: gate.enabled, via: gate.via, count: gate.count, countries: [...gate.countries], assign: gate.assign };
  });
  const problem = () => form.tried() && form.draft().enabled && !form.draft().countries.length ? t.countriesEmpty : undefined;
  const close = () => page.exit.set(null);
  function save() {
    form.tried.set(true);
    if (form.draft().enabled && !form.draft().countries.length) return;
    networkStore.setGate(form.draft());
    close();
  }
  const toggle = (country: string, on: boolean) => form.set({ countries: on ? [...form.draft().countries, country] : form.draft().countries.filter(item => item !== country) });
  const servers = () => networkStore.gate().servers;
  return <FormDialog id="gate-dialog" title={t.gate} open={form.open()} onClose={close} cancel={t.cancel} width={os === "windows" ? 480 : 520}
    submit={{ label: t.done, onPress: save }}>
    <If when={form.draft()}>
      <Banner tone="warn" title={t.gateWarnTitle}><BannerText>{t.gateWarn}</BannerText></Banner>
      <Section>
        <SwitchRow id="gate-enabled" title={t.enable} checked={form.draft().enabled} onChange={enabled => form.set({ enabled })} />
        <SelectRow title={t.via} value={form.draft().via} options={exitVias(page)} onChange={via => form.set({ via })} />
        <SelectRow title={t.serverCount} value={String(form.draft().count)} options={[1, 2, 3, 4, 5].map(n => ({ value: String(n), label: t.servers(n) }))}
          onChange={count => form.set({ count: Number(count) })} />
        <SelectRow title={t.assign} subtitle={t.assignNotes[form.draft().assign]} value={form.draft().assign}
          options={(["site", "rotate"] as const).map(id => ({ value: id, label: t.assigns[id] }))} onChange={assign => form.set({ assign })} />
      </Section>
      <Field label={t.countries} help={t.countriesHelp} error={problem()}>
        <View class="flex-row flex-wrap gap-4">
          <Each of={gateCountries}>{country =>
            <Checkbox label={t.countryNames[country()]} checked={form.draft().countries.includes(country())} onChange={on => toggle(country(), on)} />
          }</Each>
        </View>
      </Field>
      <Section title={t.serverList(servers().length)} list
        actions={<Button size="small" icon="refresh" label={networkStore.refreshing() ? t.refreshing : t.refresh} busy={networkStore.refreshing()}
          disabled={!form.draft().countries.length} onPress={() => void networkStore.refresh(form.draft().countries, form.draft().count)} />}>
        <If when={servers().length} else={<Row title={t.noServers} />}>
          <Each of={servers()} key={server => server.name}>{server =>
            <Row title={server().name} subtitle={t.countryNames[server().country]}><Label tone="success" mono>{`${server().latency} ms`}</Label></Row>
          }</Each>
        </If>
      </Section>
    </If>
  </FormDialog>;
}
