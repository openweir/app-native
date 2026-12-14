import { effect, Image, platform, Scroll, signal, Text, token, View } from "nsh";
import { Button, Input } from "nsh/base";
import { Glyph } from "../../ui/Controls";
import { BackButton, BarIcon, CardAction, InBar, RowDivider, Cell, Chip, type ChipTone, CollapsingPage, ConfirmSheet, DetailRoot, GlassButton, GlassGroup, glyphs, Group, IconTile, ModeSwitch, PageInsets, UsageBar, RadioMark } from "../../ui/Mobile";
import type { AccountData, Entitlement, Provider } from "../fixtures/account";
import { accountStore, usable } from "../state/account";
import { accountStrings, phoneAccountStrings } from "../strings/account";
import { business, BusinessError } from "../live";
import { bilingual } from "../strings/feedback";

// The phone 账号 tab (iOS 账号与登录 board): one section per provider account — its current plan
// (usage, reset, expiry, devices), its subscriptions, account and security links on the provider's
// site, signing out — and, with no account, the provider directory and the sign-in flow. Nothing
// is bought in the app (D10). Every text is read through the bilingual tables in a binding, so it
// follows the app's language.

const w = bilingual(accountStrings);
const t = bilingual(phoneAccountStrings);
const tones: Record<Entitlement["status"], ChipTone> = { valid: "ok", high: "warn", expiring: "warn", expired: "bad", disabled: "bad", reauth: "warn" };
const status = (sub: Entitlement) => sub.status === "high" ? t.high(Math.round(sub.used / sub.total * 100)) : (w as Record<string, unknown>)[sub.status] as string ?? w.valid;
const used = (sub: Entitlement) => t.used(sub.used, sub.total, sub.expires);
const planName = (sub: Entitlement) => sub.localName ?? sub.name ?? w.names[sub.id] ?? w.names[0];
/** Expired subscriptions are not listed: nothing can be done with them in the app (D10). */
const listed = (account: AccountData) => account.subscriptions.filter(sub => sub.status !== "expired");
// The samples are dated against a fixed day; the business layer's against today.
const daysLeft = (date: string) => Math.max(0, Math.round((Date.parse(date) - (business() ? Date.now() : Date.parse("2026-12-11"))) / 86400000));
/** A refusal's text: the business layer's own words (D142), or the form's for a sample check. */
const refusal = (failure: unknown, fallback: string) => failure instanceof BusinessError ? failure.message : fallback;

/** Where the sign-in flow is: the provider being signed in to and the address used. */
export const signInFlow = { provider: signal<Provider | null>(null), email: signal(""), account: signal<AccountData | null>(null) };

export type AccountRoute = "providers" | "signin" | "twofactor" | "choose" | "settings";

/** A provider's logo. `round` sets it beside a list of flags (D59): no ring or background, the logo
 * spanning the flags' width (the cloud's 76 of its 100 units), or its initial as tall. */
export function ProviderLogo(props: { provider: Provider; size?: number; round?: boolean }) {
  const size = () => props.size ?? 44;
  // Its own image when the business layer has it (state/logos.ts): the initial or mark stays until it has
  // loaded, and comes back if it fails.
  const failed = signal<string | null>(null);
  const loaded = signal<string | null>(null);
  const image = () => props.provider.logo && failed() !== props.provider.logo ? props.provider.logo : undefined;
  const shown = () => !!image() && loaded() === image();
  return <View style={{ width: size(), height: size() }}>
  <If when={image()}>
    <Image src={image()!} onLoad={() => loaded.set(props.provider.logo ?? null)} onError={() => failed.set(props.provider.logo ?? null)} class="absolute inset-0"
      style={{ width: size(), height: size(), borderRadius: props.round ? 0 : size() * 0.22, objectFit: "contain", opacity: shown() ? 1 : 0 }} />
  </If>
  <If when={!shown()}>
  <If when={!props.round} else={
    <View class="items-center justify-center" style={{ width: size(), height: size() }}>
      <If when={props.provider.host === "cloud.example"} else={
        <Text class="text-foreground font-semibold" style={{ fontSize: size() * 0.9 }}>{props.provider.name.slice(0, 1)}</Text>
      }>
        <Glyph path={glyphs.cloud} box={100} fill size={Math.round(size() * 100 / 76)} color={token("foreground")} />
      </If>
    </View>
  }>
  <If when={props.provider.host === "cloud.example"} else={
    <View class="rounded-xl bg-field items-center justify-center" style={{ width: size(), height: size() }}>
      <Text class="text-muted-foreground font-semibold" style={{ fontSize: size() * 0.42 }}>{props.provider.name.slice(0, 1)}</Text>
    </View>
  }>
    <View class="items-center justify-center" style={{ width: size(), height: size() }}>
      <Glyph path={glyphs.cloud} box={100} fill size={size()} color={token("foreground")} />
    </View>
  </If>
  </If>
  </If>
  </View>;
}

const android = platform.os === "android";

function Header(props: { title?: string; subtitle?: string; back?: () => void; settings?: () => void }) {
  // Inside the page's insets (D185), the row on the first row as the other pages' (D182; iOS's at the insets' top + 4).
  const insets = PageInsets();
  const edges = () => ({ marginTop: insets.top() + (android ? 0 : 4), marginLeft: insets.left(), marginRight: insets.right() });
  const besideList = DetailRoot();
  // Android: a small top app bar, the arrow and the title (title large) at its start (D100).
  if (android) return <View class="h-16 flex-row items-center px-1" style={edges()}>
    <InBar.Provider value={true}>
      {/* Beside the list it was opened from (a tablet's detail pane, D186), the list is its way back: no arrow. */}
      <If when={props.back && !besideList()} else={<View class={besideList() ? "w-2" : "size-12"} />}><BackButton onPress={() => props.back?.()} /></If>
      <View class="flex-1 ml-1">
        <If when={props.title}><Text class="text-foreground text-[22px] leading-7 line-clamp-1" role="header">{props.title!}</Text></If>
        <If when={props.subtitle}><Text class="text-muted-foreground text-[12px] line-clamp-1">{props.subtitle!}</Text></If>
      </View>
      <If when={props.settings}>
        <GlassButton label={t.settings} round onPress={() => props.settings?.()}><Glyph path={glyphs.gear} size={24} weight={2} color={token("foreground")} /></GlassButton>
      </If>
    </InBar.Provider>
  </View>;
  return <View class="flex-row items-center justify-between px-4 h-11" style={edges()}>
    <If when={props.back} else={<View class="size-11" />}>
      <GlassButton label={w.back} round onPress={() => props.back?.()}><Glyph path={glyphs.back} size={22} weight={2.2} color={token("foreground")} /></GlassButton>
    </If>
    <If when={props.title}>
      <View class="absolute left-16 right-16 items-center">
        <Text class="text-foreground text-[17px] font-semibold">{props.title!}</Text>
        <If when={props.subtitle}><Text class="text-muted-foreground text-[12px] line-clamp-1">{props.subtitle!}</Text></If>
      </View>
    </If>
    <If when={props.settings}>
      <GlassButton label={t.settings} round onPress={() => props.settings?.()}><Glyph path={glyphs.gear} size={22} weight={2} color={token("foreground")} /></GlassButton>
    </If>
  </View>;
}

export function PhoneAccount(props: { bottom: number; push: (route: AccountRoute) => void; subscriptions: () => void }) {
  const accounts = () => accountStore.listAccounts();
  const open = signal<string | null>(accounts().length === 1 ? accounts()[0].provider.host : null);
  const actions = <GlassGroup>
    <BarIcon label={t.add} path={glyphs.plus} weight={2.2} onPress={() => props.push("providers")} />
    <BarIcon label={t.settings} path={glyphs.gear} weight={2} onPress={() => props.push("settings")} />
  </GlassGroup>;
  return <If when={accounts().length > 0} else={<Directory root bottom={props.bottom} push={props.push} subscriptions={props.subscriptions} />}>
    <CollapsingPage title={w.title} bottom={props.bottom} actions={actions}>
      <Each of={accounts()}>{account =>
        <ProviderCard account={account()} open={open() === account().provider.host}
          toggle={() => open.set(open() === account().provider.host ? null : account().provider.host)}
          signInAgain={() => { signInFlow.provider.set(account().provider); signInFlow.email.set(account().email); props.push("signin"); }} />
      }</Each>
    </CollapsingPage>
  </If>;
}

/** The provider accounts at the top of 订阅: one card each, or a prompt to sign in to one. */
export function ProviderAccounts(props: { add: () => void }) {
  const accounts = () => accountStore.listAccounts();
  const open = signal<string | null>(accounts().length === 1 ? accounts()[0].provider.host : null);
  return <If when={accounts().length > 0} else={
    <Button accessibilityLabel={t.login} onPress={props.add} class="mx-4 mb-5 rounded-2xl bg-list px-4 py-3.5 flex-row items-center gap-3 active:bg-foreground/5">
      <IconTile path={glyphs.person} tint={token("primary")} size={40} />
      <View class="flex-1">
        <Text class="text-foreground text-[17px] font-semibold">{t.login}</Text>
        <Text class="text-muted-foreground text-[13px]">{w.intro}</Text>
      </View>
      <Glyph path={glyphs.forward} size={14} weight={2.4} color={token("faint")} />
    </Button>
  }>
    <Text class="text-muted-foreground text-[13px] mx-8 mb-1.5">{t.providers}</Text>
    <Each of={accounts()}>{account =>
      <ProviderCard account={account()} open={open() === account().provider.host}
        toggle={() => open.set(open() === account().provider.host ? null : account().provider.host)} />
    }</Each>
    <View class="h-2" />
  </If>;
}

/** One card per provider account. Closed: who it is and the plan in use with its usage. Open: the
 * plan's reset, expiry and devices as three tiles, the other subscriptions to switch to, then the
 * provider's user centre (password, two-step and devices live there), refresh and sign out. */
export function ProviderCard(props: { account: AccountData; open: boolean; toggle: () => void; /** An expired sign-in's way back in (D178). */ signInAgain?: () => void }) {
  const account = () => props.account;
  const current = () => account().subscriptions.find(sub => sub.id === account().current) ?? null;
  const busy = signal(false);
  // Signing out is asked in a bottom sheet.
  const leaving = signal(false);
  function signOut() {
    leaving.set(true);
  }
  async function refresh() {
    busy.set(true);
    try { await accountStore.refresh(account().provider.host); } finally { busy.set(false); }
  }
  const site = (section: "profile") => void accountStore.openProvider(account().provider, section).catch(() => {});
  const short = (date: string) => date.length === 10 ? date.slice(5) : date;
  return <View class="mx-4 mb-3 rounded-2xl overflow-hidden bg-list">
    <ConfirmSheet open={leaving()} icon={glyphs.logout} destructive confirm={t.logout} cancel={w.cancel}
      title={w.confirm(account().provider.name)} message={w.remove(account().email, account().subscriptions.length)}
      onClose={() => leaving.set(false)} onConfirm={() => { leaving.set(false); accountStore.signOut(account().provider.host); }} />
    <Button accessibilityLabel={t.pair(account().provider.name, account().email)} expanded={props.open} onPress={props.toggle}
      class="px-4 pt-3.5 pb-3.5 gap-3 active:bg-foreground/5">
      <View class="flex-row items-center gap-3">
        <ProviderLogo provider={account().provider} size={40} />
        <View class="flex-1">
          <Text class="text-foreground text-[17px] font-semibold">{account().provider.name}</Text>
          <Text class="text-muted-foreground text-[13px] line-clamp-1">{busy() ? w.refreshing : account().email}</Text>
        </View>
        <Glyph path={props.open ? glyphs.up : glyphs.down} size={14} weight={2.6} color={token("faint")} />
      </View>
      <If when={current()} else={<Text class="text-muted-foreground text-[13px]">{account().subscriptions.length ? w.choose : w.empty}</Text>}>
        <View class="gap-2">
          <View class="flex-row items-center gap-2">
            <Text class="text-foreground text-[15px] font-semibold">{planName(current()!)}</Text>
            <Chip label={status(current()!)} tone={tones[current()!.status]} />
            <Text class="text-[13px] ml-auto">
              <Text class="text-foreground font-semibold">{`${current()!.used}`}</Text>
              <Text class="text-muted-foreground">{` / ${current()!.total} GB`}</Text>
            </Text>
          </View>
          <UsageBar value={current()!.total ? current()!.used / current()!.total * 100 : 0} label={w.usage} />
        </View>
      </If>
    </Button>
    <If when={account().reauth && props.signInAgain}>
      <View class="px-4 pb-3.5"><CardAction variant="tinted" label={t.signInAgain} onPress={() => props.signInAgain?.()} /></View>
    </If>

    <If when={props.open}>
      <View class="px-4 pb-4 gap-4">
        <If when={current()}>
          <View class="flex-row gap-2">
            {/* What the provider doesn't say (a reset day, the devices online) has no tile (D145). */}
            <If when={current()!.reset}><Stat label={w.reset} value={short(current()!.reset)} note={t.days(daysLeft(current()!.reset))} /></If>
            <Stat label={w.expiry} value={current()!.expires ? short(current()!.expires) : "∞"} note={current()!.expires ? t.days(daysLeft(current()!.expires)) : undefined} />
            <If when={account().limit}><Stat label={w.devices} value={`${account().online} / ${account().limit}`} note={w.online} /></If>
          </View>
        </If>
        <If when={listed(account()).length > 1}>
          <View class="gap-1">
            <Text class="text-muted-foreground text-[13px] font-medium mb-1">{t.allCount(listed(account()).length)}</Text>
            <Each of={listed(account())}>{sub => {
              const chosen = () => account().current === sub().id;
              return <Button accessibilityLabel={t.pair(planName(sub()), status(sub()))} role="radio" selected={chosen()} disabled={!usable(sub())}
                onPress={() => accountStore.choose(account().provider.host, sub().id)}
                class="flex-row items-center gap-3 py-2 rounded-xl active:bg-foreground/5 disabled:opacity-50">
                <View class="flex-1">
                  <Text class="text-foreground text-[15px]" style={{ fontWeight: chosen() ? "600" : "400" }}>{planName(sub())}</Text>
                  <Text class="text-muted-foreground text-[12px]">{sub().total ? used(sub()) : t.trial(sub().expires)}</Text>
                </View>
                <Chip label={chosen() ? w.active : status(sub())} tone={chosen() ? "ok" : tones[sub().status]} />
                <RadioMark checked={chosen()} />
              </Button>;
            }}</Each>
          </View>
        </If>
        <View class="flex-row gap-2">
          <SmallAction label={t.profile} icon={glyphs.external} onPress={() => site("profile")} />
          <SmallAction label={busy() ? w.refreshing : w.refresh} icon={glyphs.refresh} onPress={() => void refresh()} />
          <SmallAction label={t.logout} icon={glyphs.logout} destructive onPress={() => void signOut()} />
        </View>
      </View>
    </If>
  </View>;
}

/** A small figure with its label, for the three facts of a plan. */
function Stat(props: { label: string; value: string; note?: string }) {
  return <View class="flex-1 rounded-xl bg-field px-3 py-2 gap-0.5">
    <Text class="text-muted-foreground text-[12px]">{props.label}</Text>
    <Text class="text-foreground text-[16px] font-semibold">{props.value}</Text>
    <If when={props.note}><Text class="text-muted-foreground text-[11px]">{props.note!}</Text></If>
  </View>;
}

function SmallAction(props: { label: string; icon: string; onPress: () => void; destructive?: boolean }) {
  return <Button accessibilityLabel={props.label} onPress={props.onPress}
    class="flex-1 h-10 rounded-xl bg-field flex-row items-center justify-center gap-1.5 active:opacity-70">
    <Glyph path={props.icon} size={16} weight={2.2} color={token(props.destructive ? "destructive" : "foreground")} />
    <Text class={props.destructive ? "text-destructive text-[15px] font-medium" : "text-foreground text-[15px] font-medium"}>{props.label}</Text>
  </Button>;
}

/** The provider directory: the root of the tab without an account, or 添加服务商 with one. */
export function Directory(props: { root?: boolean; bottom: number; push: (route: AccountRoute) => void; back?: () => void; subscriptions?: () => void }) {
  const insets = PageInsets();
  const list = signal<Provider[] | null>(null);
  const failed = signal(false);
  const query = signal("");
  const manual = signal(false);
  const address = signal("");
  const checking = signal(false);
  const error = signal("");
  async function load() {
    failed.set(false);
    list.set(null);
    try { list.set(await accountStore.listProviders()); } catch { failed.set(true); manual.set(true); }
  }
  void load();
  const added = (provider: Provider) => accountStore.listAccounts().some(account => account.provider.host === provider.host);
  const shown = () => (list() ?? []).filter(provider => `${provider.name}${provider.host}`.toLowerCase().includes(query().trim().toLowerCase()));
  function start(provider: Provider) {
    signInFlow.provider.set(provider);
    props.push("signin");
  }
  async function verify() {
    checking.set(true);
    error.set("");
    try { start(await accountStore.verifyProvider(address())); }
    catch (failure) { error.set(refusal(failure, (failure as Error).message === "added" ? w.added : w.invalid)); }
    finally { checking.set(false); }
  }
  const body = <>
      <If when={props.root}><Text class="text-muted-foreground text-[13px] mx-5 -mt-1 mb-4">{w.intro}</Text></If>
      <If when={failed()}>
        <View class="mx-4 mb-3 mt-2 rounded-2xl px-4 py-3 flex-row items-center gap-3 bg-destructive/15">
          <Glyph path={glyphs.alert} size={18} weight={2.2} color={token("destructive")} />
          <Text class="text-foreground text-[14px] flex-1">{w.failed}</Text>
          <Button accessibilityLabel={w.retry} onPress={() => void load()} class="h-8 px-3 rounded-full bg-field justify-center active:opacity-75">
            <Text class="text-foreground text-[14px] font-semibold">{w.retry}</Text>
          </Button>
        </View>
      </If>
      <If when={!failed()}>
        <View class="mx-4 mb-4 mt-2 h-9 rounded-full bg-field flex-row items-center pl-3 gap-2">
          <Glyph path={glyphs.search} size={17} weight={2.2} color={token("muted-foreground")} />
          <Input class="flex-1 h-9 text-foreground text-[17px]" style={{ placeholderColor: token("faint") }} accessibilityLabel={w.search} placeholder={w.search}
            value={query()} onChange={({ value }) => query.set(value)} />
        </View>
        <Group title={list() ? t.builtin(list()!.length) : w.loading} note={t.listNote}>
          <If when={list()} else={
            <Each of={[0, 1, 2]}>{index =>
              <View class="flex-row items-center gap-3 px-4 h-14">
                <If when={index() > 0}><View class="absolute top-0 left-4 right-4 h-[0.5px] bg-separator" /></If>
                <View class="size-9 rounded-xl bg-field" />
                <View class="gap-1.5"><View class="h-3 w-28 rounded bg-field" /><View class="h-2.5 w-20 rounded bg-field" /></View>
              </View>
            }</Each>
          }>
            <Each of={shown()}>{(provider, index) =>
              <Button accessibilityLabel={t.pair(provider().name, provider().host)} disabled={added(provider())} onPress={() => start(provider())}
                android={{ ripple: {} }} class={`flex-row items-center gap-3 px-4 ${android ? "min-h-16" : "h-14 active:bg-foreground/5"} disabled:opacity-50`}>
                <If when={index() > 0}><RowDivider left={64} /></If>
                <ProviderLogo provider={provider()} size={36} />
                <View class="flex-1">
                  <Text class="text-foreground text-[17px]">{provider().name}</Text>
                  <Text class="text-muted-foreground text-[13px]">{provider().host}</Text>
                </View>
                {/* Android's lists draw no chevrons (D101). */}
                <If when={added(provider())} else={<If when={!android}><Glyph path={glyphs.forward} size={14} weight={2.4} color={token("faint")} /></If>}>
                  <Text class="text-muted-foreground text-[13px]">{w.added}</Text>
                </If>
              </Button>
            }</Each>
            <If when={!shown().length}><Cell title={w.none} /></If>
          </If>
        </Group>
      </If>
      <Group title={failed() ? t.address : t.missing} note={props.root ? t.noAccount : undefined}>
        <If when={manual()} else={
          <Cell title={t.manual} tile={<IconTile path={glyphs.pencil} />} chevron onPress={() => manual.set(true)} />
        }>
          <View class="px-4 py-3 gap-2.5">
            <Input class="h-11 rounded-xl bg-field px-3 text-foreground text-[15px] font-mono" style={{ placeholderColor: token("faint") }} accessibilityLabel={t.address}
              placeholder="https://panel.example.com" keyboardType="url" autoCapitalize="none" value={address()} onChange={({ value }) => address.set(value)} />
            <If when={!!error()}><Text class="text-destructive text-[13px]">{error()}</Text></If>
            <CardAction variant="primary" label={checking() ? t.verifying : t.validate} busy={checking()} disabled={!address().trim() || checking()} onPress={() => void verify()} />
          </View>
        </If>
      </Group>
      <If when={props.root && props.subscriptions}>
        <Group><Cell title={t.link} tile={<IconTile path={glyphs.link} tint={token("primary")} />} chevron onPress={() => props.subscriptions?.()} /></Group>
      </If>
  </>;
  return <If when={props.root} else={
    <View class="flex-1 bg-background">
      <Header title={t.add} back={props.back} />
      <Scroll class="flex-1" contentStyle={{ paddingBottom: props.bottom + 16, paddingLeft: insets.left(), paddingRight: insets.right() }}>{body}</Scroll>
    </View>
  }>
    <CollapsingPage title={w.title} bottom={props.bottom}
      actions={<GlassButton label={t.settings} round onPress={() => props.push("settings")}><Glyph path={glyphs.gear} size={22} weight={2} color={token("foreground")} /></GlassButton>}>
      {body}
    </CollapsingPage>
  </If>;
}

/** Asks before a sign-in replaces the account already signed in to the provider (D178): the store's
 * sign-in asks through `ask`, and `sheet` is the question on the page. */
function createReplaceQuestion() {
  const asking = signal<{ old: string; answer: (yes: boolean) => void } | null>(null);
  const ask = (old: string) => new Promise<boolean>(resolve => asking.set({ old, answer: resolve }));
  const answer = (yes: boolean) => { const open = asking(); asking.set(null); open?.answer(yes); };
  const sheet = (now: () => string) => <ConfirmSheet open={!!asking()} icon={glyphs.person} destructive confirm={t.replace} cancel={w.cancel}
    title={t.replaceTitle} message={asking() ? t.replaceMessage(asking()!.old, now()) : ""}
    onClose={() => answer(false)} onConfirm={() => answer(true)} />;
  return { ask, sheet };
}

export function SignIn(props: { back: () => void; push: (route: AccountRoute) => void; done: () => void; bottom: number }) {
  const insets = PageInsets();
  const provider = () => signInFlow.provider() ?? accountStore.listAccounts()[0]?.provider;
  const method = signal<"password" | "emailCode">("password");
  const email = signal(signInFlow.email());
  const secret = signal("");
  const reveal = signal(false);
  const busy = signal(false);
  const error = signal("");
  const sentFor = signal(0);
  const replacing = createReplaceQuestion();
  const emailError = () => error() === "badEmail" ? w.badEmail : "";
  async function send() {
    error.set("");
    try { sentFor.set(await accountStore.sendCode(provider()!, email().trim())); } catch (failure) { error.set(refusal(failure, (failure as Error).message)); }
  }
  async function submit() {
    busy.set(true);
    error.set("");
    try {
      const account = await accountStore.signIn(provider()!, email().trim(), method(), secret(), replacing.ask);
      signInFlow.email.set(email().trim());
      if (!account) props.push("twofactor");
      else if (account.current === null && account.subscriptions.some(usable)) {
        signInFlow.account.set(account);
        props.push("choose");
      } else props.done();
    } catch (failure) {
      // Declining to replace the signed-in account leaves the form as it was, to sign in as that one.
      error.set((failure as Error).message === "replaceDeclined" ? "" : refusal(failure, (failure as Error).message));
    } finally {
      busy.set(false);
    }
  }
  // A sample check's code, or the business layer's words as they are.
  const message = () => ({ badPassword: w.badPassword, badCode: w.badCode, sendFailed: w.sendFailed, badEmail: "" } as Record<string, string>)[error()] ?? error();
  // The two labels share one column, as wide as the longest of them in the app's language ("Password" is wider than
  // 邮箱), so the fields start in line and no label wraps.
  const labelWidth = signal(0);
  const measureLabel = ({ bounds }: { bounds: { size: { width: number } } }) => {
    const width = Math.ceil(bounds.size.width);
    if (width > labelWidth()) labelWidth.set(width);
  };
  return <View class="flex-1 bg-background">
    <Header back={props.back} />
    <Scroll class="flex-1" contentClass="px-4" contentStyle={{ paddingBottom: props.bottom + 16, paddingLeft: 16 + insets.left(), paddingRight: 16 + insets.right() }}>
      <View class="items-center gap-1.5 mt-4 mb-6">
        <ProviderLogo provider={provider()!} size={56} />
        <Text class="text-foreground text-[24px] font-bold mt-2">{t.signInTo(provider()!.name)}</Text>
        <Text class="text-muted-foreground text-[13px]">{t.via(provider()!.host)}</Text>
      </View>
      <ModeSwitch label={t.login} options={{ password: w.password, emailCode: t.emailCode }} value={method()} disabled={false}
        choose={value => { method.set(value); secret.set(""); error.set(""); }} />
      <View class="mt-4 rounded-2xl overflow-hidden bg-list" classList={{ "border border-destructive": !!emailError() }}>
        <View class="flex-row items-center px-4 min-h-[52px] gap-3">
          <Text class="text-muted-foreground text-[15px] line-clamp-1" style={{ minWidth: labelWidth() }} onLayout={measureLabel}>{w.email}</Text>
          <Input class="flex-1 h-[52px] text-foreground text-[17px]" style={{ placeholderColor: token("faint") }} accessibilityLabel={w.email} placeholder="name@example.com"
            keyboardType="email-address" autoCapitalize="none" autoComplete="email" value={email()} onChange={({ value }) => email.set(value)} />
          <If when={!!emailError()}><Glyph path={glyphs.alert} size={18} weight={2.2} color={token("destructive")} /></If>
        </View>
        <View class="flex-row items-center px-4 min-h-[52px] gap-3">
          <View class="absolute top-0 left-4 right-4 h-[0.5px] bg-separator" />
          <Text class="text-muted-foreground text-[15px] line-clamp-1" style={{ minWidth: labelWidth() }} onLayout={measureLabel}>
            {method() === "password" ? w.password : w.code}
          </Text>
          <Input class="flex-1 h-[52px] text-foreground text-[17px]" accessibilityLabel={method() === "password" ? w.password : w.code}
            masked={method() === "password" && !reveal()} keyboardType={method() === "password" ? "default" : "number-pad"}
            autoComplete={method() === "password" ? "current-password" : "one-time-code"} value={secret()} onChange={({ value }) => secret.set(value)} />
          <If when={method() === "password"} else={
            <Button accessibilityLabel={sentFor() ? w.resend : t.send} onPress={() => void send()} class="h-8 px-2 justify-center active:opacity-60">
              <Text class="text-accent-foreground text-[15px]">{sentFor() ? w.resend : t.send}</Text>
            </Button>
          }>
            <Button accessibilityLabel={reveal() ? w.hide : w.show} onPress={() => reveal.update(value => !value)} class="size-8 items-center justify-center active:opacity-60">
              <Glyph path={reveal() ? glyphs.eyeOff : glyphs.eye} size={18} weight={2} color={token("muted-foreground")} />
            </Button>
          </If>
        </View>
      </View>
      <View class="flex-row justify-between mt-2 min-h-5">
        <Text class="text-destructive text-[13px]">{emailError() || message() || (sentFor() && method() === "emailCode" ? w.sent : "")}</Text>
        <If when={method() === "password"}>
          <Button accessibilityLabel={t.forgot} onPress={() => void accountStore.openProvider(provider()!, "forgot").catch(() => {})} class="flex-row items-center gap-1 active:opacity-60">
            <Text class="text-accent-foreground text-[13px]">{t.forgot}</Text>
            <Glyph path={glyphs.external} size={12} weight={2.2} color={token("accent-foreground")} />
          </Button>
        </If>
      </View>
      <CardAction class="mt-5" variant="primary" label={busy() ? t.busy : t.submit} busy={busy()}
        disabled={!email().trim() || !secret() || busy()} onPress={() => void submit()} />
    </Scroll>
    {replacing.sheet(() => email().trim())}
  </View>;
}

export function TwoFactor(props: { back: () => void; push: (route: AccountRoute) => void; done: () => void; bottom: number }) {
  const insets = PageInsets();
  const recovery = signal(false);
  const value = signal("");
  const busy = signal(false);
  const error = signal("");
  const provider = () => signInFlow.provider()!;
  const replacing = createReplaceQuestion();
  async function verify() {
    busy.set(true);
    error.set("");
    try {
      const account = await accountStore.verifyFactor(value().trim(), recovery(), replacing.ask);
      if (account.current === null && account.subscriptions.some(usable)) {
        signInFlow.account.set(account);
        props.push("choose");
      } else props.done();
    } catch (failure) {
      // Declined to replace the signed-in account: the flow ended, back to the form.
      if ((failure as Error).message === "replaceDeclined") { props.back(); return; }
      error.set(refusal(failure, recovery() ? w.badRecovery : w.badCode));
    } finally {
      busy.set(false);
    }
  }
  effect(() => {
    if (!recovery() && value().length === 6 && !busy()) void verify();
  });
  return <View class="flex-1 bg-background">
    <Header back={() => { accountStore.cancelChallenge(); props.back(); }} />
    <Scroll class="flex-1" contentClass="px-5" contentStyle={{ paddingBottom: props.bottom + 16, paddingLeft: 20 + insets.left(), paddingRight: 20 + insets.right() }}>
      <Text class="text-foreground text-[30px] font-bold mt-4">{t.two}</Text>
      <Text class="text-muted-foreground text-[13px] mt-1">{`${provider().name} · ${signInFlow.email()}`}</Text>
      <Text class="text-foreground text-[15px] mt-5 mb-3">{recovery() ? w.recover : w.hint}</Text>
      <If when={recovery()} else={
        <View>
          <View class="flex-row gap-2">
            <Each of={[0, 1, 2, 3, 4, 5]}>{index =>
              <View class="flex-1 h-[52px] rounded-xl bg-field items-center justify-center"
                classList={{ "border-2 border-primary": value().length === index() }}>
                <Text class="text-foreground text-[24px] font-semibold">{value()[index()] ?? ""}</Text>
              </View>
            }</Each>
          </View>
          <Input class="absolute inset-0 opacity-0" accessibilityLabel={w.code} keyboardType="number-pad" autoComplete="one-time-code"
            autoFocus value={value()} onChange={({ value: next }) => value.set(next.replace(/\D/g, "").slice(0, 6))} />
        </View>
      }>
        <Input class="h-[52px] rounded-xl bg-field px-4 text-foreground text-[17px] font-mono" accessibilityLabel={w.recover}
          autoCapitalize="none" value={value()} onChange={({ value: next }) => value.set(next)} />
      </If>
      <Button accessibilityLabel={recovery() ? t.authenticator : t.recovery} onPress={() => { recovery.update(on => !on); value.set(""); error.set(""); }}
        class="self-start mt-3 active:opacity-60">
        <Text class="text-accent-foreground text-[15px]">{recovery() ? t.authenticator : t.recovery}</Text>
      </Button>
      <If when={!!error()}><Text class="text-destructive text-[13px] mt-2">{error()}</Text></If>
      <CardAction class="mt-5" variant="primary" label={w.verify} busy={busy()} disabled={busy() || (recovery() ? !value().trim() : value().length < 6)} onPress={() => void verify()} />
      <Text class="text-muted-foreground text-[13px] mt-3">{t.factorNote}</Text>
    </Scroll>
    {replacing.sheet(() => signInFlow.email())}
  </View>;
}

export function Choose(props: { back: () => void; done: () => void; bottom: number }) {
  const insets = PageInsets();
  const account = () => signInFlow.account() ?? accountStore.listAccounts()[0];
  const chosen = signal<number | null>(account()?.subscriptions.find(usable)?.id ?? null);
  function use() {
    if (chosen() !== null) accountStore.choose(account()!.provider.host, chosen()!);
    props.done();
  }
  return <View class="flex-1 bg-background">
    <Header back={props.back} />
    <Scroll class="flex-1" contentStyle={{ paddingBottom: props.bottom + 90, paddingLeft: insets.left(), paddingRight: insets.right() }}>
      <View class="px-5 mt-4 mb-5 gap-1">
        <Text class="text-foreground text-[30px] font-bold">{t.choose}</Text>
        <Text class="text-muted-foreground text-[13px]">{t.chooseNote(account()!.provider.name, listed(account()!).length)}</Text>
      </View>
      <Group note={t.unusable}>
        <Each of={listed(account()!)}>{(sub, index) =>
          <Button accessibilityLabel={t.pair(planName(sub()), status(sub()))} role="radio" selected={chosen() === sub().id} disabled={!usable(sub())}
            onPress={() => chosen.set(sub().id)} class="flex-row items-center gap-3 px-4 py-3 active:bg-foreground/5">
            <If when={index() > 0}><View class="absolute top-0 left-4 right-4 h-[0.5px] bg-separator" /></If>
            <View class="flex-1 gap-0.5">
              <View class="flex-row items-center gap-2">
                <Text class="text-foreground text-[16px] font-semibold">{planName(sub())}</Text>
                <Chip label={status(sub())} tone={tones[sub().status]} />
              </View>
              <Text class="text-muted-foreground text-[13px]">{sub().total ? used(sub()) : t.expires(sub().expires)}</Text>
            </View>
            <RadioMark checked={chosen() === sub().id} />
          </Button>
        }</Each>
      </Group>
    </Scroll>
    <View class="absolute flex-row gap-2.5" style={{ bottom: props.bottom, left: 16 + insets.left(), right: 16 + insets.right() }}>
      <CardAction class="flex-1" variant="tinted" label={w.later} onPress={props.done} />
      <CardAction class="flex-1" variant="primary" label={w.use} disabled={chosen() === null} onPress={use} />
    </View>
  </View>;
}

/** A provider's page, from its account card in 订阅 (D45), laid out as iOS's account page: who, large
 * and centred; the plans and their usage; the devices; the provider's site and a refresh; signing
 * out last, alone and red (asked first in a bottom sheet). */
export function ProviderPage(props: { host: string; back: () => void; bottom: number; push?: (route: AccountRoute) => void }) {
  const account = () => accountStore.listAccounts().find(item => item.provider.host === props.host) ?? null;
  // An expired sign-in is signed in again here, the provider and address filled in (D178).
  function signInAgain() {
    const current = account();
    if (!current || !props.push) return;
    signInFlow.provider.set(current.provider);
    signInFlow.email.set(current.email);
    props.push("signin");
  }
  const busy = signal(false);
  const leaving = signal(false);
  async function refresh() {
    busy.set(true);
    try { await accountStore.refresh(props.host); } finally { busy.set(false); }
  }
  const short = (date: string) => date.length === 10 ? date.slice(5) : date;
  return <View class="flex-1 bg-background">
    <CollapsingPage title={account()?.provider.name ?? ""} back={props.back} bottom={props.bottom}>
      <If when={account()}>
        <View class="items-center gap-1 pt-1 pb-6">
          <ProviderLogo provider={account()!.provider} size={84} />
          <Text class="text-foreground text-[24px] font-bold mt-2">{account()!.provider.name}</Text>
          <Text class="text-muted-foreground text-[15px]">{busy() ? w.refreshing : account()!.email}</Text>
        </View>
        <If when={account()!.reauth && props.push}>
          <Group note={t.signInAgainNote}><Cell testID="sign-in-again" title={t.signInAgain} accent onPress={signInAgain} /></Group>
        </If>
        <Group title={t.allCount(listed(account()!).length)}>
          <Each of={listed(account()!)}>{(sub, index) =>
            <Cell title={planName(sub())} divider={index() > 0}
              note={sub().total ? (sub().reset ? `${used(sub())} · ${w.reset} ${short(sub().reset)}` : used(sub())) : t.trial(sub().expires)}
              trailing={<Chip label={status(sub())} tone={tones[sub().status]} />} />
          }</Each>
        </Group>
        <Group>
          <If when={account()!.limit}><Cell title={w.devices} value={`${account()!.online} / ${account()!.limit} ${w.online}`} /></If>
        </Group>
        <Group>
          <Cell title={t.profile} external onPress={() => void accountStore.openProvider(account()!.provider, "profile").catch(() => {})} />
        </Group>
        <Group><Cell title={t.logout} destructive onPress={() => leaving.set(true)} /></Group>
        <ConfirmSheet open={leaving()} icon={glyphs.logout} destructive confirm={t.logout} cancel={w.cancel}
          title={w.confirm(account()!.provider.name)} message={w.remove(account()!.email, account()!.subscriptions.length)}
          onClose={() => leaving.set(false)} onConfirm={() => { leaving.set(false); accountStore.signOut(props.host); props.back(); }} />
      </If>
    </CollapsingPage>
  </View>;
}
