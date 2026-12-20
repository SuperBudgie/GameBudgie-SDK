import type { HostState } from "./protocol.js";

/** Untrusted game outcome reported to the host. */
export interface GameResult {
  /** Round outcome. */
  outcome: "win" | "loss" | "complete";
  /** Optional score. */
  score?: number;
  /** Optional level. */
  level?: number;
  /** Optional duration in milliseconds. */
  durationMs?: number;
}

/** Ordered platform notifications. */
export type PlatformEvent = { type: "state"; state: HostState } | { type: "dispose" };

/** Runtime boundary between the SDK and its publishing platform. */
export interface PlatformAdapter {
  /** Whether the game runs without a host. */
  readonly standalone: boolean;
  /** Connect and deliver the initial state before resolving. */
  initialize(onEvent: (event: PlatformEvent) => void, signal: AbortSignal): Promise<void>;
  /** Release platform resources. */
  dispose(): void;
  /** Notify the platform that loading is complete. */
  ready(): void;
  /** Notify the platform that effective gameplay started. */
  start(): void;
  /** Notify the platform that effective gameplay stopped. */
  stop(): void;
  /** Report an untrusted outcome. */
  reportResult(result: GameResult): void;
}
