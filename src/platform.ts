import type { GameShare, ShareStatus } from "./share.js";
import type { GameFailure, HostState, PadInput } from "./protocol.js";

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
export type PlatformEvent =
  { type: "pad"; input: PadInput } | { type: "state"; state: HostState } | { type: "dispose" };

/** Runtime boundary between the SDK and its publishing platform. */
export interface PlatformAdapter {
  /** Report a terminal failure before teardown. */
  failure?(failure: GameFailure): void;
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
  /** Notify a host of a round boundary without changing playback. */
  finish?(): void;
  /** Request sharing through the host. */
  share?(content: GameShare): Promise<ShareStatus>;
  /** Report an untrusted outcome. */
  reportResult?(result: GameResult): void;
  /** Read a namespaced string or null for a missing key. */
  getItem?(key: string): Promise<string | null>;
  /** Persist a namespaced string. */
  setItem?(key: string, value: string): Promise<void>;
  /** Delete a namespaced string. */
  removeItem?(key: string): Promise<void>;
  /** Check whether a placement is supported. */
  isAdSupported?(type: AdType): boolean;
  /** Resolve on confirmed close. After timeout, confirmClosed releases the pause without granting a reward. */
  showAd?(type: AdType, signal: AbortSignal, confirmClosed: () => void): Promise<AdResult>;
  /** Presentation deadline in milliseconds. Defaults to 60 seconds. */
  readonly adTimeoutMs?: number;
}
/** Supported placement kinds. */
export type AdType = "rewarded" | "interstitial";
/** Only completed confirms a reward. */
export type AdResult = "completed" | "failed" | "skipped" | "unavailable";
