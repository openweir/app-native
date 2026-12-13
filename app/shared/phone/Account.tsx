import { effect, safeArea, Scroll, signal, Text, token, View } from "nsh";
import { Button, Input } from "nsh/base";
import { Glyph } from "../../ui/Controls";
import { BarIcon, CardAction, Cell, Chip, type ChipTone, CollapsingPage, ConfirmSheet, GlassButton, GlassGroup, glyphs, Group, IconTile, ModeSwitch, UsageBar } from "../../ui/Mobile";
import type { AccountData, Entitlement, Provider } from "../fixtures/account";
import { accountStore, usable } from "../state/account";
import { accountStrings } from "../strings/account";

// The phone 账号 tab (iOS 账号与登录 board): one section per provider account — its current plan
// (usage, reset, expiry, devices), its subscriptions, account and security links on the provider's
// site, signing out — and, with no account, the provider directory and the sign-in flow. Nothing
// is bought in the app (D10).

const w = accountStrings.zh;
const t = {
  count: (count: number) => `${count} 个订阅`, days: (days: number) => `还有 ${days} 天`, allCount: (count: number) => `${w.all}（${count}）`,
  open: "打开", profileNote: "账户资料与安全设置", logoutNote: "这个账户的订阅会从本机移除", builtin: (count: number) => `${w.directory} · ${count}`,
  listNote: "列表在线获取，新服务商不用更新 App；没有标志的服务商显示名称首字", missing: "列表里没有？",
  noAccount: "没有账号也能用：在「订阅」里从链接导入", via: (host: string) => `${host} · 名称和 Logo 来自面板`,
  signInTo: (name: string) => `登录 ${name}`, factorNote: "验证码 30 秒更新一次；凭证只存在本机钥匙串，不会上传",
  chooseNote: (name: string, count: number) => `${name} 账户下有 ${count} 个订阅，之后可以在「账号」里切换`,
  unusable: "不可用的订阅没有单选圈，只显示状态", settings: "设置", more: (name: string) => `「${name}」的更多操作`,
  used: (sub: Entitlement) => `${sub.used} / ${sub.total} GB · ${sub.expires} 到期`, trial: "试用",
};
const tones: Record<Entitlement["status"], ChipTone> = { valid: "ok", high: "warn", expiring: "warn", expired: "bad", disabled: "bad", reauth: "warn" };
const status = (sub: Entitlement) => sub.status === "high" ? `流量已用 ${Math.round(sub.used / sub.total * 100)}%` : (w as Record<string, unknown>)[sub.status] as string ?? w.valid;
const planName = (sub: Entitlement) => sub.localName ?? sub.name ?? w.names[sub.id] ?? w.names[0];
/** Expired subscriptions are not listed: nothing can be done with them in the app (D10). */
const listed = (account: AccountData) => account.subscriptions.filter(sub => sub.status !== "expired");
const daysLeft = (date: string) => Math.max(0, Math.round((Date.parse(date) - Date.parse("2026-12-11")) / 86400000));

/** Where the sign-in flow is: the provider being signed in to and the address used. */
export const signInFlow = { provider: signal<Provider | null>(null), email: signal(""), account: signal<AccountData | null>(null) };

export type AccountRoute = "providers" | "signin" | "twofactor" | "choose" | "settings";

function ProviderLogo(props: { provider: Provider; size?: number }) {
  const size = () => props.size ?? 44;
  return <If when={props.provider.host === "cloud.example"} else={
    <View class="rounded-xl bg-field items-center justify-center" style={{ width: size(), height: size() }}>
      <Text class="text-muted-foreground font-semibold" style={{ fontSize: size() * 0.42 }}>{props.provider.name.slice(0, 1)}</Text>
    </View>
  }>
    <View class="items-center justify-center" style={{ width: size(), height: size() }}>
      <Glyph path={glyphs.cloud} box={100} fill size={size()} color={token("foreground")} />
    </View>
  </If>;
}

function Header(props: { title?: string; subtitle?: string; back?: () => void; settings?: () => void }) {
  return <View class="flex-row items-center justify-between px-4 h-11" style={{ marginTop: safeArea().top }}>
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
    <BarIcon label={w.add} path={glyphs.plus} weight={2.2} onPress={() => props.push("providers")} />
    <BarIcon label={t.settings} path={glyphs.gear} weight={2} onPress={() => props.push("settings")} />
  </GlassGroup>;
  return <If when={accounts().length > 0} else={<Directory root bottom={props.bottom} push={props.push} subscriptions={props.subscriptions} />}>
    <CollapsingPage title={w.title} bottom={props.bottom} actions={actions}>
      <Each of={accounts()}>{account =>
        <ProviderCard account={account()} open={open() === account().provider.host}
          toggle={() => open.set(open() === account().provider.host ? null : account().provider.host)} />
      }</Each>
    </CollapsingPage>
  </If>;
}

/** The provider accounts at the top of 订阅: one card each, or a prompt to sign in to one. */
export function ProviderAccounts(props: { add: () => void }) {
  const accounts = () => accountStore.listAccounts();
  const open = signal<string | null>(accounts().length === 1 ? accounts()[0].provider.host : null);
  return <If when={accounts().length > 0} else={
    <Button accessibilityLabel={w.login} onPress={props.add} class="mx-4 mb-5 rounded-2xl bg-list px-4 py-3.5 flex-row items-center gap-3 active:bg-foreground/5">
      <IconTile path={glyphs.person} tint={token("primary")} size={40} />
      <View class="flex-1">
        <Text class="text-foreground text-[17px] font-semibold">{w.login}</Text>
        <Text class="text-muted-foreground text-[13px]">{w.intro}</Text>
      </View>
      <Glyph path={glyphs.forward} size={14} weight={2.4} color={token("faint")} />
    </Button>
  }>
    <Text class="text-muted-foreground text-[13px] mx-8 mb-1.5">服务商</Text>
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
export function ProviderCard(props: { account: AccountData; open: boolean; toggle: () => void }) {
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
    <ConfirmSheet open={leaving()} icon={glyphs.logout} destructive confirm={w.logout} cancel={w.cancel}
      title={w.confirm(account().provider.name)} message={w.remove(account().email, account().subscriptions.length)}
      onClose={() => leaving.set(false)} onConfirm={() => { leaving.set(false); accountStore.signOut(account().provider.host); }} />
    <Button accessibilityLabel={`${account().provider.name}，${account().email}`} expanded={props.open} onPress={props.toggle}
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

    <If when={props.open}>
      <View class="px-4 pb-4 gap-4">
        <If when={current()}>
          <View class="flex-row gap-2">
            <Stat label={w.reset} value={short(current()!.reset)} note={t.days(daysLeft(current()!.reset))} />
            <Stat label={w.expiry} value={short(current()!.expires)} note={t.days(daysLeft(current()!.expires))} />
            <Stat label={w.devices} value={`${account().online} / ${account().limit}`} note={w.online} />
          </View>
        </If>
        <If when={listed(account()).length > 1}>
          <View class="gap-1">
            <Text class="text-muted-foreground text-[13px] font-medium mb-1">{t.allCount(listed(account()).length)}</Text>
            <Each of={listed(account())}>{sub => {
              const chosen = () => account().current === sub().id;
              return <Button accessibilityLabel={`${planName(sub())}，${status(sub())}`} role="radio" selected={chosen()} disabled={!usable(sub())}
                onPress={() => accountStore.choose(account().provider.host, sub().id)}
                class="flex-row items-center gap-3 py-2 rounded-xl active:bg-foreground/5 disabled:opacity-50">
                <View class="size-5 rounded-full items-center justify-center border-2"
                  classList={{ "bg-primary border-primary": chosen(), "border-faint": !chosen() }}>
                  <If when={chosen()}><View class="size-2 rounded-full bg-primary-foreground" /></If>
                </View>
                <View class="flex-1">
                  <Text class="text-foreground text-[15px]" style={{ fontWeight: chosen() ? "600" : "400" }}>{planName(sub())}</Text>
                  <Text class="text-muted-foreground text-[12px]">{sub().total ? t.used(sub()) : `${t.trial} · ${sub().expires} 到期`}</Text>
                </View>
                <Chip label={chosen() ? w.active : status(sub())} tone={chosen() ? "ok" : tones[sub().status]} />
              </Button>;
            }}</Each>
          </View>
        </If>
        <View class="flex-row gap-2">
          <SmallAction label={w.profile} icon={glyphs.external} onPress={() => site("profile")} />
          <SmallAction label={busy() ? w.refreshing : w.refresh} icon={glyphs.refresh} onPress={() => void refresh()} />
          <SmallAction label={w.logout} icon={glyphs.logout} destructive onPress={() => void signOut()} />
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
    catch (failure) { error.set((failure as Error).message === "added" ? w.added : w.invalid); }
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
          <Input class="flex-1 h-9 text-foreground text-[17px]" accessibilityLabel={w.search} placeholder={w.search}
            value={query()} onChange={({ value }) => query.set(value)} />
        </View>
        <Group title={list() ? t.builtin(list()!.length) : w.loading} note={t.listNote}>
          <If when={list()} else={
            <Each of={[0, 1, 2]}>{index =>
              <View class="flex-row items-center gap-3 px-4 h-14">
                <If when={index() > 0}><View class="absolute top-0 right-0 left-4 h-[0.5px] bg-separator" /></If>
                <View class="size-9 rounded-xl bg-field" />
                <View class="gap-1.5"><View class="h-3 w-28 rounded bg-field" /><View class="h-2.5 w-20 rounded bg-field" /></View>
              </View>
            }</Each>
          }>
            <Each of={shown()}>{(provider, index) =>
              <Button accessibilityLabel={`${provider().name}，${provider().host}`} disabled={added(provider())} onPress={() => start(provider())}
                class="flex-row items-center gap-3 px-4 h-14 active:bg-foreground/5 disabled:opacity-50">
                <If when={index() > 0}><View class="absolute top-0 right-0 left-[64px] h-[0.5px] bg-separator" /></If>
                <ProviderLogo provider={provider()} size={36} />
                <View class="flex-1">
                  <Text class="text-foreground text-[17px]">{provider().name}</Text>
                  <Text class="text-muted-foreground text-[13px]">{provider().host}</Text>
                </View>
                <If when={added(provider())} else={<Glyph path={glyphs.forward} size={14} weight={2.4} color={token("faint")} />}>
                  <Text class="text-muted-foreground text-[13px]">{w.added}</Text>
                </If>
              </Button>
            }</Each>
            <If when={!shown().length}><Cell title={w.none} /></If>
          </If>
        </Group>
      </If>
      <Group title={failed() ? w.address : t.missing} note={props.root ? t.noAccount : undefined}>
        <If when={manual()} else={
          <Cell title={w.manual} tile={<IconTile path={glyphs.pencil} />} chevron onPress={() => manual.set(true)} />
        }>
          <View class="px-4 py-3 gap-2.5">
            <Input class="h-11 rounded-xl bg-field px-3 text-foreground text-[15px] font-mono" accessibilityLabel={w.address}
              placeholder="https://panel.example.com" keyboardType="url" autoCapitalize="none" value={address()} onChange={({ value }) => address.set(value)} />
            <If when={!!error()}><Text class="text-destructive text-[13px]">{error()}</Text></If>
            <CardAction variant="primary" label={checking() ? w.verifying : w.validate} busy={checking()} disabled={!address().trim() || checking()} onPress={() => void verify()} />
          </View>
        </If>
      </Group>
      <If when={props.root && props.subscriptions}>
        <Group><Cell title={w.link} tile={<IconTile path={glyphs.link} tint={token("primary")} />} chevron onPress={() => props.subscriptions?.()} /></Group>
      </If>
  </>;
  return <If when={props.root} else={
    <View class="flex-1 bg-background">
      <Header title={w.add} back={props.back} />
      <Scroll class="flex-1" contentStyle={{ paddingBottom: props.bottom + 16 }}>{body}</Scroll>
    </View>
  }>
    <CollapsingPage title={w.title} bottom={props.bottom}
      actions={<GlassButton label={t.settings} round onPress={() => props.push("settings")}><Glyph path={glyphs.gear} size={22} weight={2} color={token("foreground")} /></GlassButton>}>
      {body}
    </CollapsingPage>
  </If>;
}

export function SignIn(props: { back: () => void; push: (route: AccountRoute) => void; done: () => void; bottom: number }) {
  const provider = () => signInFlow.provider() ?? accountStore.listAccounts()[0]?.provider;
  const method = signal<"password" | "emailCode">("password");
  const email = signal(signInFlow.email());
  const secret = signal("");
  const reveal = signal(false);
  const busy = signal(false);
  const error = signal("");
  const sentFor = signal(0);
  const emailError = () => error() === "badEmail" ? w.badEmail : "";
  async function send() {
    error.set("");
    try { sentFor.set(await accountStore.sendCode(provider()!, email().trim())); } catch (failure) { error.set((failure as Error).message); }
  }
  async function submit() {
    busy.set(true);
    error.set("");
    try {
      const account = await accountStore.signIn(provider()!, email().trim(), method(), secret());
      signInFlow.email.set(email().trim());
      if (!account) props.push("twofactor");
      else if (account.current === null && account.subscriptions.some(usable)) {
        signInFlow.account.set(account);
        props.push("choose");
      } else props.done();
    } catch (failure) {
      error.set((failure as Error).message);
    } finally {
      busy.set(false);
    }
  }
  const message = () => ({ badPassword: w.badPassword, badCode: w.badCode, sendFailed: w.sendFailed } as Record<string, string>)[error()] ?? "";
  return <View class="flex-1 bg-background">
    <Header back={props.back} />
    <Scroll class="flex-1" contentClass="px-4" contentStyle={{ paddingBottom: props.bottom + 16 }}>
      <View class="items-center gap-1.5 mt-4 mb-6">
        <ProviderLogo provider={provider()!} size={56} />
        <Text class="text-foreground text-[24px] font-bold mt-2">{t.signInTo(provider()!.name)}</Text>
        <Text class="text-muted-foreground text-[13px]">{t.via(provider()!.host)}</Text>
      </View>
      <ModeSwitch label={w.login} options={{ password: w.password, emailCode: w.emailCode }} value={method()} disabled={false}
        choose={value => { method.set(value); secret.set(""); error.set(""); }} />
      <View class="mt-4 rounded-2xl overflow-hidden bg-list" classList={{ "border border-destructive": !!emailError() }}>
        <View class="flex-row items-center px-4 min-h-[52px] gap-3">
          <Text class="text-muted-foreground text-[15px] w-14">{w.email}</Text>
          <Input class="flex-1 h-[52px] text-foreground text-[17px]" accessibilityLabel={w.email} placeholder="name@example.com"
            keyboardType="email-address" autoCapitalize="none" autoComplete="email" value={email()} onChange={({ value }) => email.set(value)} />
          <If when={!!emailError()}><Glyph path={glyphs.alert} size={18} weight={2.2} color={token("destructive")} /></If>
        </View>
        <View class="flex-row items-center px-4 min-h-[52px] gap-3">
          <View class="absolute top-0 right-0 left-4 h-[0.5px] bg-separator" />
          <Text class="text-muted-foreground text-[15px] w-14">{method() === "password" ? w.password : w.code}</Text>
          <Input class="flex-1 h-[52px] text-foreground text-[17px]" accessibilityLabel={method() === "password" ? w.password : w.code}
            masked={method() === "password" && !reveal()} keyboardType={method() === "password" ? "default" : "number-pad"}
            autoComplete={method() === "password" ? "current-password" : "one-time-code"} value={secret()} onChange={({ value }) => secret.set(value)} />
          <If when={method() === "password"} else={
            <Button accessibilityLabel={sentFor() ? w.resend : w.send} onPress={() => void send()} class="h-8 px-2 justify-center active:opacity-60">
              <Text class="text-accent-foreground text-[15px]">{sentFor() ? w.resend : w.send}</Text>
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
          <Button accessibilityLabel={w.forgot} onPress={() => void accountStore.openProvider(provider()!, "forgot").catch(() => {})} class="flex-row items-center gap-1 active:opacity-60">
            <Text class="text-accent-foreground text-[13px]">{w.forgot}</Text>
            <Glyph path={glyphs.external} size={12} weight={2.2} color={token("accent-foreground")} />
          </Button>
        </If>
      </View>
      <CardAction class="mt-5" variant="primary" label={busy() ? w.busy : w.submit} busy={busy()}
        disabled={!email().trim() || !secret() || busy()} onPress={() => void submit()} />
    </Scroll>
  </View>;
}

export function TwoFactor(props: { back: () => void; push: (route: AccountRoute) => void; done: () => void; bottom: number }) {
  const recovery = signal(false);
  const value = signal("");
  const busy = signal(false);
  const error = signal("");
  const provider = () => signInFlow.provider()!;
  async function verify() {
    busy.set(true);
    error.set("");
    try {
      const account = await accountStore.verifyFactor(value().trim(), recovery());
      if (account.current === null && account.subscriptions.some(usable)) {
        signInFlow.account.set(account);
        props.push("choose");
      } else props.done();
    } catch {
      error.set(recovery() ? w.badRecovery : w.badCode);
    } finally {
      busy.set(false);
    }
  }
  effect(() => {
    if (!recovery() && value().length === 6 && !busy()) void verify();
  });
  return <View class="flex-1 bg-background">
    <Header back={() => { accountStore.cancelChallenge(); props.back(); }} />
    <Scroll class="flex-1" contentClass="px-5" contentStyle={{ paddingBottom: props.bottom + 16 }}>
      <Text class="text-foreground text-[30px] font-bold mt-4">{w.two}</Text>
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
      <Button accessibilityLabel={recovery() ? w.authenticator : w.recovery} onPress={() => { recovery.update(on => !on); value.set(""); error.set(""); }}
        class="self-start mt-3 active:opacity-60">
        <Text class="text-accent-foreground text-[15px]">{recovery() ? w.authenticator : w.recovery}</Text>
      </Button>
      <If when={!!error()}><Text class="text-destructive text-[13px] mt-2">{error()}</Text></If>
      <CardAction class="mt-5" variant="primary" label={w.verify} busy={busy()} disabled={busy() || (recovery() ? !value().trim() : value().length < 6)} onPress={() => void verify()} />
      <Text class="text-muted-foreground text-[13px] mt-3">{t.factorNote}</Text>
    </Scroll>
  </View>;
}

export function Choose(props: { back: () => void; done: () => void; bottom: number }) {
  const account = () => signInFlow.account() ?? accountStore.listAccounts()[0];
  const chosen = signal<number | null>(account()?.subscriptions.find(usable)?.id ?? null);
  function use() {
    if (chosen() !== null) accountStore.choose(account()!.provider.host, chosen()!);
    props.done();
  }
  return <View class="flex-1 bg-background">
    <Header back={props.back} />
    <Scroll class="flex-1" contentStyle={{ paddingBottom: props.bottom + 90 }}>
      <View class="px-5 mt-4 mb-5 gap-1">
        <Text class="text-foreground text-[30px] font-bold">{w.choose}</Text>
        <Text class="text-muted-foreground text-[13px]">{t.chooseNote(account()!.provider.name, listed(account()!).length)}</Text>
      </View>
      <Group note={t.unusable}>
        <Each of={listed(account()!)}>{(sub, index) =>
          <Button accessibilityLabel={`${planName(sub())}，${status(sub())}`} role="radio" selected={chosen() === sub().id} disabled={!usable(sub())}
            onPress={() => chosen.set(sub().id)} class="flex-row items-center gap-3 px-4 py-3 active:bg-foreground/5">
            <If when={index() > 0}><View class="absolute top-0 right-0 left-12 h-[0.5px] bg-separator" /></If>
            <View class="size-[22px] rounded-full items-center justify-center border-2"
              classList={{ "bg-primary border-primary": chosen() === sub().id, "border-faint": chosen() !== sub().id, "opacity-0": !usable(sub()) }}>
              <If when={chosen() === sub().id}><Glyph path={glyphs.check} size={13} weight={3} color={token("primary-foreground")} /></If>
            </View>
            <View class="flex-1 gap-0.5">
              <View class="flex-row items-center gap-2">
                <Text class="text-foreground text-[16px] font-semibold">{planName(sub())}</Text>
                <Chip label={status(sub())} tone={tones[sub().status]} />
              </View>
              <Text class="text-muted-foreground text-[13px]">{sub().total ? t.used(sub()) : `${sub().expires} 到期`}</Text>
            </View>
          </Button>
        }</Each>
      </Group>
    </Scroll>
    <View class="absolute left-4 right-4 flex-row gap-2.5" style={{ bottom: props.bottom }}>
      <CardAction class="flex-1" variant="tinted" label={w.later} onPress={props.done} />
      <CardAction class="flex-1" variant="primary" label={w.use} disabled={chosen() === null} onPress={use} />
    </View>
  </View>;
}
