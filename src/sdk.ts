import {
  validateManifest,
  type AudioState,
  type GameManifest,
  type HostState,
} from "./protocol.js";
import type { GameResult, PlatformAdapter } from "./platform.js";
import { GameBudgieAdapter } from "./platforms/gamebudgie/adapter.js";
import { normalizeLocale, localizedGame } from "./i18n.js";
import { createGameInput, type GameInput, type InputOptions } from "./input/index.js";

/** Startup settings for the game runtime. */
export interface SDKOptions {
  /** Game identity, localized metadata and controls. */
  manifest: GameManifest;
  /** Initial language. A connected player can override it. */
  locale?: string;
  /** Optional publishing platform runtime. */
  adapter?: PlatformAdapter;
}

/** Call to detach a registered listener. */
export type Unsubscribe = () => void;
const defaultAudio = (): AudioState => ({ volume: 1, muted: false });

/** Game-side runtime. No platform service or engine is required. */
export class GameSDK extends EventTarget {
  private readonly abort = new AbortController();
  private readonly inputs = new Set<GameInput>();
  private readonly adapter: PlatformAdapter;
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
  private readonly prefix: string;
  /** Read player preferences and apply changes to the game's audio engine. */
  readonly audio = {
    /** Return a copy of the current audio settings. */
    getState: (): AudioState => ({ ...this.state.audio }),
    /**
     * Invoke the listener immediately and on subsequent changes.
     *
     * @param listener - Receives a fresh copy of the audio settings.
     * @returns A function that removes the listener.
     */
    onChange: (listener: (state: AudioState) => void): Unsubscribe => {
      const callback = () => listener({ ...this.state.audio });
      this.addEventListener("audiochange", callback);
      callback();
      return () => this.removeEventListener("audiochange", callback);
    },
  };
  /**
   * Synchronous JSON storage scoped to the game ID on the current origin.
   *
   * @remarks Browser storage and serialization errors propagate to the caller.
   */
  readonly storage = {
    /**
     * Read a saved value.
     *
     * @typeParam T - Expected JSON shape. The caller is responsible for validation.
     * @param key - Game-local key.
     * @returns Parsed JSON or null for a missing key.
     */
    get: <T = unknown>(key: string): T | null => {
      const raw = localStorage.getItem(this.prefix + key);
      return raw === null ? null : (JSON.parse(raw) as T);
    },
    /**
     * Write one JSON value.
     *
     * @param key - Game-local key.
     * @param value - Data to serialize.
     * @throws An error if serialization fails, the encoded value exceeds 256 KiB or storage rejects the write.
     */
    set: (key: string, value: unknown): void => {
      const json = JSON.stringify(value);
      if (json === undefined) throw new Error("Storage value must be JSON serializable");
      if (new TextEncoder().encode(json).length > 262144) throw new Error("Storage value exceeds 256 KiB");
      localStorage.setItem(this.prefix + key, json);
    },
    /** Delete one saved value from this game's namespace. */
    remove: (key: string): void => localStorage.removeItem(this.prefix + key),
  };

  /** Validate the manifest and connect to the parent player when launch parameters are present. */
  constructor(private readonly options: SDKOptions) {
    super();
    validateManifest(options.manifest);
    // Game data uses a distinct namespace from all player preferences.
    this.prefix = "gamebudgie:storage:" + options.manifest.id + ":";
    this.adapter = options.adapter ?? new GameBudgieAdapter(options.locale ?? navigator.language);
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
    this.initialization = this.adapter
      .initialize((event) => {
        if (this.disposed) return;
        if (event.type === "state") this.applyHost(event.state);
        else this.dispose();
      }, signal)
      .then(() => {
        if (this.disposed) throw new DOMException("SDK disposed", "AbortError");
        this.initialized = true;
        if (this.readySent) this.adapter.ready();
        this.updatePause();
      })
      .catch((error: unknown) => {
        this.dispose();
        throw error;
      });
    // Legacy synchronous callers may not await initialization.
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

  /** Whether the runtime is operating without a player connection. */
  get standalone(): boolean {
    return this.adapter.standalone;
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
      if (this.initialized) this.adapter.ready();
      this.updateActive();
    }
  }

  /**
   * Send a game outcome to the connected player.
   *
   * @param result - Outcome and optional metrics. Duration is in milliseconds.
   */
  reportResult(result: GameResult): void {
    if (!this.disposed) this.adapter.reportResult(result);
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

  private updateActive(): void {
    const active = this.initialized && this.readySent && this.started && !this.paused && !this.disposed;
    if (active === this.active) return;
    this.active = active;
    if (active) this.adapter.start();
    else this.adapter.stop();
  }

  private applyHost(next: HostState): void {
    const old = this.state;
    this.hostPaused = next.paused;
    this.state = { ...next, paused: old.paused, locale: normalizeLocale(next.locale) };
    if (old.audio.volume !== next.audio.volume || old.audio.muted !== next.audio.muted)
      this.dispatchEvent(new Event("audiochange"));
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
  }

  private updatePause(): void {
    // A visible iframe must still honor a pause requested by the player.
    const paused = !this.initialized || this.hostPaused || this.localHidden;
    if (paused === this.state.paused) {
      this.updateActive();
      return;
    }
    this.state = { ...this.state, paused };
    for (const input of this.inputs) input.setSuspended(paused);
    this.updateActive();
    this.dispatchEvent(new Event(paused ? "pause" : "resume"));
  }

  /** Release managed inputs and runtime listeners, then emit the dispose event once. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.updateActive();
    this.abort.abort();
    this.adapter.dispose();
    for (const input of this.inputs) input.dispose();
    this.inputs.clear();
    this.dispatchEvent(new Event("dispose"));
  }
}

/**
 * Start the game runtime.
 *
 * @param options - Manifest and initial language.
 * @returns A runtime that owns the inputs created through it.
 * @throws An error if manifest validation fails.
 */
export function createGameSDK(options: SDKOptions): GameSDK {
  return new GameSDK(options);
}
