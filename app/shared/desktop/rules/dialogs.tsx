import { batch, effect, signal, untracked } from "nsh";
import { Radio, RadioGroup } from "nsh/base";
import { ColorTile } from "../../../ui/Tile";
import { freeIcon, iconName, planIconIds, planIcons } from "../../ruleLook";
import { Button, Field, FormDialog, Label, Select, TextField, os } from "../../../ui/Desktop";
import { Checkbox, CheckList } from "../../../ui/DesktopInputs";
import { groupName } from "../../fixtures/rules";
import { blankSource, copyName } from "../../state/planSources";
import { outbounds, type Rule } from "../../state/plans";
import { ruleFault } from "../../ruleMatch";
import { exitTargets, networkStore } from "../../state/networks";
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

export function targetName(target: string) {
  if (target === exitTargets.warp) return t.warp;
  if (target === exitTargets.gate) return t.gate;
  return networkStore.networkAt(target) ?? groupName(target);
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
        <Field label={t.testUrl} error={shownProblem(urlProblem)}>
          <TextField id="group-url" label={t.testUrl} mono value={form.draft().url ?? ""} invalid={!!shownProblem(urlProblem)} onChange={url => form.set({ url })} />
        </Field>
        <Field label={t.interval}>
          <Select id="group-interval" label={t.interval} value={String(form.draft().interval ?? 300)} options={Object.keys(t.intervals).map(seconds => ({ value: seconds, label: t.intervals[seconds] }))}
            onChange={seconds => form.set({ interval: Number(seconds) })} />
        </Field>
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
