export type Accessor<T> = () => T
export type Stop = () => void

export type Mode = "rule" | "global" | "direct"
export type Phase = "idle" | "connecting" | "connected" | "disconnecting" | "recovering" | "recoveryFailed" | "otherUser" | "unavailable" | "needsApproval" | "needsReboot"
export type Takeover = "settings" | "tun" | "none"
export type Page = "home" | "profiles" | "accounts" | "settings" | "activity" | "backup" | "about"
export type QuitReason = "user" | "logout" | "shutdown" | "restart" | "update"
export type QuitOutcome = "quit" | "cancelled"
export type LogLevel = "debug" | "info" | "warning" | "error"
export type RestoreMode = "replace" | "merge"
export type Language = "zh" | "en"
export type LanguagePref = "system" | "zh" | "en"
export type Appearance = "system" | "light" | "dark"
export type CloseAction = "hide" | "quit"
export type TunStack = "profile" | "system" | "mips" | "gvisor" | "mixed"
export type DelayTest = "http" | "tcp"
export type PerAppMode = "off" | "include" | "exclude"
export type LinkKind = "install" | "provider" | "ignored"
export type EventKind = "link" | "showWindow" | "systemProxyUnavailable" | "restoreCompleted"
export type ProfileKind = "link" | "file" | "provider" | "manual"
export type Condition = "active" | "expiring" | "trafficLow" | "expired" | "trafficUsedUp" | "notStarted" | "disabled" | "unusable"
export type ProviderState = "signedIn" | "signInRequired" | "accountDisabled" | "credentialsUnavailable"
export type StepKind = "twoFactor" | "confirm" | "replace"
export type LatencyLevel = "unknown" | "good" | "fair" | "poor"

/** Sanitized error with a stable identifier and optional retry delay. */
export interface AppError {
  code: string
  message: string
  retryable: boolean
  retryAfterS?: number | null
}

/** Bytes per second and cumulative bytes. */
export interface Traffic {
  up: number
  down: number
  upTotal: number
  downTotal: number
}

/** Forty samples per direction, oldest first. */
export interface History {
  up: number[]
  down: number[]
}

/** Tunnel snapshot with effective capture settings. */
export interface TunnelState {
  phase: Phase
  mode: Mode
  startedAtMs: number
  tunEnabled: boolean
  systemProxyEnabled: boolean
  takeover: Takeover
  canTakeOver: boolean
  coreAvailable: boolean
  traffic: Traffic
  history: History
  lastError?: AppError | null
}

/** An install handle replaces sensitive URL contents. */
export interface LinkAction {
  kind: LinkKind
  origin?: string | null
  name?: string | null
  handle?: string | null
}

/** One application notification; only link events carry a payload. */
export interface Event {
  kind: EventKind
  link?: LinkAction | null
}

/** A selectable proxy with its last delay. */
export interface Node {
  name: string
  kind: string
  delayMs?: number | null
  selected: boolean
}

/** Proxies grouped by region. */
export interface Region {
  code: string
  nodes: Node[]
}

/** Active choice and available members of a proxy group. */
export interface Group {
  name: string
  kind: string
  now: string
  selectable: boolean
  autoMember?: string | null
  regions: Region[]
  others: string[]
}

export type PanelSource = "kernel" | "configuration"
export interface DelayOptions { method: string; timeout: number; concurrency: number }
export interface DelayResult { method: string; fallback: boolean }

/** Mode-specific groups and their origin. */
export interface HomePanel {
  source: PanelSource
  mode: Mode
  groups: Group[]
}

/** Localized region and map coordinates. */
export interface RegionInfo {
  code: string
  name: string
  lon: number
  lat: number
}

/** The local IP's address, place and network (D157); empty until the first lookup succeeds. */
export interface LocalPlace {
  ip?: string | null
  city?: string | null
  cityZh?: string | null
  region?: string | null
  regionZh?: string | null
  countryCode?: string | null
  countryZh?: string | null
  isp?: string | null
  ispZh?: string | null
  longitude?: number | null
  latitude?: number | null
}

/** Traffic in bytes and expiry in epoch seconds. */
export interface Usage {
  upload: number
  download: number
  total: number
  expire: number
}

/** Profile metadata without configuration or subscription URLs. */
export interface ProfileRow {
  id: string
  name: string
  kind: ProfileKind
  providerId: string | null
  remoteId: number | null
  active: boolean
  inPool: boolean
  hasRules?: boolean | null
  autoUpdate: boolean
  hours: number
  updatedAt: number
  usage?: Usage | null
  proxyCount?: number | null
  status: string
  condition?: Condition | null
  notice?: string | null
  updateFailed: boolean
}

/** Ordered profiles and active id. */
export interface ProfilesView {
  rows: ProfileRow[]
  active?: string | null
}

/** Omitted fields retain their previous values. */
export interface ProfileEdit {
  name?: string | null
  url?: string | null
  autoUpdate?: boolean | null
  hours?: number | null
}

/** Selection and pool impact before removal. */
export interface Removal {
  profile: ProfileRow
  active: boolean
  successor?: ProfileRow | null
  poolNodes?: number | null
}

/** Public directory entry. */
export interface ListedProvider {
  name: string
  origin: string
  logo?: string | null
}

/** Sanitized subscription summary without download links. */
export interface Subscription {
  id: number
  planId: string
  name: string
  status: string
  usable: boolean
  condition: Condition
  usage: Usage
  notice?: string | null
}

/** Provider account with last known billing status. */
export interface AccountRow {
  id: string
  name: string
  origin: string
  account: string
  state: ProviderState
  subscriptions: Subscription[]
  active?: number | null
  syncedAt?: number | null
  error?: AppError | null
}

/** Account list in display order. */
export interface AccountsView {
  rows: AccountRow[]
}

/** Managed profiles removed by sign-out. */
export interface ProviderRemoval {
  provider: AccountRow
  profiles: ProfileRow[]
  active: boolean
  successor?: ProfileRow | null
}

/** Public authentication policy and existing account match. */
export interface Probe {
  origin: string
  name: string
  methods: string[]
  captcha: string[]
  codeLength: number
  providerId?: string | null
}

/** Next sign-in prompt without session or challenge credentials. */
export interface Step {
  kind: StepKind
  methods: string[]
  account?: string | null
  expiresAt?: number | null
}

/** Result of committing a completed sign-in. */
export interface SignedIn {
  provider: AccountRow
  profiles: ProfilesView
}

/** Effective user preferences including platform options. */
export interface SettingsView {
  language: LanguagePref
  appearance: Appearance
  closeAction: CloseAction
  launchAtLogin: boolean
  tun: boolean
  systemProxy: boolean
  mixedPort: number
  allowLan: boolean
  tunStack: TunStack
  includeAllNetworks: boolean
  warpProtocol: string
  delayTest: DelayTest
  perAppMode: PerAppMode
  perAppPackages: string[]
  notifications: boolean
  /** The tunnel's options as the app keeps them: a JSON object (D152). */
  tunnelSettings: string
  /** The networks and chained exits as the app keeps them: a JSON object (D152). */
  networkSettings: string
  /** The desktops' own preferences as the app keeps them: a JSON object (D162). */
  desktopSettings: string
}

/** Unspecified preferences are unchanged. */
export interface SettingsPatch {
  language?: LanguagePref | null
  appearance?: Appearance | null
  closeAction?: CloseAction | null
  launchAtLogin?: boolean | null
  tun?: boolean | null
  systemProxy?: boolean | null
  mixedPort?: number | null
  allowLan?: boolean | null
  tunStack?: TunStack | null
  includeAllNetworks?: boolean | null
  warpProtocol?: string | null
  delayTest?: DelayTest | null
  perAppMode?: PerAppMode | null
  perAppPackages?: string[] | null
  notifications?: boolean | null
  tunnelSettings?: string | null
  networkSettings?: string | null
  desktopSettings?: string | null
}

/** Effective login item registration. */
export interface LoginItemStatus {
  enabled: boolean
  needsApproval: boolean
}

/** Live flow with byte totals and per-second rates. */
export interface ConnectionRow {
  id: string
  host: string
  network: string
  rule: string
  chains: string[]
  process: string
  upload: number
  download: number
  up: number
  down: number
  startedAtMs: number
  source: string
  destination: string
  ruleEntryId: string
}

/** One sanitized log line with monotonic sequence number. */
export interface LogRow {
  seq: number
  level: LogLevel
  message: string
  timeMs: number
}

/** Filtered log slice and continuation cursor. */
export interface LogPage {
  rows: LogRow[]
  nextSeq: number
  truncated: boolean
}

/** Notification of newly available log data. */
export interface LogsCursor {
  seq: number
  paused: boolean
}

/** Backup destination and last upload outcome. */
export interface BackupTarget {
  id: string
  provider: string
  account: string
  lastBackupAt?: number | null
  lastError?: string | null
}

/** Enabled destinations and progress state. */
export interface BackupView {
  targets: BackupTarget[]
  busy: boolean
  icloudAvailable: boolean
}

/** Backup preview before destructive operations. */
export interface FileInfo {
  legacy: boolean
  createdAt: number
  device: string
  appVersion: string
  profiles: number
  plans: number
}

/** Remote backup preview and byte length. */
export interface BackupEntry {
  id: string
  info: FileInfo
  size: number
}

/** Installed component versions. */
export interface Versions {
  app: string
  core: string
  service: string
}

/** Bundled dependency notice. */
export interface License {
  name: string
  version: string
  license: string
  text: string
}

/** Local crash metadata without raw report contents. */
export interface CrashReport {
  id: string
  createdAt: number
  summary: string
}

/** Formatted delay and display category. */
export interface Latency {
  text: string
  level: LatencyLevel
}

/** Stable tray action and localized label. */
export interface TrayItem {
  id: string
  label: string
  enabled: boolean
  checked: boolean
}

/** Desktop menu state. */
export interface TrayModel {
  connected: boolean
  items: TrayItem[]
}

export interface Tunnel {
  /** Watch the latest tunnel and traffic snapshot. */
  state(): Promise<Accessor<TunnelState>>
  /** Start the active configuration. */
  connect(): Promise<void>
  /** Stop the tunnel. */
  disconnect(): Promise<void>
  /** Connect or disconnect according to the current phase. */
  toggle(): Promise<void>
  /** Change routing mode. */
  setMode(mode: Mode): Promise<void>
  /** Change TUN capture. */
  setTun(on: boolean): Promise<void>
  /** Change system proxy capture. */
  setSystemProxy(on: boolean): Promise<void>
  /** Request ownership with user authorization. */
  takeOver(): Promise<void>
  /** Request system extension deactivation. */
  deactivateExtension(): Promise<void>
  /** Re-read host status. */
  refresh(): Promise<void>
}

export interface App {
  /** Adjust polling for visibility. */
  setForeground(visible: boolean): void
  /** Update current page for polling. */
  setPage(page: Page): void
  /** Subscribe to application notifications until stopped. */
  onEvent(cb: (value: Event) => void): Stop
  /** Validate an incoming link and return a safe action. */
  handleLink(raw: string): LinkAction
  /** Apply the platform shutdown policy. */
  quit(reason: QuitReason): Promise<QuitOutcome>
}

export interface Home {
  /** Watch current proxy groups. */
  panel(): Promise<Accessor<HomePanel>>
  /** Select a member of a manual group. */
  selectProxy(group: string, proxy: string): Promise<void>
  /** Measure delays for one group or all groups. */
  testDelays(group?: string | null, options?: DelayOptions | null): Promise<DelayResult>
  /** List localized map regions. */
  regions(): RegionInfo[]
  /** Resolve a cached flag path if available. */
  flagPath(code: string): Promise<string | null>
  /** Watch the local IP's place (D157; the bindings' `Place.local`). */
  localPlace(): Promise<Accessor<LocalPlace>>
}

export interface Plans {
  list(): Promise<string>
  get(id: string): Promise<string>
  create(name: string, source: string): Promise<string>
  update(id: string, document: string): Promise<void>
  delete(id: string): Promise<void>
  usePlan(id: string, sources: string[]): Promise<void>
  restore(): Promise<void>
}

export interface Profiles {
  setInPool(id: string, on: boolean): Promise<void>
  setEnabled(id: string, on: boolean): Promise<void>
  addManualNode(document: string): Promise<void>
  editManualNode(name: string, document: string): Promise<void>
  removeManualNode(name: string): Promise<void>
  manualNodes(): Promise<string>
  checkTemplate(apply: boolean): Promise<string>
  /** Watch the profile list. */
  view(): Promise<Accessor<ProfilesView>>
  /** Import a subscription URL or a pending install handle. */
  importUrl(url: string, name?: string | null, autoUpdate?: boolean | null, hours?: number | null, inPool?: boolean | null): Promise<void>
  /** Import a local configuration. */
  importFile(path: string): Promise<void>
  /** Import pasted node links. */
  importLinks(text: string, name: string): Promise<void>
  /** Apply supplied profile fields. */
  edit(id: string, edit: ProfileEdit): Promise<void>
  /** Refresh one profile. */
  update(id: string): Promise<void>
  /** Select and apply a profile. */
  activate(id: string): Promise<void>
  /** Change scheduled updates. */
  setAutoUpdate(id: string, on: boolean): Promise<void>
  /** Preview removal before confirmation. */
  removal(id: string): Promise<Removal>
  /** Delete a confirmed profile. */
  remove(id: string): Promise<void>
}

export interface Accounts {
  SignInFlow: new (address?: string) => SignInFlow
  /** Watch provider summaries. */
  view(): Promise<Accessor<AccountsView>>
  /** Load public providers. */
  directory(): Promise<ListedProvider[]>
  /** Get a validated logo as a data URL. */
  logo(url: string): Promise<string | null>
  /** Refresh one account. */
  sync(id: string): Promise<void>
  /** Refresh stale accounts. */
  syncAll(maxAgeS?: number | null): Promise<void>
  /** Preview sign-out consequences. */
  signOutRemoval(id: string): Promise<ProviderRemoval>
  /** Forget an account and its managed profiles. */
  signOut(id: string): Promise<void>
  /** Select the specified remote subscription. */
  use(id: string, remoteId: number): Promise<void>
  /** Return the account security destination. */
  securityUrl(id: string): string
  /** Return the device management destination. */
  devicesUrl(id: string): string
}

export interface SignInFlow {
  /** Resolve site policy and reset earlier credentials. */
  probe(address: string): Promise<Probe>
  /** Submit credentials and return only the next prompt. */
  signInPassword(identifier: string, pw: string): Promise<Step>
  /** Request an email verification code. */
  sendEmailCode(email: string): Promise<void>
  /** Submit the one-time code. */
  signInEmailCode(email: string, code: string): Promise<Step>
  /** Verify TOTP against the in-memory challenge. */
  verifyTwoFactor(code: string): Promise<Step>
  /** Persist the session after replacement consent. */
  complete(replace: boolean): Promise<SignedIn>
  /** Cancel outstanding work and discard all secrets. */
  dispose(): void
}

export interface Settings {
  /** Watch effective preferences. */
  settings(): Promise<Accessor<SettingsView>>
  /** Persist changed fields only. */
  update(patch: SettingsPatch): Promise<void>
  /** Read one of the app's own secrets from the platform's credential store (D155): `tunnel.*` and `network.*` keys; null when none is kept. */
  secret(key: string): Promise<string | null>
  /** Keep one of the app's own secrets in the platform's credential store, or forget it (empty). */
  setSecret(key: string, value: string): Promise<void>
  /** Watch effective launch registration. */
  loginItem(): Promise<Accessor<LoginItemStatus>>
  /** Request launch registration or removal. */
  setLaunchAtLogin(on: boolean): Promise<void>
  /** Watch capture availability. */
  systemProxyAvailable(): Promise<Accessor<boolean>>
}

export interface Activity {
  /** Poll only while at least one listener is active. */
  onConnections(cb: (value: ConnectionRow[]) => void): Stop
  /** Close the named connection. */
  closeConnection(id: string): Promise<void>
  /** Close every connection. */
  closeAll(): Promise<void>
  /** Read matching lines after the cursor. */
  logs(sinceSeq: number, level: LogLevel, query: string): LogPage
  /** Subscribe to cursor changes without stopping collection. */
  onLogs(cb: (value: LogsCursor) => void): Stop
  /** Change the minimum collected level. */
  setLogLevel(level: LogLevel): Promise<void>
  /** Pause presentation, not collection. */
  pauseLogs(paused: boolean): void
  /** Clear buffered entries. */
  clearLogs(): void
  /** Format matching lines for export. */
  exportLogs(level: LogLevel, query: string): string
}

export interface Backup {
  /** Watch backup progress and targets. */
  view(): Promise<Accessor<BackupView>>
  /** Write a portable snapshot. */
  exportFile(path: string): Promise<void>
  /** Preview a current or legacy backup. */
  inspectFile(path: string): Promise<FileInfo>
  /** Restore a confirmed file using the selected policy. */
  restoreFile(path: string, mode: RestoreMode): Promise<void>
  /** Enable Apple cloud backup. */
  enableICloud(): Promise<void>
  /** Authorize Drive backup on Windows, Linux or Android. */
  signInGoogle(): Promise<void>
  /** Disconnect Drive without deleting remote backups. */
  signOutGoogle(): Promise<void>
  /** Disable future uploads without deleting files. */
  disableTarget(id: string): Promise<void>
  /** Start a manual backup. */
  backupNow(): Promise<void>
  /** List available snapshots for the destination. */
  list(targetId: string): Promise<BackupEntry[]>
  /** Restore one remote snapshot. */
  restore(targetId: string, entryId: string, mode: RestoreMode): Promise<void>
  /** Delete all backups at the confirmed destination. */
  deleteAll(targetId: string): Promise<void>
}

export interface About {
  /** Read component versions. */
  versions(): Versions
  /** List bundled license notices. */
  licenses(): License[]
  /** Write sanitized diagnostics locally. */
  exportDiagnostics(path: string): Promise<void>
  /** List local crash reports without uploading them. */
  crashReports(): Promise<CrashReport[]>
}

export interface I18n {
  format: Format
  /** Watch the resolved language. */
  language(): Promise<Accessor<Language>>
  /** Format a native message synchronously. */
  t(key: string, args?: Record<string, string> | null): string
  /** Translate an error by stable code. */
  errorText(err: AppError): string
}

export interface Format {
  /** Format a byte count. */
  size(bytes: number): string
  /** Format bytes per second. */
  rate(bps: number): string
  /** Format elapsed seconds. */
  uptime(seconds: number): string
  /** Format delay and classify quality. */
  latency(ms?: number | null): Latency
  /** Format Unix seconds as a calendar date. */
  date(ts: number): string
  /** Format relative time. */
  ago(ts: number): string
}

export interface Desktop {
  /** Watch tray state. */
  tray(): Promise<Accessor<TrayModel>>
  /** Resolve window close policy. */
  closeRequested(): CloseAction
  /** Whether this process was started at login. */
  readonly launchedAtLogin: boolean
}

/** The kernel's routing (D163): its rules, and the rule a destination meets. */
export interface RoutingModule {
  rules(): Promise<{ computed?: boolean; kind: string; payload: string; target: string }[]>;
  test(host: string, port: number, network: string): Promise<{ needsKernel?: boolean; matched: boolean; index: number; computed?: boolean; kind: string; payload: string; target: string; chain: string[]; resolvedIp: string }>;
}

/** A mesh network of the running configuration (D164). */
export interface MeshNetwork {
  name: string; id: string; kind: string; state: "starting" | "needsLogin" | "waiting" | "online" | "failed";
  loginUrl: string; addresses: string[]; peerCount: number; nodeId: string; networkName: string; error: string;
}
export interface NetworksModule {
  status(): Promise<MeshNetwork[]>;
  login(name: string): Promise<string>;
}

export interface ExitOperations {
  registerWarp(via: string, protocol: string, reset: boolean): Promise<{ device: string; registeredAtMs: number }>
  listVpnGate(via: string, countries: string[], count: number): Promise<{ name: string; country: string; latency: number }[]>
  forgetExits(): Promise<void>
}

export interface OpenWeir {
  Networks: ExitOperations & NetworksModule
  Routing: RoutingModule
  Tunnel: Tunnel
  App: App
  Home: Home
  Profiles: Profiles
  Plans: Plans
  Accounts: Accounts
  Settings: Settings
  Activity: Activity
  Backup: Backup
  About: About
  I18n: I18n
  Desktop?: Desktop
}

