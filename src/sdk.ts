import {
  validateManifest,
  isEnvelope,
  isHostState,
  PROTOCOL_VERSION,
  type AudioState,
  type GameManifest,
  type HostState,
} from "./protocol.js";
import { normalizeLocale, localizedGame } from "./i18n.js";
import { createGameInput, type GameInput, type InputOptions } from "./input/index.js";

/** Startup settings for the game runtime. */
export interface SDKOptions {
  /** Game identity, localized metadata and controls. */
  manifest: GameManifest;
  /** Initial language. A connected player can override it. */
  locale?: string;
}

/** Call to detach a registered listener. */
export type Unsubscribe = () => void;
const defaultAudio = (): AudioState => ({ volume: 1, muted: false });

/** Game-side runtime. No platform service or engine is required. */
export class GameSDK extends EventTarget {
  private readonly abort = new AbortController();
  private readonly inputs = new Set<GameInput>();
  private host?: { origin: string; session: string };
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
    const query = new URLSearchParams(location.search);
    const origin = query.get("gbParent"),
      session = query.get("gbSession");
    if (window.parent !== window && origin && session) {
      try {
        const url = new URL(origin);
        if (url.origin === origin && ["http:", "https:"].includes(url.protocol))
          this.host = { origin, session };
      } catch {
        /* Standalone fallback. */
      }
    }
    this.state = {
      paused: this.localHidden || !!this.host,
      audio: defaultAudio(),
      locale: normalizeLocale(options.locale ?? navigator.language),
    };
    // Wait for the first host snapshot before accepting input in an embedded game.
    this.hostPaused = !!this.host;
    const signal = this.abort.signal;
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
        if (event.data.type === "state" && isHostState(event.data.payload))
          this.applyHost(event.data.payload);
        if (event.data.type === "dispose") this.dispose();
      },
      { signal },
    );
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.code === "Escape" && !event.repeat && this.host) {
          event.preventDefault();
          this.send("pause-request");
        }
      },
      { signal },
    );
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
    this.send("hello");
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
    return !this.host;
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
      this.send("ready");
    }
  }

  /**
   * Send a game outcome to the connected player.
   *
   * @param result - Outcome and optional metrics. Duration is in milliseconds.
   */
  reportResult(result: {
    outcome: "win" | "loss" | "complete";
    score?: number;
    level?: number;
    durationMs?: number;
  }): void {
    this.send("result", result);
  }

  private send(type: string, payload?: unknown): void {
    if (this.host)
      window.parent.postMessage(
        { version: PROTOCOL_VERSION, session: this.host.session, type, payload },
        this.host.origin,
      );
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
    const paused = this.hostPaused || this.localHidden;
    if (paused === this.state.paused) return;
    this.state = { ...this.state, paused };
    for (const input of this.inputs) input.setSuspended(paused);
    this.dispatchEvent(new Event(paused ? "pause" : "resume"));
  }

  /** Release managed inputs and runtime listeners, then emit the dispose event once. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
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
