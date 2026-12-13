import { Scroll, signal, Text, View } from "nsh";
import { Menu } from "nsh/desktop";
import { Command, confirmRemoval, Field, Group, Panel, platforms, Setting, type PageProps } from "../../ui/PageControls";
import type { Source } from "../fixtures/subscriptions";
import type { AccountData, Entitlement } from "../fixtures/account";
import { accountStore, usable } from "../state/account";
import { incomingLink, subscriptionStore } from "../state/subscriptions";
import { accountStrings } from "../strings/account";
import { subscriptionStrings } from "../strings/subscriptions";

type Form = "link" | "deep" | "text" | "edit" | "rename";
type ProviderRow = { item: AccountData; sub: Entitlement };
type Item = { label: string; onSelect: () => void; destructive?: boolean; checked?: boolean };
interface Props extends PageProps {
  store?: typeof subscriptionStore;
  accounts?: typeof accountStore;
  deepLink?: string;
  startImport?: boolean;
  onSignIn?: () => void;
}

export function Subscriptions(props: Props) {
  const skin = platforms[props.platform];
  const strings = subscriptionStrings[props.language ?? "zh"];
  const account = accountStrings[props.language ?? "zh"];
  const store = props.store ?? subscriptionStore;
  const accounts = props.accounts ?? accountStore;
  const rows = store.listSubscriptions;
  const loading = signal(true);
  store.load().then(() => loading.set(false));
  const autoUpdate = signal(true);
  const inPool = signal(true);
  const menu = signal<Item[]>([]);
  const menuTitle = signal("");
  const form = signal<Form | null>(props.deepLink !== undefined ? "deep" : props.startImport ? "link" : null);
  const source = signal<Source | null>(null);
  const provider = signal<ProviderRow | null>(null);
  const value = signal(incomingLink(props.deepLink ?? ""));
  const name = signal("");
  const busy = signal(false);
  const error = signal("");
  const notice = signal("");
  const title = () => form() === "edit" ? strings.editing : strings[form() ?? "link"];
  const display = (row: Source) => row.name || strings.names[row.nameKey ?? -1] || row.id;
  const providerRows = () => accounts.listAccounts().flatMap(item => item.subscriptions.filter(sub => !sub.hidden).map(sub => ({ item, sub })));
  const providerName = (entry: ProviderRow) => entry.sub.localName ?? entry.sub.name ?? account.names[entry.sub.id];
  function showMenu(label: string, items: Item[]) {
    notice.set("");
    if (!skin.mobile) return void Menu.popup(items);
    menuTitle.set(label);
    menu.set(items);
  }
  function change(text: string) {
    error.set("");
    value.set(text);
  }
  function begin(type: Form, row?: Source) {
    provider.set(null);
    autoUpdate.set(true);
    inPool.set(true);
    source.set(row ?? null);
    change(row?.url ?? "");
    name.set(row ? display(row) : "");
    form.set(type);
    if (skin.fluent && type === "link") store.paste().then(text => {
      if (form() === type && !value() && /^https?:\/\//.test(text)) change(text);
    }).catch(() => {});
  }
  async function file() {
    busy.set(true);
    try { if (await store.importFile(strings.file)) notice.set(strings.saved); }
    catch { notice.set(strings.unsupported); }
    finally { busy.set(false); }
  }
  function add() {
    showMenu(strings.add, [
      { label: strings.link, onSelect: () => begin("link") }, { label: strings.file, onSelect: file },
      { label: strings.text, onSelect: () => begin("text") },
    ]);
  }
  async function copy(url: string) {
    try { await store.copy(url); notice.set(strings.copied); } catch { notice.set(strings.clipboard); }
  }
  function providerActions(entry: ProviderRow) {
    const { sub, item } = entry;
    const host = item.provider.host;
    const label = providerName(entry);
    function edit(type: "edit" | "rename") {
      begin(type);
      provider.set(entry);
      name.set(label);
    }
    const items: Item[] = [
      { label: strings.edit, onSelect: () => edit("edit") },
      { label: strings.rename, onSelect: () => edit("rename") },
      { label: strings.update, onSelect: () => accounts.updateSource(host, sub.id) },
    ];
    if (sub.url) items.push({ label: strings.copy, onSelect: () => copy(sub.url!) });
    items.push({ label: strings.delete, destructive: true, onSelect: async () => {
      if (await confirmRemoval(strings.confirm, strings.remove(label, sub.nodes), strings.cancel, strings.delete)) accounts.editSource(host, sub.id, { hidden: true });
    } });
    showMenu(label, items);
  }
  function actions(row: Source) {
    if (busy() || row.state === "updating") return;
    const items: Item[] = [{ label: strings.edit, onSelect: () => begin("edit", row) },
      { label: strings.rename, onSelect: () => begin("rename", row) }];
    if (row.url) items.push({ label: strings.update, onSelect: () => store.update(row) },
      { label: strings.auto, checked: row.autoUpdate !== false, onSelect: () => store.configure(row.id, { autoUpdate: row.autoUpdate === false }) },
      { label: strings.copy, onSelect: () => copy(row.url!) });
    items.push({ label: strings.pool, checked: row.inPool !== false, onSelect: () => store.configure(row.id, { inPool: row.inPool === false }) });
    items.push({ label: strings.delete, destructive: true, onSelect: async () => {
      if (await confirmRemoval(strings.confirm, strings.remove(display(row), row.nodes), strings.cancel, strings.delete)) store.remove(row.id);
    } });
    showMenu(display(row), items);
  }
  const editing = () => form() === "edit" || form() === "rename";
  async function submit() {
    if (busy()) return;
    busy.set(true);
    const label = name().trim();
    try {
      const entry = provider();
      if (editing() && entry) accounts.editSource(entry.item.provider.host, entry.sub.id, { localName: label });
      else if (editing()) store.edit(source()!.id, label, form() === "edit" && source()?.url ? value().trim() : undefined);
      else {
        if (form() === "text") await store.importText(value(), label || strings.imported);
        else await store.importFromLink(value().trim(), label, autoUpdate(), inPool());
        notice.set(strings.saved);
      }
      form.set(null);
    } catch (reason) {
      const key = reason instanceof Error ? reason.message : "";
      error.set(key === "required" || key === "invalid" || key === "forbidden" ? strings[key] : strings.unsupported);
    } finally { busy.set(false); }
  }
  function Editor() {
    const preview = () => skin.mobile && form() === "link" ? store.previewLink(value().trim()) : null;
    return <View class="gap-3">
      <If when={!editing() || (form() === "edit" && source()?.url)}>
        <Field label={form() === "text" ? strings.lines : editing() ? strings.address : strings.url} value={value()} change={change}
          multiline={form() === "text"} busy={busy()} submit={form() === "text" ? undefined : submit} error={error() !== strings.required ? error() : ""} />
        <Text class="text-sm text-muted-foreground">{editing() ? strings.hint : form() === "text" ? strings.recognized(store.inspectNodes(value()).length) : strings.formats}</Text>
        <If when={preview()}>
          <Text class="text-sm text-success">{strings.available}: {strings.names[preview()!.nameKey]} · {strings.nodes(preview()!.nodes)} · {strings.remaining} {preview()!.remaining} GB · {preview()!.expires} {strings.expiry}</Text>
        </If>
        <If when={skin.mobile && form() === "text"}>
          <Each of={store.inspectNodes(value()).slice(0, 5)}>{node => <Text class="text-foreground">{node()}</Text>}</Each>
          <Text class="text-muted-foreground text-sm">{strings.static}</Text>
        </If>
        <If when={skin.mobile && !editing()}>
          <View class="flex-row">
            <Command skin={skin} label={strings.qr} disabled={busy()} onPress={() => change(store.scan(form() === "text"))} />
            <Command skin={skin} label={strings.paste} disabled={busy()} onPress={async () => {
              try { change(await store.paste()); } catch { error.set(strings.clipboard); }
            }} />
          </View>
        </If>
      </If>
      <Field label={strings.name} placeholder={form() === "text" ? strings.imported : strings.optional} value={name()} busy={busy()}
        change={text => { name.set(text); error.set(""); }} submit={submit} error={error() === strings.required ? error() : ""} />
      <If when={skin.mobile && (form() === "link" || form() === "deep")}>
        <Setting label={`${strings.auto} · ${strings.interval}`} checked={autoUpdate()} disabled={busy()} change={autoUpdate.set} />
        <Setting label={strings.pool} checked={inPool()} disabled={busy()} change={inPool.set} />
      </If>
      <View class={skin.fluent ? "flex-row gap-2 bg-muted p-3" : "flex-row-reverse gap-2"}>
        <Command skin={skin} wide={skin.fluent} primary label={busy() ? strings.importing : editing() ? strings.save : strings.import} disabled={busy()} onPress={submit} />
        <Command skin={skin} wide={skin.fluent} label={strings.cancel} disabled={busy()} onPress={() => form.set(null)} />
      </View>
    </View>;
  }
  const inline = () => skin.glass && form() === "link";
  return <View class="flex-1 bg-background">
    <View class="flex-row items-center gap-2 p-4">
      <Text role="header" class="flex-1 font-semibold text-foreground" style={{ fontSize: skin.title }}>{strings.title}</Text>
      <If when={!skin.mobile && rows().some(row => row.url)}>
        <Command skin={skin} label={strings.all} disabled={busy() || rows().some(row => row.state === "updating")} onPress={() => rows().forEach(row => store.update(row))} />
      </If>
      <If when={!skin.mobile}><Command skin={skin} primary label={strings.add} disabled={busy() || !!form()} onPress={add} /></If>
    </View>
    <Scroll class="flex-1">
      <View class="w-full max-w-[900px] self-center px-4 gap-5 pb-6">
        <If when={inline()}><Group title={title()} skin={skin}><View class="p-4"><Editor /></View></Group></If>
        <If when={notice() || (busy() && !form())}><Text accessibilityLiveRegion="polite" class="text-foreground">{busy() ? strings.importing : notice()}</Text></If>
        <If when={!loading()} else={<Text class="text-muted-foreground">{strings.loading}</Text>}>
          <If when={providerRows().length}>
            <Group skin={skin} title={strings.provider}>
              <Each of={providerRows()}>{entry => <View class="flex-row items-center px-4 py-3 gap-2 border-b border-border" onContextMenu={() => { if (!entry().sub.updating) providerActions(entry()); }}>
                <View class="flex-1 gap-1">
                  <Text class="text-foreground font-medium">{entry().item.provider.name} · {providerName(entry())}</Text>
                  <Text class="text-sm text-muted-foreground">{entry().item.current === entry().sub.id && usable(entry().sub) ? `${strings.active} · ` : ""}{account[entry().sub.status]} · {entry().sub.expires} · {strings.nodes(entry().sub.nodes)}</Text>
                  <If when={entry().sub.updating}><Text accessibilityLiveRegion="polite" class="text-info">{strings.updating}</Text></If>
                </View>
                <Command skin={skin} label={`${strings.more}，${entry().item.provider.name} · ${providerName(entry())}`} caption={skin.mobile ? "⋮" : "•••"} disabled={busy() || entry().sub.updating} onPress={() => providerActions(entry())} />
              </View>}</Each>
            </Group>
          </If>
          <If when={rows().length}>
            <Group skin={skin} title={`${strings.external} (${rows().length})`}>
              <Each of={rows()}>{row => <View class="flex-row items-center gap-2 py-3 px-4 border-b border-border" onContextMenu={() => actions(row())}>
                <View class="flex-1 gap-1">
                  <Text class="text-foreground font-semibold">{display(row())}{row().active ? ` · ${strings.active}` : row().filename ? ` · ${strings.local}` : ""}</Text>
                  <If when={row().usage}><Text class="text-sm text-muted-foreground">{row().usage} · {row().expires} {strings.expiry}</Text></If>
                  <Text class="text-sm text-muted-foreground">{[strings.times[row().updated] ?? strings.now, row().filename ?? row().url?.split("/")[2], strings.nodes(row().nodes), row().inPool === false && strings.excluded].filter(Boolean).join(" · ")}</Text>
                  <If when={row().state !== "ready"}>
                    <Text accessibilityLiveRegion="polite" class={row().state === "warning" ? "text-warning" : row().state === "broken" ? "text-destructive" : "text-info"}>{row().state === "updating" ? strings.updating : row().state === "warning" ? strings.warning : strings.broken}</Text>
                    <If when={row().state !== "updating"}><Command skin={skin} label={row().state === "broken" ? strings.edit : strings.retry} onPress={() => row().state === "broken" ? begin("edit", row()) : store.update(row())} /></If>
                  </If>
                </View>
                <Command skin={skin} id={`more-${row().id}`} label={`${strings.more}，${display(row())}`} caption={skin.mobile ? "⋮" : "•••"} disabled={busy() || row().state === "updating"} onPress={() => actions(row())} />
              </View>}</Each>
            </Group>
          </If>
          <If when={!rows().length && !providerRows().length}>
            <View class="items-center gap-3 py-12">
              <Text class="text-foreground font-semibold">{strings.empty}</Text>
              <Command skin={skin} primary label={strings.link} onPress={() => begin("link")} />
              <If when={props.onSignIn}><Command skin={skin} label={strings.login} onPress={() => props.onSignIn?.()} /></If>
            </View>
          </If>
        </If>
      </View>
    </Scroll>
    <If when={skin.mobile}><View class="self-end p-4"><Command skin={skin} primary label={strings.add} disabled={busy()} onPress={add} /></View></If>
    <If when={menu().length}><Panel skin={skin} title={menuTitle()} menu close={() => menu.set([])}>
      <Each of={menu()}>{item => {
        function choose() {
          const action = item().onSelect;
          menu.set([]);
          action();
        }
        return item().checked === undefined ? <Command skin={skin} label={item().label} danger={item().destructive} onPress={choose} />
          : <Setting label={item().label} checked={!!item().checked} change={choose} />;
      }}</Each>
    </Panel></If>
    <If when={form() && !inline()}><Panel skin={skin} title={title()} busy={busy()} close={() => form.set(null)}>
      <Editor />
    </Panel></If>
  </View>;
}
