import { shareGame, type GameShare, type ShareStatus } from "../../src/share.js";
import {
  type GameFailure,
  isEnvelope,
  isPadInput,
  isHostState,
  PROTOCOL_VERSION,
} from "../../src/protocol.js";
import type { GameResult, PlatformAdapter, PlatformEvent } from "../../src/platform.js";

/** First-party iframe bridge, also used by trusted standalone builds. */
export class GameBudgieAdapter implements PlatformAdapter {
  private readonly abort = new AbortController();
  private invalid = false;
  private embedded?: { port: MessagePort; session: string };
  private host?: { origin: string; session: string };

  /** Discover the first-party launch parameters. */
  constructor(private readonly locale: string) {
    if (location.href === "about:srcdoc" && window.frameElement) {
      this.embedded = (
        window.frameElement as HTMLIFrameElement & {
          gameBudgieBridge?: { port: MessagePort; session: string };
        }
      ).gameBudgieBridge;
      if (this.embedded) return;
    }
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
      if (!this.host && !this.embedded) {
        onEvent({
          type: "state",
          state: { paused: false, audio: { volume: 1, muted: false }, locale: this.locale },
        });
        resolve();
        return;
      }
      const receive = (event: MessageEvent) => {
        const session = this.embedded?.session ?? this.host?.session;
        if (!session || !isEnvelope(event.data, session)) return;
        if (event.data.type === "pad" && isPadInput(event.data.payload))
          onEvent({ type: "pad", input: event.data.payload });
        if (event.data.type === "state" && isHostState(event.data.payload)) {
          onEvent({ type: "state", state: event.data.payload });
          resolve();
        }
        if (event.data.type === "dispose" && event.data.payload === undefined) {
          onEvent({ type: "dispose" });
          event.ports[0]?.postMessage("disposed");
          event.ports[0]?.close();
        }
      };
      if (this.embedded) this.embedded.port.onmessage = receive;
      else
        window.addEventListener(
          "message",
          (event) => {
            if (this.host && event.source === window.parent && event.origin === this.host.origin)
              receive(event);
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
    this.embedded?.port.close();
    this.abort.abort();
  }

  /** Forward a terminal session failure. */
  failure(failure: GameFailure) {
    this.send("failure", failure);
  }
  /** Signal load completion. */
  ready(): void {
    this.send("ready");
    if ((!this.host && !this.embedded) || typeof ResizeObserver === "undefined") return;
    const root = document.getElementById("game");
    if (!root || root.querySelector("#scene") instanceof HTMLCanvasElement) return;

    // Measure the game itself. Document scrollHeight includes the iframe viewport
    // and would prevent a shorter board from shrinking the frame again.
    let previous = 0;
    const observer = new ResizeObserver(() => {
      const height = Math.ceil(root.getBoundingClientRect().bottom + window.scrollY);
      if (height === previous) return;
      previous = height;
      this.send("content-height", height);
    });
    observer.observe(root, { box: "border-box" });
    this.abort.signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  }

  /** Report active play. */
  start(): void {
    this.send("gameplay-start");
  }

  /** Report suspended play. */
  stop(): void {
    this.send("gameplay-stop");
  }

  /** Notify the current host without publishing metrics. */
  finish(): void {
    this.send("finish");
  }

  /** Use a private reply channel so late replies cannot settle another request. */
  share(content: GameShare): Promise<ShareStatus> {
    if (!this.host && !this.embedded) return shareGame(document.title, content);
    const { port1, port2 } = new MessageChannel();
    return new Promise((resolve) => {
      const signal = this.abort.signal;
      let started = false;
      const cancel = () => complete(started ? "unavailable" : "cancelled");
      const timer = setTimeout(() => complete("unavailable"), 60000);
      function complete(status: ShareStatus) {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        port1.close();
        resolve(status);
      }
      signal.addEventListener("abort", cancel, { once: true });
      port1.onmessage = ({ data }) => {
        // The host owns the confirmation deadline. Native sheets have no fixed duration.
        if (data === "confirming" || data === "sharing") {
          clearTimeout(timer);
          if (data === "sharing") started = true;
          return;
        }
        complete(["shared", "copied", "failed", "cancelled", "unavailable"].includes(data) ? data : "failed");
      };
      try {
        this.send("share", content, [port2]);
      } catch {
        port2.close();
        complete("failed");
      }
    });
  }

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
  private send(type: string, payload?: unknown, transfer: Transferable[] = []): void {
    if (this.embedded && !this.abort.signal.aborted)
      this.embedded.port.postMessage(
        {
          version: PROTOCOL_VERSION,
          session: this.embedded.session,
          type,
          payload,
        },
        transfer,
      );
    if (this.host && !this.abort.signal.aborted)
      window.parent.postMessage(
        { version: PROTOCOL_VERSION, session: this.host.session, type, payload },
        this.host.origin,
        transfer,
      );
  }
}

/** Create the browser bridge selected by both first-party exporters. */
export function createAdapter(locale: string): PlatformAdapter {
  return new GameBudgieAdapter(locale);
}
