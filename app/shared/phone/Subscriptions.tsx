import { effect, host, Scroll, signal, Text, token, untracked, View } from "nsh";
import { Button, ContextMenu, Input, MenuButton, type MenuButtonItem } from "nsh/base";
import { Glyph } from "../../ui/Controls";
import { Flag, type FlagCode } from "../../ui/Flag";
import { Cell, Chip, CollapsingPage, ConfirmSheet, FormSheet, GlassButton, glyphs, Group, IconTile, OptionSheet, PillButton, Toggle, UsageBar } from "../../ui/Mobile";
import type { Source } from "../fixtures/subscriptions";
import { GLOBAL, overrideStore } from "../state/overrides";
import { subscriptionStore } from "../state/subscriptions";
import { bilingual } from "../strings/feedback";
import { phoneSubscriptionStrings, subscriptionStrings } from "../strings/subscriptions";
import { ProviderAccounts } from "./Account";

// The phone 订阅 tab (iOS 订阅 board, with 账号 merged in: D23): the provider accounts, then the external
// subscriptions, each opening its own page (D30); + offers the ways to add in a bottom sheet and the
// scanner sits beside it. Overrides are edited on a computer and only show here when set (D28).

const words = bilingual(subscriptionStrings);
const t = bilingual(phoneSubscriptionStrings);
type Interval = keyof typeof t.intervals;

const cities: Record<string, FlagCode> = { 香港: "HK", 东京: "JP", 新加坡: "SG", 台北: "TW", 洛杉矶: "US" };
const flagOf = (label: string) => cities[Object.keys(cities).find(city => label.startsWith(city)) ?? ""] ?? null;

export function PhoneSubscriptions(props: { bottom: number; addProvider: () => void; openSource: (id: string) => void }) {
  const store = subscriptionStore;
  const rows = () => store.listSubscriptions();
  const name = (row: Source) => row.name || words.names[row.nameKey ?? 0];
  const sheet = signal<"" | "link" | "text" | "edit">("");
  const editing = signal<Source | null>(null);
  const error = signal("");
  const prefill = signal("");

  async function importFile() {
    try { await store.importFile(words.formats); } catch { error.set(words.unsupported); }
  }
  /** A scanned code: a subscription link opens 从链接导入 filled in, node links open 导入节点. The
   * camera is the host's (`scanCode`: VisionKit on iOS); without a host the store answers with a sample. */
  async function scan() {
    let value: string | null;
    try { value = await host.call("scanCode", null, { timeout: 0 }) as string | null; }
    catch { value = store.scan(false); }
    if (!value) return;
    error.set("");
    prefill.set(value);
    sheet.set(/^https?:\/\//i.test(value) ? "link" : "text");
  }
  function choose(id: string) {
    error.set("");
    if (id === "provider") props.addProvider();
    else if (id === "link" || id === "text") sheet.set(id);
    else if (id === "file") void importFile();
  }
  const adding = signal(false);
  const openSource = props.openSource;

  function Row(props: { row: Source; first: boolean }) {
    const row = () => props.row;
    const used = () => {
      const [value, total] = (row().usage ?? "").split("/").map(part => parseFloat(part));
      return total ? value / total * 100 : null;
    };
    const updated = () => row().state === "updating" ? words.updating : row().updated < 0 ? t.now : t.updated[row().updated] ?? "";
    const host = () => row().url ? row().url!.split("/")[2] : row().filename ?? "";
    const meta = () => [updated(), host(), words.nodes(row().nodes), row().inPool === false ? t.outside : ""].filter(Boolean).join(" · ");
    return <Button accessibilityLabel={name(row())} onPress={() => openSource(row().id)} class="flex-row gap-3 pl-4 pr-4 py-3.5 bg-list active:bg-foreground/5">
      <If when={!props.first}><View class="absolute top-0 right-0 left-[58px] h-[0.5px] bg-separator" /></If>
      <IconTile path={row().kind === "file" ? glyphs.file : row().kind === "text" ? glyphs.paste : glyphs.link} />
      <View class="flex-1 gap-1">
        <View class="flex-row items-center gap-2">
          <Text class="text-foreground text-[17px] font-semibold line-clamp-1 shrink">{name(row())}</Text>
          <If when={row().active}><Chip label={t.inUse} tone="ok" /></If>
          <If when={row().kind === "file"}><Chip label={t.fileTag} /></If>
        </View>
        <If when={used() !== null}>
          <UsageBar value={used()!} label={row().usage!} class="my-1 w-full" />
          <Text class="text-muted-foreground text-[13px]">{t.usage(row().usage!, row().expires)}</Text>
        </If>
        <Text class="text-muted-foreground text-[13px]">{meta()}</Text>
        <If when={row().state === "warning" || row().state === "broken"}>
          <Text class={row().state === "broken" ? "text-destructive text-[13px]" : "text-warning text-[13px]"}>
            {row().state === "broken" ? words.broken : words.warning}
          </Text>
        </If>
      </View>
      <View class="justify-center"><Glyph path={glyphs.forward} size={13} weight={2.6} color={token("faint")} /></View>
    </Button>;
  }

  return <View class="flex-1 bg-background">
    <CollapsingPage title={t.title} bottom={props.bottom} actions={
      <View class="flex-row gap-2">
        <GlassButton label={t.scanLabel} round onPress={() => void scan()}>
          <Glyph path={glyphs.scan} size={21} weight={2.1} color={token("foreground")} />
        </GlassButton>
        <GlassButton label={t.add} round onPress={() => adding.set(true)}>
          <Glyph path={glyphs.plus} size={22} weight={2.2} color={token("foreground")} />
        </GlassButton>
      </View>
    }>
      <ProviderAccounts add={props.addProvider} />
      <If when={!!error()}><Text class="text-destructive text-[13px] mx-5 -mt-3 mb-3">{error()}</Text></If>
      {/* With none yet, the section is the way to add one; files, nodes and the scanner are in the bar. */}
      <Group title={t.external} note={rows().length ? undefined : t.externalNote}>
        <If when={rows().length} else={<Cell title={t.link} accent onPress={() => sheet.set("link")} />}>
          <Each of={rows()}>{(row, index) => <Row row={row()} first={index() === 0} />}</Each>
        </If>
      </Group>
      {/* Overrides are written on a computer (D28); here they only show, and apply, when there is one. */}
      <If when={overrideStore.has(GLOBAL)}>
        <Group title={t.overrides} note={t.overridesPhone}>
          <Cell title={t.global} value={t.globalSet} tile={<IconTile path={glyphs.code} tint={token("tile-indigo")} />} />
        </Group>
      </If>
    </CollapsingPage>
    <LinkSheet open={sheet() === "link"} prefill={prefill()} close={() => { sheet.set(""); prefill.set(""); }} />
    <TextSheet open={sheet() === "text"} prefill={prefill()} close={() => { sheet.set(""); prefill.set(""); }} />
    {/* + offers the ways to add, as a bottom sheet rather than a pop-up menu. */}
    <OptionSheet open={adding()} onClose={() => adding.set(false)} onSelect={choose} cancel={t.cancel} options={[
      { id: "provider", label: t.provider, icon: glyphs.person },
      { id: "link", label: t.link, icon: glyphs.link },
      { id: "file", label: t.file, icon: glyphs.file },
      { id: "text", label: t.text, icon: glyphs.paste },
    ]} />
  </View>;
}

/** One external subscription, pushed from 订阅: what it holds, then everything done with it. */
export function SourcePage(props: { id: string; back: () => void; bottom: number }) {
  const store = subscriptionStore;
  const row = () => store.listSubscriptions().find(item => item.id === props.id) ?? null;
  const title = () => row() ? row()!.name || words.names[row()!.nameKey ?? 0] : "";
  const editing = signal(false);
  const removing = signal(false);
  const used = () => {
    const [value, total] = (row()?.usage ?? "").split("/").map(part => parseFloat(part));
    return total ? value / total * 100 : null;
  };
  const source = () => row()?.url ? row()!.url!.split("/")[2] : row()?.filename ?? "";
  const updated = () => !row() ? "" : row()!.state === "updating" ? words.updating : row()!.updated < 0 ? t.now : t.updated[row()!.updated] ?? "";
  return <View class="flex-1 bg-background">
    <CollapsingPage title={title()} back={props.back} bottom={props.bottom}>
      <If when={row()}>
        <Group note={row()!.state === "broken" ? words.broken : row()!.state === "warning" ? words.warning : undefined}>
          <If when={used() !== null}>
            <View class="px-4 py-3 gap-2">
              <UsageBar value={used()!} label={row()!.usage!} class="w-full" />
              <Text class="text-muted-foreground text-[13px]">{t.usage(row()!.usage!, row()!.expires)}</Text>
            </View>
          </If>
          <Cell title={t.nodesRow} value={words.nodes(row()!.nodes)} divider={used() !== null} />
          <Cell title={t.sourceRow} value={source()} divider />
          <Cell title={t.updatedRow} value={updated()} divider />
        </Group>
        <Group note={t.sourcePoolNote}>
          <Cell title={t.update} accent disabled={row()!.kind !== "link" || row()!.state === "updating"} onPress={() => void store.update(row()!)} />
          <Cell title={t.autoRow} divider trailing={<Toggle checked={row()!.autoUpdate !== false} label={t.autoRow} disabled={row()!.kind !== "link"}
            onChange={value => store.configure(row()!.id, { autoUpdate: value, inPool: row()!.inPool })} />} />
          <Cell title={t.pool} divider trailing={<Toggle checked={row()!.inPool !== false} label={t.pool}
            onChange={value => store.configure(row()!.id, { autoUpdate: row()!.autoUpdate, inPool: value })} />} />
        </Group>
        <Group>
          <Cell title={t.details} chevron onPress={() => editing.set(true)} />
          <If when={overrideStore.has(row()!.id)}>
            <Cell title={t.overrideRow} value={t.globalSet} divider />
          </If>
          <If when={row()!.url}><Cell title={t.copy} accent divider onPress={() => void store.copy(row()!.url!)} /></If>
        </Group>
        <Group><Cell title={t.remove} destructive onPress={() => removing.set(true)} /></Group>
      </If>
    </CollapsingPage>
    <EditSheet open={editing()} row={row()} close={() => editing.set(false)} />
    <ConfirmSheet open={removing()} icon={glyphs.trash} destructive confirm={t.deleteAction} cancel={t.cancel}
      title={t.deleteTitle(title())} message={row() ? t.deleteNote(row()!.nodes) : undefined}
      onClose={() => removing.set(false)} onConfirm={() => { removing.set(false); store.remove(props.id); props.back(); }} />
  </View>;
}

function Field(props: { label: string; value: string; placeholder?: string; onChange: (value: string) => void; divider?: boolean }) {
  return <View class="min-h-11 flex-row items-center gap-3 px-4">
    <If when={props.divider}><View class="absolute top-0 right-0 left-4 h-[0.5px] bg-separator" /></If>
    <Text class="text-foreground text-[17px]">{props.label}</Text>
    <Input class="flex-1 h-11 text-muted-foreground text-[17px] text-right" accessibilityLabel={props.label}
      value={props.value} placeholder={props.placeholder} onChange={({ value }) => props.onChange(value)} />
  </View>;
}

function LinkSheet(props: { open: boolean; prefill: string; close: () => void }) {
  const store = subscriptionStore;
  const url = signal("");
  const name = signal("");
  const auto = signal(true);
  const pool = signal(true);
  const busy = signal(false);
  const error = signal("");
  const interval = signal<Interval>("6h");
  const picking = signal(false);
  const intervals: Interval[] = ["1h", "6h", "12h", "24h"];
  const preview = () => store.previewLink(url().trim());
  effect(() => {
    if (props.open && props.prefill) url.set(props.prefill);
  });
  async function confirm() {
    busy.set(true);
    error.set("");
    try {
      await store.importFromLink(url().trim(), name().trim(), auto(), pool());
      url.set("");
      name.set("");
      props.close();
    } catch (failure) {
      error.set((failure as Error).message === "forbidden" ? words.forbidden : words.invalid);
    } finally {
      busy.set(false);
    }
  }
  async function pasteLink() {
    const value = (await store.paste())?.trim();
    if (value) url.set(value);
  }
  return <FormSheet open={props.open} title={t.linkTitle} onClose={props.close} onConfirm={confirm} busy={busy()} canConfirm={!!url().trim()}>
    <Scroll class="flex-1" contentClass="px-4 gap-3 pb-8">
      <View class="h-[52px] rounded-2xl bg-field flex-row items-center px-4 gap-2">
        <Input class="flex-1 h-[52px] text-foreground text-[15px]" accessibilityLabel={words.url} placeholder="https://"
          keyboardType="url" autoCapitalize="none" value={url()} onChange={({ value }) => url.set(value)} />
        <If when={!!url()} else={<PillButton label={t.pasteShort} icon={glyphs.paste} onPress={() => void pasteLink()} />}>
          <Button accessibilityLabel={t.clear} onPress={() => url.set("")} class="size-8 items-center justify-center active:opacity-60">
            <Glyph path={glyphs.close} size={14} weight={2.4} color={token("muted-foreground")} />
          </Button>
        </If>
      </View>
      <If when={preview()}>
        <View class="min-h-14 rounded-2xl px-4 py-2.5 flex-row gap-2 items-center bg-chip-on">
          <Glyph path={glyphs.check} size={16} weight={2.6} color={token("success")} />
          <Text class="text-success text-[14px] flex-1">{t.recognized(words.names[preview()!.nameKey], preview()!.nodes, preview()!.remaining, preview()!.expires)}</Text>
        </View>
      </If>
      <If when={!!error()}><Text class="text-destructive text-[13px]">{error()}</Text></If>
      <Group title={t.info} class="mx-0 mb-0 mt-2" note={t.linkNote}>
        <Field label={t.name} value={name()} placeholder={preview() ? words.names[preview()!.nameKey] : words.optional} onChange={value => name.set(value)} />
        <Cell title={t.automatic} divider trailing={<Toggle checked={auto()} label={t.automatic} onChange={value => auto.set(value)} />} />
        <Cell title={t.interval} value={t.intervals[interval()]} divider chevron={!picking()}
          onPress={() => picking.update(open => !open)} />
        <If when={picking()}>
          <Each of={intervals}>{item =>
            <Cell title={t.intervals[item()]} onPress={() => { interval.set(item()); picking.set(false); }}
              trailing={<If when={interval() === item()}><Glyph path={glyphs.check} size={18} weight={2.6} color={token("primary")} /></If>} />
          }</Each>
        </If>
        <Cell title={t.pool} divider trailing={<Toggle checked={pool()} label={t.pool} onChange={value => pool.set(value)} />} />
      </Group>
    </Scroll>
  </FormSheet>;
}

function TextSheet(props: { open: boolean; prefill: string; close: () => void }) {
  const store = subscriptionStore;
  const text = signal("");
  // The name typed in 保存为; until one is typed the field shows the default, in the app's language.
  const name = signal<string | null>(null);
  const busy = signal(false);
  const error = signal("");
  const found = () => store.inspectNodes(text());
  effect(() => {
    if (props.open && props.prefill) text.set(props.prefill);
  });
  async function paste() {
    const value = await store.paste();
    if (value) text.set(value);
  }
  async function confirm() {
    busy.set(true);
    error.set("");
    try {
      await store.importText(text(), (name() ?? "").trim() || t.imported);
      text.set("");
      props.close();
    } catch {
      error.set(words.unsupported);
    } finally {
      busy.set(false);
    }
  }
  return <FormSheet open={props.open} title={t.textTitle} onClose={props.close} onConfirm={confirm} busy={busy()} canConfirm={found().length > 0}>
    <Scroll class="flex-1" contentClass="px-4 gap-2.5 pb-8">
      <Text class="text-muted-foreground text-[13px] font-medium">{t.lines}</Text>
      {/* Paste sits in the box while it is empty; the scanner is the bar's (订阅's 扫一扫). */}
      <View>
        <Input multiline class="h-[148px] rounded-2xl bg-field px-4 py-3 text-foreground text-[13px] font-mono" accessibilityLabel={t.lines}
          autoCapitalize="none" value={text()} onChange={({ value }) => text.set(value)} />
        <If when={!text()}>
          <View class="absolute right-2.5 bottom-2.5"><PillButton label={t.pasteShort} icon={glyphs.paste} onPress={paste} /></View>
        </If>
      </View>
      <If when={found().length > 0}>
        <Group title={t.found(found().length)} class="mx-0 mb-0 mt-3">
          <Each of={found()}>{(label, index) => {
            const [title, protocol] = label().split(" · ");
            return <Cell title={title} note={protocol} divider={index() > 0}
              tile={<If when={flagOf(title)} else={<IconTile path={glyphs.link} />}><Flag code={flagOf(title)!} size={30} ring={token("flag-ring")} /></If>}
              trailing={<Glyph path={glyphs.check} size={16} weight={2.6} color={token("success")} />} />;
          }}</Each>
        </Group>
      </If>
      <If when={!!error()}><Text class="text-destructive text-[13px]">{error()}</Text></If>
      <Group class="mx-0 mb-0 mt-3" note={t.staticNote}>
        <Field label={t.saveAs} value={name() ?? t.imported} onChange={value => name.set(value)} />
      </Group>
    </Scroll>
  </FormSheet>;
}

function EditSheet(props: { open: boolean; row: Source | null; close: () => void }) {
  const store = subscriptionStore;
  const name = signal("");
  const url = signal("");
  const error = signal("");
  effect(() => {
    const row = props.row;
    if (!row) return;
    // Untracked: a change of language must not reset what is being edited.
    name.set(row.name || untracked(() => words.names[row.nameKey ?? 0]));
    url.set(row.url ?? "");
    error.set("");
  });
  function confirm() {
    if (!props.row) return;
    try {
      store.edit(props.row.id, name().trim(), props.row.url === undefined ? undefined : url().trim());
      props.close();
    } catch (failure) {
      error.set((failure as Error).message === "required" ? words.required : words.invalid);
    }
  }
  return <FormSheet open={props.open} title={t.editing} onClose={props.close} onConfirm={confirm}>
    <View class="px-4 gap-3">
      <Group class="mx-0 mb-0" note={props.row?.url ? words.hint : undefined}>
        <Field label={t.name} value={name()} onChange={value => name.set(value)} />
        <If when={props.row?.url !== undefined}>
          <Field label={t.address} value={url()} onChange={value => url.set(value)} divider />
        </If>
      </Group>
      <If when={!!error()}><Text class="text-destructive text-[13px]">{error()}</Text></If>
    </View>
  </FormSheet>;
}
