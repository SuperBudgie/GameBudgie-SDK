import { isGameShare } from "./share.js";
import type { GameShare, ShareStatus } from "./share.js";
import { validateManifest, type AudioState, type GameManifest, type HostState } from "./protocol.js";
import type { GameResult, PlatformAdapter } from "./platform.js";
import { storageFor, adsFor } from "./services.js";
import { isHostState } from "./protocol.js";
import { normalizeLocale, localizedGame } from "./i18n.js";
import { createGameInput, type GameInput, type InputOptions } from "./input/index.js";

/** Startup settings for the game runtime. */
export interface RuntimeOptions {
  /** Game identity, localized metadata and controls. */
  manifest: GameManifest;
  /** Initial language. A connected player can override it. */
  locale?: string;
}

const defaultAudio = (): AudioState => ({ volume: 1, muted: false });

/** Game-side runtime. No platform service or engine is required. */
export class GameRuntime extends EventTarget {
  private readonly abort = new AbortController();
  private readonly inputs = new Set<GameInput>();

  private initialized = false;
  private started = false;
  private active = false;
  /** Resolves after platform initialization; rejects on failure or cancellation. */
  readonly initialization: Promise<void>;
  private state: HostState;
  private readySent = false;
  private disposed = false;
  private localHidden = document.hidden;
  private hostPaused = false;
  private adPaused = false;
  /** Current platform preferences before temporary muting. */
  get audio(): AudioState {
    return { ...this.state.audio };
  }
  /** Asynchronous JSON saves. */
  readonly storage: ReturnType<typeof storageFor>;
  /** Optional ad placements. */
  readonly ads: ReturnType<typeof adsFor>;
  /** Initialize with a platform selected outside the runtime. */
  constructor(
    private readonly options: RuntimeOptions,
    private readonly adapter: PlatformAdapter,
  ) {
    super();
    validateManifest(options.manifest);
    this.storage = storageFor(adapter, options.manifest.id, this.abort.signal, () => this.initialized);
    this.ads = adsFor(
      adapter,
      this.abort.signal,
      () => this.initialized,
      (value) => {
        this.adPaused = value;
        if (!this.disposed) this.updatePause();
      },
    );
    this.state = {
      paused: true,
      audio: defaultAudio(),
      locale: normalizeLocale(options.locale ?? navigator.language),
    };
    this.hostPaused = true;
    const signal = this.abort.signal;
    document.addEventListener(
      "visibilitychange",
      () => {
        this.localHidden = document.hidden;
        this.updatePause();
      },
      { signal },
    );
    window.addEventListener(
      "pagehide",
      () => {
        this.localHidden = true;
        this.updatePause();
      },
      { signal },
    );
    window.addEventListener(
      "pageshow",
      () => {
        this.localHidden = document.hidden;
        this.updatePause();
      },
      { signal },
    );
    let received = false;
    this.initialization = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Platform initialization timed out")), 15000);
      const cancel = () => {
        clearTimeout(timer);
        reject(new DOMException("SDK disposed", "AbortError"));
      };
      signal.addEventListener("abort", cancel, { once: true });
      adapter
        .initialize((event) => {
          if (this.disposed) return;
          if (event.type === "pad") {
            if (!this.paused) for (const input of this.inputs) input.applyPad(event.input);
            return;
          }
          if (event.type === "state") {
            if (!isHostState(event.state)) {
              reject(new Error("Invalid platform state"));
              return;
            }
            received = true;
            this.applyHost(event.state);
          } else this.dispose();
        }, signal)
        .then(() => {
          clearTimeout(timer);
          signal.removeEventListener("abort", cancel);
          if (!received) reject(new Error("Missing initial platform state"));
          else resolve();
        }, reject);
    })
      .then(() => {
        if (this.disposed) throw new DOMException("SDK disposed", "AbortError");
        this.initialized = true;
        if (this.readySent) this.notify(() => this.adapter.ready());
        this.updatePause();
      })
      .catch((error: unknown) => {
        this.fail("initialization", error);
        throw error;
      });
    // Direct runtime tests may cancel before awaiting the connection.
    void this.initialization.catch(() => {});
  }

  /** Current normalized language tag. */
  get locale(): string {
    return this.state.locale;
  }

  /** Whether the host or document visibility is suspending gameplay. */
  get paused(): boolean {
    return this.state.paused;
  }

  /**
   * Create input that follows player pause, language and camera settings.
   *
   * @param options - Scene, container and overlay visibility policy.
   * @returns A controller managed by this runtime.
   * @throws An error if the runtime has already been disposed.
   */
  createInput(options: Omit<InputOptions, "config" | "locale">): GameInput {
    if (this.disposed) throw new Error("SDK is disposed");
    const input = createGameInput({
      ...options,
      config: localizedGame(this.options.manifest, this.locale).input,
      locale: this.locale,
    });
    this.inputs.add(input);
    input.setSuspended(this.paused);
    if (this.state.cameraJoystick !== undefined) input.setCameraJoystickVisible(this.state.cameraJoystick);
    return input;
  }

  /** Signal that assets and the game loop are ready. Idempotent. */
  ready(): void {
    if (!this.readySent && !this.disposed) {
      this.readySent = true;
      if (this.initialized) this.notify(() => this.adapter.ready());
      this.updateActive();
    }
  }

  /** Notify without stopping the engine or prescribing a result. */
  finish(): void {
    if (this.readySent && !this.disposed) this.notify(() => this.adapter.finish?.());
  }

  /** Forward share requests only for a live, ready session. */
  async share(content: GameShare = {}): Promise<ShareStatus> {
    if (!this.readySent || this.disposed || !this.adapter.share) return "unavailable";
    try {
      if (!isGameShare(content)) return "failed";
      return await this.adapter.share(content);
    } catch {
      return "failed";
    }
  }

  /**
   * Send a game outcome to the connected player.
   *
   * @param result - Outcome and optional metrics. Duration is in milliseconds.
   */
  reportResult(result: GameResult): void {
    if (this.initialized && !this.disposed) this.notify(() => this.adapter.reportResult?.(result));
  }

  /** Express gameplay intent without controlling the engine. */
  start(): void {
    if (this.disposed) return;
    this.started = true;
    this.updateActive();
  }

  /** Clear gameplay intent, including while suspended. */
  stop(): void {
    this.started = false;
    this.updateActive();
  }

  private notify(operation: () => void) {
    try {
      operation();
    } catch (error) {
      this.dispatchEvent(new CustomEvent("platformerror", { detail: error }));
    }
  }
  private updateActive(): void {
    const active = this.initialized && this.readySent && this.started && !this.paused && !this.disposed;
    if (active === this.active) return;
    this.active = active;
    if (active) this.notify(() => this.adapter.start());
    else this.notify(() => this.adapter.stop());
  }

  private applyHost(next: HostState): void {
    const old = this.state;
    this.hostPaused = next.paused;
    this.state = {
      ...next,
      audio: { ...next.audio },
      paused: old.paused,
      locale: normalizeLocale(next.locale),
    };

    if (old.locale !== this.state.locale) {
      const labels = localizedGame(this.options.manifest, this.locale).input.actions;
      for (const input of this.inputs) input.setLocale(this.locale, labels);
      this.dispatchEvent(new Event("localechange"));
    }
    if (old.cameraJoystick !== next.cameraJoystick)
      for (const input of this.inputs)
        input.setCameraJoystickVisible(
          next.cameraJoystick ?? this.options.manifest.input?.camera?.showJoystick ?? false,
        );
    this.updatePause();
    if (!this.disposed && (old.audio.volume !== next.audio.volume || old.audio.muted !== next.audio.muted))
      this.dispatchEvent(new Event("audiochange"));
  }

  private updatePause(): void {
    // A visible iframe must still honor a pause requested by the player.
    const paused = !this.initialized || this.hostPaused || this.localHidden || this.adPaused;
    if (paused === this.state.paused) {
      this.updateActive();
      return;
    }
    this.state = { ...this.state, paused };
    for (const input of this.inputs) this.notify(() => input.setSuspended(paused));
    this.updateActive();
    this.dispatchEvent(new Event(paused ? "pause" : "resume"));
  }

  /** End a failed session without exposing engine error details across origins. */
  fail(phase: "initialization" | "load" | "play", error: unknown) {
    if (this.disposed) return;
    this.stop();
    this.notify(() =>
      this.adapter.failure?.({
        phase,
        code: phase.toUpperCase() + "_FAILED",
        message: "Game " + phase + " failed",
      }),
    );
    this.dispatchEvent(new CustomEvent("failure", { detail: error }));
    this.dispose();
  }
  /** Release managed inputs and runtime listeners, then emit the dispose event once. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.state.paused = true;
    this.updateActive();
    this.notify(() => this.abort.abort());
    this.notify(() => this.adapter.dispose());
    for (const input of this.inputs) this.notify(() => input.dispose());
    this.inputs.clear();
    this.dispatchEvent(new Event("dispose"));
  }
}
