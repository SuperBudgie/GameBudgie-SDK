import { isEnvelope, isHostState, PROTOCOL_VERSION } from "../../src/protocol.js";
import type { GameResult, PlatformAdapter, PlatformEvent } from "../../src/platform.js";

/** First-party iframe bridge, also used by trusted standalone builds. */
export class GameBudgieAdapter implements PlatformAdapter {
  private readonly abort = new AbortController();
  private invalid = false;
  private host?: { origin: string; session: string };

  /** Discover the first-party launch parameters. */
  constructor(private readonly locale: string) {
    const query = new URLSearchParams(location.search);
    const origin = query.get("gbParent"),
      session = query.get("gbSession");
    this.invalid = query.has("gbParent") || query.has("gbSession");
    if (window.parent !== window && origin && session) {
      try {
        const url = new URL(origin);
        if (url.origin === origin && ["http:", "https:"].includes(url.protocol)) {
          this.host = { origin, session };
          this.invalid = false;
        }
      } catch {
        /* Reject the malformed launch during initialization. */
      }
    }
  }

  /** Whether no first-party host was discovered. */
  get standalone(): boolean {
    return !this.host;
  }

  /** Subscribe before sending hello; resolve after the first valid snapshot. */
  initialize(onEvent: (event: PlatformEvent) => void, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const cancel = () => {
        reject(new DOMException("Platform initialization aborted", "AbortError"));
      };
      if (this.invalid) {
        reject(new Error("Invalid GameBudgie launch"));
        return;
      }
      if (signal.aborted) {
        cancel();
        return;
      }
      signal.addEventListener("abort", cancel, { once: true, signal: this.abort.signal });
      if (!this.host) {
        onEvent({
          type: "state",
          state: { paused: false, audio: { volume: 1, muted: false }, locale: this.locale },
        });
        resolve();
        return;
      }
      window.addEventListener(
        "message",
        (event) => {
          if (
            !this.host ||
            event.source !== window.parent ||
            event.origin !== this.host.origin ||
            !isEnvelope(event.data, this.host.session)
          )
            return;
          if (event.data.type === "state" && isHostState(event.data.payload)) {
            onEvent({ type: "state", state: event.data.payload });
            resolve();
          }
          if (event.data.type === "dispose" && event.data.payload === undefined) onEvent({ type: "dispose" });
        },
        { signal: this.abort.signal },
      );
      window.addEventListener(
        "keydown",
        (event) => {
          if (event.code === "Escape" && !event.repeat) {
            event.preventDefault();
            this.send("pause-request");
          }
        },
        { signal: this.abort.signal },
      );
      this.send("hello");
    });
  }

  /** Release bridge listeners. */
  dispose(): void {
    this.abort.abort();
  }

  /** Notify the first-party player that loading is complete. */
  ready(): void {
    this.send("ready");
  }

  /** First-party player currently requires no gameplay-start message. */
  start(): void {}

  /** First-party player currently requires no gameplay-stop message. */
  stop(): void {}

  /** Forward an untrusted outcome. */
  reportResult(result: GameResult): void {
    this.send("result", result);
  }

  /** Read a local save. */
  async getItem(key: string) {
    return localStorage.getItem(key);
  }
  /** Write a local save. */
  async setItem(key: string, value: string) {
    localStorage.setItem(key, value);
  }
  /** Delete a local save. */
  async removeItem(key: string) {
    localStorage.removeItem(key);
  }
  private send(type: string, payload?: unknown): void {
    if (this.host && !this.abort.signal.aborted)
      window.parent.postMessage(
        { version: PROTOCOL_VERSION, session: this.host.session, type, payload },
        this.host.origin,
      );
  }
}

/** Create the browser bridge selected by both first-party exporters. */
export function createAdapter(locale: string): PlatformAdapter {
  return new GameBudgieAdapter(locale);
}
