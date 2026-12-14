import { signal } from "nsh";

// 测速 (D73): how a node's latency is measured, and the URL test's settings. The kernel measures;
// until it does, they are kept here.

/** A request to the test URL through the node (closest to use); a connection to it through the node
 * without a request; the TCP handshake to the node's server; a ping of it. */
export type LatencyMethod = "url" | "connect" | "tcp" | "icmp";

export interface LatencySettings {
  method: LatencyMethod;
  /** What the URL test and Connect reach. */ url: string;
  /** Seconds before a node counts as not answering. */ timeout: number;
  /** Nodes measured at once. */ concurrency: number;
}

export const latencyDefaults: LatencySettings = { method: "url", url: "https://www.gstatic.com/generate_204", timeout: 5, concurrency: 8 };

export function createLatency() {
  const value = signal<LatencySettings>({ ...latencyDefaults });
  return {
    value: () => value(),
    set: (patch: Partial<LatencySettings>) => value.update(item => ({ ...item, ...patch })),
    reset: () => value.set({ ...latencyDefaults }),
  };
}

export const latencyStore = createLatency();
