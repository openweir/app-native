import { effect, signal, untracked, View } from "nsh";
import { Badge, Button, Field, FormDialog, Label, Row, Section, Segmented, Select, SelectRow, SwitchRow, TextField, os } from "../../../ui/Desktop";
import { Banner, BannerText, Checkbox, CheckList } from "../../../ui/DesktopInputs";
import { confirmAction } from "../../../ui/Feedback";
import { groupName, ruleName, templateRules } from "../../fixtures/rules";
import { outbounds, type Rule } from "../../state/plans";
import { language } from "../../strings/feedback";
import { isIPv4, isIPv6 } from "./match";
import { blankNetwork, exitTargets, gateCountries, networkProblems, networkStore, type Network, type NetworkDraft, type NetworkKind, type WarpProtocol } from "../../state/networks";
import type { DesktopGroup, PlanNaming, RulesPage } from "./state";
import { t } from "./strings";

// The 规则 page's forms (dialogs for short forms): a rule, a policy group, a plan's name, a network, and
// the two chained exits. Each keeps a draft while open; its main button checks it and saves.

/** A form's draft: made again from the request each time the form opens, kept while it closes. */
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

/** Where a rule or a group can send traffic: the plan's groups, the networks, the chained exits, DIRECT and REJECT. */
export { exitTargets };
export function targetName(target: string) {
  if (target === exitTargets.warp) return t.warp;
  if (target === exitTargets.gate) return t.gate;
  return groupName(target);
}

const sets = [...new Set(templateRules.filter(rule => rule.kind === "RULE-SET").map(rule => rule.value))];
const placeholders: Record<string, string> = { "DOMAIN-SUFFIX": "example.com", DOMAIN: "www.example.com", "DOMAIN-KEYWORD": "example", "IP-CIDR": "10.0.0.0/8",
  GEOIP: "CN", "DST-PORT": "443", "PROCESS-NAME": os === "windows" ? "chrome.exe" : "Telegram" };
const resolvable = (rule: Rule) => rule.kind === "IP-CIDR" || rule.kind === "GEOIP" || (rule.kind === "RULE-SET" && rule.behavior === "ipcidr");
const label = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i;

/** What is wrong with a rule's value, or "" when it can be saved. */
export function ruleProblem(rule: Rule) {
  if (rule.kind === "MATCH" || rule.kind === "RULE-SET") return "";
  const value = rule.value.trim();
  if (!value) return t.valueEmpty;
  if (/[,\s]/.test(value)) return t.valueComma;
  if (rule.kind === "DOMAIN" || rule.kind === "DOMAIN-SUFFIX") return value.split(".").every(part => label.test(part)) ? "" : t.valueDomain;
  if (rule.kind === "IP-CIDR") {
    const [ip, bits, extra] = value.split("/");
    const size = Number(bits);
    if (extra !== undefined || bits === undefined || !/^\d{1,3}$/.test(bits)) return t.valueCidr;
    return (isIPv4(ip) && size <= 32) || (isIPv6(ip) && size <= 128) ? "" : t.valueCidr;
  }
  if (rule.kind === "GEOIP") return /^[a-z]{2}$/i.test(value) || /^(private|lan)$/i.test(value) ? "" : t.valueCountry;
  if (rule.kind === "DST-PORT") {
    const ports = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(value);
    const from = Number(ports?.[1]);
    const to = ports?.[2] ? Number(ports[2]) : from;
    return ports && from >= 1 && to <= 65535 && from <= to ? "" : t.valuePort;
  }
  return "";
}

/** A rule's form: a new one (above 其他流量, or first when it comes filled in from a connection, D39) or one to change. */
export function RuleDialog(props: { page: RulesPage }) {
  const page = props.page;
  const store = page.store;
  const form = useDraft(() => page.rule(), request => {
    const existing = request.index === null ? null : store.plan().rules[request.index];
    const target = store.plan().groups[0]?.name ?? "DIRECT";
    return existing ? { ...existing } : request.prefill ? { kind: "DOMAIN-SUFFIX", value: "", target, ...request.prefill } as Rule
      : { kind: "RULE-SET", value: sets[0], target, behavior: "domain" } as Rule;
  });
  const request = () => form.last();
  const isNew = () => request()?.index === null;
  const match = () => form.draft()?.kind === "MATCH";
  const problem = () => form.tried() ? ruleProblem(form.draft()) : "";
  const targets = () => [...store.plan().groups.map(group => group.name), ...networkStore.targets(), ...outbounds];
  const close = () => page.rule.set(null);
  function save() {
    form.tried.set(true);
    const draft = form.draft();
    if (ruleProblem(draft)) return;
    const rule: Rule = { ...draft, value: draft.value.trim() };
    if (!resolvable(rule)) delete rule.noResolve;
    const at = request()?.index ?? null;
    if (at === null) store.addRule(rule, !!request()?.prefill);
    else store.updateRule(at, rule);
    close();
  }
  function remove() {
    const at = request()?.index;
    close();
    if (at !== null && at !== undefined) page.deleteRule(at);
  }
  return <FormDialog id="rule-dialog" title={isNew() ? t.addRule : t.editRule} open={form.open()} onClose={close} cancel={t.cancel} width={os === "windows" ? 448 : 480}
    submit={{ label: isNew() ? t.add : t.save, onPress: save }}
    extra={<If when={!isNew() && !match()}><Button id="delete-rule" label={t.deleteRule} variant={os === "windows" ? "secondary" : "danger"} onPress={remove} /></If>}>
    <If when={form.draft()}>
      <If when={!match()} else={<Label tone="muted" size="small">{t.matchNote}</Label>}>
        <Field label={t.kind}>
          <Select id="rule-kind" label={t.kind} value={form.draft().kind} options={Object.keys(t.kinds).map(kind => ({ value: kind, label: t.kinds[kind] }))}
            onChange={kind => form.set({ kind, value: kind === "RULE-SET" ? sets[0] : "", behavior: kind === "RULE-SET" ? "domain" : undefined, noResolve: undefined })} />
        </Field>
        <If when={form.draft().kind === "RULE-SET"} else={
          <Field label={t.content} help={t.kindHelp[form.draft().kind]} error={problem() || undefined}>
            <TextField id="rule-value" label={t.content} value={form.draft().value} mono invalid={!!problem()} placeholder={placeholders[form.draft().kind]}
              onChange={value => form.set({ value })} onSubmit={save} />
          </Field>
        }>
          <Field label={t.set}>
            <Select id="rule-set" label={t.set} value={form.draft().value} options={sets.map(id => ({ value: id, label: ruleName({ kind: "RULE-SET", value: id, target: "" }) }))}
              onChange={id => form.set({ value: id, behavior: templateRules.find(rule => rule.value === id)?.behavior })} />
          </Field>
        </If>
        <If when={resolvable(form.draft())}>
          <Checkbox id="rule-no-resolve" label={t.noResolve} note={t.noResolveNote} checked={!!form.draft().noResolve} onChange={value => form.set({ noResolve: value || undefined })} />
        </If>
      </If>
      <Field label={t.policy} help={isNew() ? t.goesTo(page.nameOf(page.shown()), !!request()?.prefill) : undefined}>
        <Select id="rule-policy" label={t.policy} value={form.draft().target} options={targets().map(id => ({ value: id, label: targetName(id) }))}
          onChange={target => form.set({ target })} />
      </Field>
    </If>
  </FormDialog>;
}

const testUrl = "https://www.gstatic.com/generate_204";
const tested = (type: string) => type !== "select";

/** A policy group's form: its name, kind, members, and a tested group's address and interval. */
export function GroupDialog(props: { page: RulesPage }) {
  const page = props.page;
  const store = page.store;
  const existing = () => { const name = form.last()?.name; return name ? (store.plan().groups.find(group => group.name === name) as DesktopGroup | undefined) ?? null : null; };
  const form = useDraft(() => page.group(), request => {
    const group = request.name ? store.plan().groups.find(item => item.name === request.name) as DesktopGroup | undefined : undefined;
    // A template group shows its name in the app's language (D24); kept as the config writes it unless changed.
    return group ? { ...group, name: groupName(group.name), options: [...group.options], url: group.url ?? testUrl, interval: group.interval ?? 300 }
      : { name: "", key: "", type: "select", options: [store.plan().groups[0]?.name ?? "DIRECT", "DIRECT"], nodes: true, url: testUrl, interval: 300 } as DesktopGroup;
  });
  const uses = () => existing() ? store.uses(existing()!.name) : 0;
  const nameProblem = () => {
    const name = form.draft().name.trim();
    if (!name) return t.groupNameEmpty;
    if (existing() && name === groupName(existing()!.name)) return "";
    // Taken as the config writes it or as the page shows it (🚀 Proxy is 节点选择).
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
    if (existing()) store.updateGroup(existing()!.name, group);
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

/** A plan's name: a new plan (from the template or a copy of a plan), a copy, or a new name. */
export function PlanNameDialog(props: { page: RulesPage }) {
  const page = props.page;
  const store = page.store;
  const form = useDraft(() => page.naming(), mode => ({
    name: mode === "rename" ? page.nameOf(page.shown()) : mode === "duplicate" ? t.copyName(page.nameOf(page.shown())) : "",
    from: mode === "duplicate" ? page.shown() : "template",
  }));
  const mode = () => form.last() ?? "new";
  const sources = () => [{ value: "template", label: t.template }, ...store.plans().map(plan => ({ value: plan.id,
    label: plan.readOnly ? t.tagged(page.nameOf(plan.id), t.subscriptionTag) : page.nameOf(plan.id) }))];
  const problem = () => {
    const name = form.draft().name.trim();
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
    const name = form.draft().name.trim();
    if (mode() === "rename") store.rename(name);
    else if (form.draft().from === "template") await store.newPlan(name);
    else {
      // A copy of the plan chosen: the store copies the plan it shows.
      store.view(form.draft().from === store.current() ? null : form.draft().from);
      await store.duplicate(name);
    }
    // A new plan is the one in use (the store's newPlan and duplicate choose it); show it.
    if (mode() !== "rename") page.show(store.current());
    close();
  }
  return <FormDialog id="plan-dialog" title={mode() === "rename" ? t.renameTitle : mode() === "duplicate" ? t.duplicateTitle : t.newTitle} open={form.open()} onClose={close}
    cancel={t.cancel} width={os === "windows" ? 368 : 400}
    submit={{ label: mode() === "rename" ? t.renameAction : mode() === "duplicate" ? t.copy : t.create, onPress: save }}>
    <If when={form.draft()}>
      <Field label={t.name} error={shownProblem()}>
        <TextField id="plan-name" label={t.name} value={form.draft().name} invalid={!!shownProblem()} placeholder={t.namePlaceholder}
          onChange={name => form.set({ name })} onSubmit={save} />
      </Field>
      <If when={mode() !== "rename"}>
        <Field label={t.basedOn}>
          <Select id="plan-from" label={t.basedOn} value={form.draft().from} options={sources()} onChange={from => form.set({ from })} />
        </Field>
      </If>
    </If>
  </FormDialog>;
}

const kinds: NetworkKind[] = ["tailscale", "zerotier", "easytier"];
const kindLabels: Record<NetworkKind, string> = { tailscale: "Tailscale", zerotier: "ZeroTier", easytier: "EasyTier" };

/** A network's form (组网): Tailscale, ZeroTier or EasyTier, its sign-in, Tailscale's options (D68; low
 * power is the phones' own), and what carries it. */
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

/** Asks, then deletes a network (its sign-in goes with it; rules pointing to it refuse connections). */
export async function removeNetwork(network: Network) {
  if (await confirmAction(language(), t.removeNetworkTitle(network.name), t.removeNetworkNote, t.removeAction)) networkStore.remove(network.id);
}

/** Asks, then forgets this device's Tailscale identity (D68): the network stays, off, and joins as a new device. */
export async function resetIdentity(network: Network) {
  if (await confirmAction(language(), t.resetIdentityTitle, t.resetIdentityNote, t.resetConfirm, true)) networkStore.resetIdentity(network.id);
}

/** The groups a chained exit can leave through: the plan's groups that pick a node. */
const exitVias = (page: RulesPage) => page.store.plan().groups.filter(group => group.nodes).map(group => ({ value: group.name, label: groupName(group.name) }));

/** WARP 出口: on or off, the group it leaves through, its protocol, its account. */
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

/** VPN Gate 出口: a warning first (another IP, not privacy), then its settings and the servers in use. */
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
