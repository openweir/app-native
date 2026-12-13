import { effect, host, Scroll, signal, Text, token, View } from "nsh";
import { Button, ContextMenu, Input, MenuButton, type MenuButtonItem } from "nsh/base";
import { Glyph } from "../../ui/Controls";
import { Flag, type FlagCode } from "../../ui/Flag";
import { Cell, Chip, CollapsingPage, ConfirmSheet, FormSheet, GlassButton, GlassMenu, glyphs, Group, IconTile, PillButton, Toggle, UsageBar } from "../../ui/Mobile";
import type { Source } from "../fixtures/subscriptions";
import { subscriptionStore } from "../state/subscriptions";
import { subscriptionStrings } from "../strings/subscriptions";
import { ProviderAccounts } from "./Account";
import { zh as home } from "../zh";

// The phone 订阅 tab (iOS 订阅 board, with 账号 merged in: D23): the provider accounts, then the external subscriptions
// added from a link, a file or pasted nodes; each row's ⋯ and long press offer the same system
// menu; deleting asks with the system's action sheet. Overrides are read-only in v1 (D18).

const words = subscriptionStrings.zh;
const t = {
  title: "订阅", count: (count: number) => `${count} 份外部订阅`, external: "外部订阅",
  link: "从链接导入…", file: "导入文件…", text: "导入节点…", add: "添加",
  inUse: "使用中", fileTag: "文件", overrides: "覆写", global: "全局覆写", globalNote: "两种分流方式都生效 · 未设置",
  overridesNote: "覆写在后续版本开放编辑；从旧版备份导入的覆写照常生效",
  usage: (usage: string, expires?: string) => expires ? `${usage} · ${expires} 到期` : usage,
  updated: ["2 小时前更新", "昨天 22:10 更新", "12 月 1 日更新"], now: "刚刚更新",
  pool: "加入节点池", outside: "不加入节点池", poolNote: "「我的方案」可以用它的节点",
  edit: "编辑信息…", update: "更新", auto: "自动更新 · 每 6 小时", copy: "复制订阅链接", remove: "删除",
  deleteTitle: (name: string) => `删除订阅「${name}」？`, deleteAction: "删除订阅", cancel: "取消",
  deleteNote: (count: number) => `${count} 个节点会从本机移除；正在使用时会先断开。使用它的规则会改用「我的方案」`,
  info: "信息", name: "名称", interval: "更新间隔", every: "每 6 小时",
  recognized: (name: string, nodes: number, remaining: number, expires: string) => `已识别：${name} · ${nodes} 个节点 · 剩余 ${remaining} GB · ${expires} 到期`,
  formats: "支持 Clash、sing-box 与通用 Base64 订阅；也可以从剪贴板粘贴或扫二维码",
  lines: "粘贴分享链接，一行一个", paste: "从剪贴板粘贴", scan: "扫码", found: (count: number) => `已识别 ${count} 个节点`,
  saveAs: "保存为", imported: "导入的节点", staticNote: "导入的节点是一份不会自动更新的订阅，可以随时再往里添加",
  editing: "编辑订阅信息", address: "订阅地址", scanLabel: "扫码添加",
};

const cities: Record<string, FlagCode> = { 香港: "HK", 东京: "JP", 新加坡: "SG", 台北: "TW", 洛杉矶: "US" };
const flagOf = (label: string) => cities[Object.keys(cities).find(city => label.startsWith(city)) ?? ""] ?? null;

export function PhoneSubscriptions(props: { bottom: number; addProvider: () => void }) {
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
  // The subscription asked about in the delete sheet.
  const removing = signal<Source | null>(null);
  function remove(row: Source) {
    removing.set(row);
  }
  function rowItems(row: Source): MenuButtonItem[] {
    return [
      { id: "edit", label: t.edit, icon: "pencil" },
      { id: "update", label: t.update, icon: "arrow.clockwise", disabled: row.kind !== "link" },
      { id: "auto", label: t.auto, icon: "clock", checked: row.autoUpdate !== false, disabled: row.kind !== "link" },
      { id: "copy", label: t.copy, icon: "doc.on.doc", disabled: !row.url },
      { id: "pool", label: t.pool, icon: "square.stack.3d.up", checked: row.inPool !== false },
      { id: "danger", label: "", inline: true, items: [{ id: "delete", label: t.remove, icon: "trash", destructive: true }] },
    ];
  }
  function act(row: Source, id: string) {
    if (id === "edit") {
      editing.set(row);
      sheet.set("edit");
    } else if (id === "update") void store.update(row);
    else if (id === "auto") store.configure(row.id, { autoUpdate: row.autoUpdate === false, inPool: row.inPool });
    else if (id === "copy" && row.url) void store.copy(row.url);
    else if (id === "pool") store.configure(row.id, { autoUpdate: row.autoUpdate, inPool: row.inPool === false });
    else if (id === "delete") void remove(row);
  }

  function Row(props: { row: Source; first: boolean }) {
    const row = () => props.row;
    const used = () => {
      const [value, total] = (row().usage ?? "").split("/").map(part => parseFloat(part));
      return total ? value / total * 100 : null;
    };
    const updated = () => row().state === "updating" ? words.updating : row().updated < 0 ? t.now : t.updated[row().updated] ?? "";
    const host = () => row().url ? row().url!.split("/")[2] : row().filename ?? "";
    const meta = () => [updated(), host(), home.count(row().nodes), row().inPool === false ? t.outside : ""].filter(Boolean).join(" · ");
    const content = <View class="flex-row gap-3 pl-4 pr-3 py-3.5 bg-list">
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
      <MenuButton accessibilityLabel={`「${name(row())}」的${words.more}`} title={name(row())} items={rowItems(row())}
        onSelect={({ id }) => act(row(), id)} class="size-8 rounded-full bg-field items-center justify-center">
        <Glyph path={glyphs.more} size={18} weight={3} color={token("muted-foreground")} />
      </MenuButton>
    </View>;
    return <ContextMenu trigger={content} items={rowItems(row())} onSelect={({ id }) => act(row(), id)} />;
  }

  return <View class="flex-1 bg-background">
    <CollapsingPage title={t.title} subtitle={t.count(rows().length)} bottom={props.bottom} actions={
      <View class="flex-row gap-2">
        <GlassButton label={t.scanLabel} round onPress={() => void scan()}>
          <Glyph path={glyphs.scan} size={21} weight={2.1} color={token("foreground")} />
        </GlassButton>
        <GlassMenu label={t.add} round onSelect={choose} items={[
        { id: "provider", label: "添加服务商…", icon: "person.crop.circle.badge.plus" },
        { id: "imports", label: "外部订阅", inline: true, items: [
        { id: "link", label: t.link, icon: "link" },
        { id: "file", label: t.file, icon: "doc" },
        { id: "text", label: t.text, icon: "doc.on.clipboard" },
        ] },
      ]}>
          <Glyph path={glyphs.plus} size={22} weight={2.2} color={token("foreground")} />
        </GlassMenu>
      </View>
    }>
      <ProviderAccounts add={props.addProvider} />
      <If when={!!error()}><Text class="text-destructive text-[13px] mx-5 -mt-3 mb-3">{error()}</Text></If>
      <Group title={t.external}>
        <Each of={rows()}>{(row, index) => <Row row={row()} first={index() === 0} />}</Each>
      </Group>
      <Group title={t.overrides} note={t.overridesNote}>
        <Cell title={t.global} note={t.globalNote} tile={<IconTile path={glyphs.code} tint={token("primary")} size={40} />} />
      </Group>
    </CollapsingPage>
    <LinkSheet open={sheet() === "link"} prefill={prefill()} close={() => { sheet.set(""); prefill.set(""); }} />
    <TextSheet open={sheet() === "text"} prefill={prefill()} close={() => { sheet.set(""); prefill.set(""); }} />
    <EditSheet open={sheet() === "edit"} row={editing()} close={() => sheet.set("")} />
    <ConfirmSheet open={!!removing()} icon={glyphs.trash} destructive confirm={t.deleteAction} cancel={t.cancel}
      title={removing() ? t.deleteTitle(name(removing()!)) : ""} message={removing() ? t.deleteNote(removing()!.nodes) : undefined}
      onClose={() => removing.set(null)} onConfirm={() => { const row = removing(); removing.set(null); if (row) store.remove(row.id); }} />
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
  const interval = signal("6h");
  const picking = signal(false);
  const intervals = [{ id: "1h", label: "每 1 小时" }, { id: "6h", label: t.every }, { id: "12h", label: "每 12 小时" }, { id: "24h", label: "每天" }];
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
  return <FormSheet open={props.open} title={words.link} onClose={props.close} onConfirm={confirm} busy={busy()} canConfirm={!!url().trim()}>
    <Scroll class="flex-1" contentClass="px-4 gap-3 pb-8">
      <View class="h-[52px] rounded-2xl bg-field flex-row items-center px-4 gap-2">
        <Input class="flex-1 h-[52px] text-foreground text-[15px]" accessibilityLabel={words.url} placeholder="https://"
          keyboardType="url" autoCapitalize="none" value={url()} onChange={({ value }) => url.set(value)} />
        <If when={!!url()}>
          <Button accessibilityLabel={words.cancel} onPress={() => url.set("")} class="size-8 items-center justify-center active:opacity-60">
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
      <Group title={t.info} class="mx-0 mb-0 mt-2" note={`${t.poolNote}。${t.formats}`}>
        <Field label={t.name} value={name()} placeholder={preview() ? words.names[preview()!.nameKey] : words.optional} onChange={value => name.set(value)} />
        <Cell title={words.auto} divider trailing={<Toggle checked={auto()} label={words.auto} onChange={value => auto.set(value)} />} />
        <Cell title={t.interval} value={intervals.find(item => item.id === interval())!.label} divider chevron={!picking()}
          onPress={() => picking.update(open => !open)} />
        <If when={picking()}>
          <Each of={intervals}>{item =>
            <Cell title={item().label} onPress={() => { interval.set(item().id); picking.set(false); }}
              trailing={<If when={interval() === item().id}><Glyph path={glyphs.check} size={18} weight={2.6} color={token("primary")} /></If>} />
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
  const name = signal(t.imported);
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
      await store.importText(text(), name().trim() || t.imported);
      text.set("");
      props.close();
    } catch {
      error.set(words.unsupported);
    } finally {
      busy.set(false);
    }
  }
  return <FormSheet open={props.open} title={words.text} onClose={props.close} onConfirm={confirm} busy={busy()} canConfirm={found().length > 0}>
    <Scroll class="flex-1" contentClass="px-4 gap-2.5 pb-8">
      <Text class="text-muted-foreground text-[13px] font-medium">{t.lines}</Text>
      <Input multiline class="h-[148px] rounded-2xl bg-muted px-4 py-3 text-foreground text-[13px] font-mono" accessibilityLabel={t.lines}
        autoCapitalize="none" value={text()} onChange={({ value }) => text.set(value)} />
      <View class="flex-row gap-2">
        <PillButton label={t.paste} icon={glyphs.paste} onPress={paste} />
        <PillButton label={t.scan} icon={glyphs.scan} onPress={() => void host.call("scanCode", null, { timeout: 0 }).then(value => { if (value) text.set(String(value)); }, () => text.set(store.scan(true)))} />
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
        <Field label={t.saveAs} value={name()} onChange={value => name.set(value)} />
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
    name.set(row.name || words.names[row.nameKey ?? 0]);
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
