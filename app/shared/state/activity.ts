import { samples } from "../samples";
import { cleanup, Clipboard, computed, signal } from "nsh";
import { confirmAction, createFeedback } from "../../ui/Feedback";
import type { Platform } from "../../ui/FormControls";
import { activityFixtures, levels, type Connection, type LogEntry, type Scenario } from "../fixtures/activity";
import { activity } from "../strings/activity";
import { common, translate, type Language } from "../strings/feedback";

export function maskLog(text: string) {
  return text.replace(/\b[a-z][\w+.-]*:\/\/\S+/gi, "***")
    .replace(/(authorization|password|passwd|token|credential|secret|api[-_]?key|密码|凭证)["']?\s*[:：=].*/gi, "$1=***");
}

export function createActivity(platform: Platform, language: () => Language, scenario: Scenario = samples ? "ready" : "empty") {
  const api = activityFixtures(platform, scenario);
  const feedback = createFeedback();
  const text = (key: keyof typeof activity) => translate(language(), activity[key]);
  const phase = signal<"loading" | "ready" | "error">("loading");
  const connections = signal<Connection[]>([]);
  const samples = signal<{ down: number; up: number }[]>([]);
  const entries = signal<LogEntry[]>([]);
  const paused = signal(false);
  const pending = signal<LogEntry[]>([]);
  const selected = signal<number | null>(null);
  const detail = computed(() => connections().find(row => row.id === selected()));
  const protocol = signal<"all" | "TCP" | "UDP">("all");
  const query = signal("");
  const logQuery = signal("");
  const level = signal<LogEntry["level"]>("info");
  const sort = signal<"rate" | "volume" | "duration" | "host">("rate");
  const descending = signal(true);
  const filtered = computed(() => connections().filter(row => (protocol() === "all" || protocol() === row.protocol)
    && `${row.host} ${row.process} ${row.rule}`.toLowerCase().includes(query().trim().toLowerCase())).sort((left, right) => {
    const key = sort();
    const order = key === "host" ? left.host.localeCompare(right.host) : left[key] - right[key];
    return descending() ? -order : order;
  }));
  const logs = computed(() => entries().filter(entry => levels.indexOf(entry.level) >= levels.indexOf(level())
    && entry.message.toLowerCase().includes(logQuery().trim().toLowerCase())));
  let stop: (() => void) | undefined;
  let disposed = false;
  cleanup(() => { disposed = true; stop?.(); });
  async function load() {
    phase.set("loading");
    try {
      const snapshot = await api.listActivity();
      if (disposed) return;
      connections.set(snapshot.connections);
      samples.set(snapshot.samples);
      entries.set(snapshot.logs.map(entry => ({ ...entry, message: maskLog(entry.message) })));
      phase.set("ready");
      stop = api.subscribe((rows, entry, history) => {
        connections.set(rows);
        samples.set(history);
        if (entry) (paused() ? pending : entries).update(previous => [{ ...entry, message: maskLog(entry.message) }, ...previous].slice(0, 500));
      });
    } catch { phase.set("error"); }
  }
  void load();
  function togglePause() {
    if (paused()) {
      entries.set([...pending(), ...entries()].slice(0, 500));
      pending.set([]);
    }
    paused.set(!paused());
  }
  function clear() {
    const previous = entries();
    entries.set([]);
    feedback.show({ message: text("cleared"), undo: () => entries.update(current => [...current, ...previous].slice(0, 500)) });
  }
  const fail = () => feedback.show({ message: translate(language(), common.failed), error: true });
  async function close(row?: Connection) {
    const ids = row ? [row.id] : connections().map(item => item.id);
    try {
      if (!await confirmAction(language(), text(row ? "one" : "question"),
        `${row?.host ?? `${text("connections")} · ${ids.length}`}\n${text("impact")}`, text(row ? "close" : "closeAll"))) return;
      connections.set(await api.closeConnections(ids));
      selected.set(null);
      feedback.show({ message: text(row ? "closed" : "closedAll") });
    } catch { fail(); }
  }
  async function output(copy: boolean) {
    const content = logs().map(entry => `${entry.time} ${text(entry.level)} ${entry.message}`).join("\n");
    try {
      if (copy) {
        if (await Clipboard.writeText(content) === "failed") return fail();
      } else await api.exportLogs(content);
      feedback.show({ message: copy ? text("copied") : translate(language(), common.exported) });
    } catch { fail(); }
  }
  return { phase, load, feedback, text, connections, filtered, detail, selected, protocol, query, sort, descending,
    samples, logs, logQuery, level, paused, pending, togglePause, clear, close, output };
}

/** Whether connections and logs are recorded (D47): off until turned on in 设置, where they are then read. */
export const activityLogging = signal(false);
