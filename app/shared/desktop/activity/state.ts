import { batch, cleanup, Clipboard, computed, host, signal } from "nsh";
import { os } from "../../../ui/Desktop";
import { createFeedback } from "../../../ui/Feedback";
import { activityFixtures, levels, type Connection, type LogEntry } from "../../fixtures/activity";
import { samples } from "../../samples";
import { business } from "../../live";
import { businessActivity, maskLog } from "../../state/activity";
import { diagnosticsStore, type LogLevel } from "../../state/diagnostics";
import { words } from "./strings";

// 活动's state on the desktops, once recording is on (D47): the connections and the live rates, the log,
// and what the page does with them. It reads the same development source as the phone's
// (`fixtures/activity`) and masks the log as the phone does (`maskLog`). It is the desktop's own because
// the boards close a single connection without asking (only 全部关闭 and 清空 confirm, in the page), and
// keep the selection by the connection's id while the table re-sorts and filters.

export type SortKey = "host" | "rate" | "volume" | "duration";
export type Protocol = "all" | "TCP" | "UDP";

/** The log level of 设置 › 诊断 (D69) and the entries' own levels: one scale, from debug to error. */
const entryLevel: Record<LogLevel, LogEntry["level"]> = { debug: "debug", info: "info", warning: "warn", error: "errorLevel" };
export const logLevel: Record<LogEntry["level"], LogLevel> = { debug: "debug", info: "info", warn: "warning", errorLevel: "error" };

/** The policy group a connection went through: the route's first step ("流媒体 → 香港 01" → 流媒体). */
export const policyOf = (row: Connection) => row.route.split(" → ")[0];
/** The host without its port, and whether it is an address (IPv4, or IPv6 in brackets) rather than a name. */
export function hostOf(row: Connection) {
  const bare = row.host.replace(/:\d+$/, "");
  const v6 = /^\[(.+)\]$/.exec(bare);
  const name = v6 ? v6[1] : bare;
  return { name, ip: !!v6 || /^\d{1,3}(\.\d{1,3}){3}$/.test(name), v6: !!v6 };
}

/** The review scenario (launch parameter `activity`, with `samples`): `error` (the first read fails), `empty`,
 * `loading` (no answer) or `long` (hundreds of connections, thousands of lines). */
function source(): ReturnType<typeof activityFixtures> {
  // On the business layer (D161): its connections and its log, as the phone reads them (D147).
  const layer = business();
  if (layer) return businessActivity(layer);
  const asked = samples ? host.params.activity : undefined;
  if (asked === "error" || asked === "empty") return activityFixtures(os, asked);
  const api = activityFixtures(os, samples ? "ready" : "empty");
  if (asked === "loading") return { ...api, listActivity: () => new Promise<never>(() => {}) };
  if (asked === "long") return long(api);
  return api;
}

/** Many connections and lines, from the sample rows: for the long list's review and tests. */
function long(base: ReturnType<typeof activityFixtures>): ReturnType<typeof activityFixtures> {
  let rows: Connection[] = [];
  return {
    ...base,
    async listActivity() {
      const snapshot = await base.listActivity();
      rows = Array.from({ length: 400 }, (_, index) => {
        const row = snapshot.connections[index % snapshot.connections.length];
        return { ...row, id: index, host: index < snapshot.connections.length ? row.host : `n${index}.${row.host}`, rate: Math.round(row.rate / (1 + index / 7)),
          volume: row.volume + index * 37, duration: row.duration + index * 3, source: `192.168.1.12:${50000 + index}` };
      });
      const logs = Array.from({ length: 2000 }, (_, index): LogEntry => ({ id: 2000 - index, level: levels[(index * 7) % 3 + 1],
        time: new Date(38528000 - index * 4000).toISOString().slice(11, 19), message: `TCP ${rows[index % rows.length].host} → ${rows[index % rows.length].route}` }));
      return { ...snapshot, connections: rows, logs };
    },
    subscribe(receive) {
      return base.subscribe((_, arrived, history) => {
        rows = rows.map(row => ({ ...row, duration: row.duration + 1, volume: row.volume + row.rate }));
        receive(rows, arrived.map(entry => ({ ...entry, id: entry.id + 5000 })), history);
      });
    },
    async closeConnections(ids) {
      rows = rows.filter(row => !ids.includes(row.id));
      return rows;
    },
  };
}

export function createActivityState() {
  const api = source();
  const feedback = createFeedback();
  const phase = signal<"loading" | "ready" | "error">("loading");
  /** Loading has taken long enough to show (300 ms: shorter loads show nothing). */
  const slow = signal(false);
  const connections = signal<Connection[]>([]);
  const rates = signal<{ down: number; up: number }[]>([]);
  /** The log, newest first, as it arrives. */
  const entries = signal<LogEntry[]>([]);
  const pending = signal<LogEntry[]>([]);
  const paused = signal(false);
  const selected = signal<number | null>(null);
  const query = signal("");
  const protocol = signal<Protocol>("all");
  const policy = signal<string | null>(null);
  const sort = signal<{ key: SortKey; descending: boolean }>({ key: "rate", descending: true });
  const logQuery = signal("");
  /** The lowest level shown: 设置 › 诊断's log level, so the two stay one. */
  const level = () => entryLevel[diagnosticsStore.level()];

  const policies = computed(() => [...new Set(connections().map(policyOf))]);
  const shown = computed(() => {
    const text = query().trim().toLowerCase();
    const { key, descending } = sort();
    return connections().filter(row => (protocol() === "all" || row.protocol === protocol()) && (policy() === null || policyOf(row) === policy())
      && (!text || `${row.host} ${row.process} ${row.rule} ${row.route}`.toLowerCase().includes(text)))
      .sort((left, right) => {
        const order = key === "host" ? left.host.localeCompare(right.host) : left[key] - right[key];
        return (descending ? -order : order) || left.id - right.id;
      });
  });
  const detail = computed(() => connections().find(row => row.id === selected()) ?? null);
  /** The log shown, oldest first. */
  const logs = computed(() => {
    const text = logQuery().trim().toLowerCase();
    const lowest = levels.indexOf(level());
    return entries().filter(entry => levels.indexOf(entry.level) >= lowest && (!text || entry.message.toLowerCase().includes(text))).reverse();
  });

  let stop: (() => void) | undefined;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => { disposed = true; stop?.(); clearTimeout(timer); });
  const masked = (entry: LogEntry) => ({ ...entry, message: maskLog(entry.message) });
  async function load() {
    batch(() => { phase.set("loading"); slow.set(false); });
    clearTimeout(timer);
    timer = setTimeout(() => slow.set(true), 300);
    try {
      const snapshot = await api.listActivity();
      if (disposed) return;
      clearTimeout(timer);
      batch(() => {
        connections.set(snapshot.connections);
        rates.set(snapshot.samples);
        entries.set(snapshot.logs.map(masked));
        phase.set("ready");
      });
      stop?.();
      stop = api.subscribe((rows, arrived, history) => batch(() => {
        connections.set(rows);
        rates.set(history);
        if (arrived.length) (paused() ? pending : entries).update(previous => [...arrived.slice(-5000).reverse().map(masked), ...previous].slice(0, 5000));
      }));
    } catch {
      clearTimeout(timer);
      if (!disposed) phase.set("error");
    }
  }
  void load();

  const fail = () => feedback.show({ message: words.failed, error: true });
  /** Closes one connection at once (the boards ask only for 全部关闭); the row after it takes the selection. */
  async function close(row: Connection) {
    const list = shown();
    const at = list.findIndex(item => item.id === row.id);
    const next = list[at + 1] ?? list[at - 1];
    try {
      const rows = await api.closeConnections([row.id]);
      batch(() => {
        connections.set(rows);
        if (selected() === row.id) selected.set(next && rows.some(item => item.id === next.id) ? next.id : null);
      });
      feedback.show({ message: words.closed(row.host) });
    } catch { fail(); }
  }
  /** Closes every connection (the page asks first). */
  async function closeAll() {
    try {
      const rows = await api.closeConnections(connections().map(row => row.id));
      batch(() => { connections.set(rows); selected.set(null); });
      feedback.show({ message: words.closedAll });
    } catch { fail(); }
  }
  function togglePause() {
    batch(() => {
      if (paused()) {
        entries.set([...pending(), ...entries()].slice(0, 5000));
        pending.set([]);
      }
      paused.set(!paused());
    });
  }
  /** Empties the log shown (the page asks first). */
  function clear() {
    batch(() => { entries.set([]); pending.set([]); });
    feedback.show({ message: words.cleared });
  }
  const line = (entry: LogEntry) => `${entry.time} ${words.levels[entry.level]} ${entry.message}`;
  async function exportLogs() {
    try {
      await api.exportLogs(logs().map(line).join("\n"));
      feedback.show({ message: words.exported });
    } catch { fail(); }
  }
  async function copy(text: string, message: string) {
    try {
      if (await Clipboard.writeText(text) === "failed") return fail();
      feedback.show({ message });
    } catch { fail(); }
  }
  function sortBy(key: SortKey) {
    sort.update(current => current.key === key ? { key, descending: !current.descending } : { key, descending: key !== "host" });
  }
  return {
    phase, slow, load, feedback, connections, rates, shown, detail, selected, query, protocol, policy, policies, sort, sortBy,
    entries, logs, logQuery, level, setLevel: (value: LogEntry["level"]) => diagnosticsStore.setLevel(logLevel[value]),
    paused, pending, togglePause, clear, exportLogs, close, closeAll, copy, line,
  };
}
export type ActivityState = ReturnType<typeof createActivityState>;
