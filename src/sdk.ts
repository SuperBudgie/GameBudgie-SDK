import type { GameShare, ShareStatus } from "./share.js";
import { GameRuntime } from "./runtime.js";
import { createAdapter } from "./binding.js";
import { InputState } from "./input/state.js";
import type { GameInput } from "./input/index.js";
import type { GameManifest } from "./protocol.js";
import type { GameResult, PlatformAdapter } from "./platform.js";
export { StorageError } from "./services.js";

/** Services shared by every callback and the factory result. */
export interface Game {
  /** Stable input handle, neutral until the scene is mounted. */
  readonly input: Pick<
    GameInput,
    "readFrame" | "cancel" | "camera" | "addEventListener" | "removeEventListener"
  >;
  /** Namespaced asynchronous saves. */
  readonly storage: GameRuntime["storage"];
  /** Optional ad placements. */
  readonly ads: GameRuntime["ads"];
  /** Current language tag. */
  readonly locale: string;
  /** True while loading, suspended or disposed. */
  readonly paused: boolean;
  /** Notify the host once per finished round. The game owns its end screen. */
  finish(): void;
  /** Share this game, optionally with custom text and an image. */
  share(content?: GameShare): Promise<ShareStatus>;
  /** Publish an untrusted result. */
  reportResult(result: GameResult): void;
  /** Release resources once. */
  dispose(): void;
}
/** Register engine callbacks before loading resources. */
export interface GameOptions {
  /** Input and game metadata. */
  manifest: GameManifest;
  /** Cancel startup including asynchronous loading. */
  signal?: AbortSignal;
  /** Resolve once assets and the scene are ready. */
  onLoad(game: Game): void | Promise<void>;
  /** Start or resume synchronously. Complete asynchronous setup in onLoad. */
  onPlay(game: Game): void | undefined;
  /** Suspend the engine. */
  onPause(game: Game): void | undefined;
  /** Apply effective audio settings. */
  onVolumeChange?(game: Game, volume: number, muted: boolean): void | undefined;
  /** Refresh localized content. */
  onLocaleChange?(game: Game, locale: string): void | undefined;
  /** Release engine resources, including partially loaded assets. */
  onDispose(game: Game): void | undefined;
}

function requireSync(name: Exclude<keyof GameOptions, "onLoad" | "manifest" | "signal">, result: unknown) {
  if (result != null && typeof (result as PromiseLike<unknown>).then === "function") {
    void Promise.resolve(result).catch(() => {});
    throw new TypeError(name + " must be synchronous");
  }
}

class SceneInput extends EventTarget {
  private controller?: GameInput;
  private neutral = new InputState();
  constructor() {
    super();
    this.neutral.setCameraEnabled(false);
  }
  private enabled?: boolean;
  readonly camera = {
    setEnabled: (value: boolean) => {
      this.enabled = value;
      this.controller?.camera.setEnabled(value);
    },
    getEnabled: () => this.controller?.camera.getEnabled() ?? this.neutral.cameraEnabled,
  };
  readFrame() {
    return this.controller?.readFrame() ?? this.neutral.readFrame();
  }
  cancel() {
    this.controller?.cancel();
  }
  attach(controller: GameInput) {
    this.controller = controller;
    if (this.enabled !== undefined) controller.camera.setEnabled(this.enabled);
    controller.addEventListener("tap", (event) =>
      this.dispatchEvent(new CustomEvent("tap", { detail: (event as CustomEvent).detail })),
    );
  }
}

/** Load a game using the platform selected at build time. */
export async function createGame(options: GameOptions): Promise<Game> {
  options.signal?.throwIfAborted();
  return connectGame(options, createAdapter(navigator.language));
}

/** Internal composition point for the runtime and adapter contract tests. */
export async function connectGame(options: GameOptions, adapter: PlatformAdapter): Promise<Game> {
  const { signal, manifest } = options;
  signal?.throwIfAborted();
  for (const key of ["onLoad", "onPlay", "onPause", "onDispose"] as const)
    if (typeof options[key] !== "function") throw new TypeError("Missing callback: " + key);
  const runtime = new GameRuntime({ manifest }, adapter);
  let phase: "load" | "play" = "load";
  const cancel = () => runtime.dispose();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    if (signal?.aborted) cancel();
    await runtime.initialization;
    signal?.throwIfAborted();
    const input = new SceneInput();
    let loaded = false,
      disposed = false;
    const game: Game = {
      input,
      storage: runtime.storage,
      ads: runtime.ads,
      get paused() {
        return !loaded || runtime.paused || disposed;
      },
      get locale() {
        return runtime.locale;
      },
      finish: () => runtime.finish(),
      share: (content) => runtime.share(content),
      reportResult: (result) => runtime.reportResult(result),
      dispose: cancel,
    };
    const aborted = () => new DOMException("Game disposed", "AbortError");
    const interrupted = new Promise<never>((_, reject) => {
      runtime.addEventListener(
        "dispose",
        () => {
          disposed = true;
          reject(aborted());
          try {
            requireSync("onDispose", options.onDispose(game));
          } catch (error) {
            console.error(error);
          }
        },
        { once: true },
      );
    });
    const locale = game.locale;
    await Promise.race([
      interrupted,
      Promise.resolve().then(() => {
        if (disposed) throw aborted();
        return options.onLoad(game);
      }),
    ]);
    if (disposed) throw aborted();
    const root = document.getElementById("game");
    if (!root) throw new Error("Missing #game root");
    const config = manifest.input;
    if (config && (config.camera || config.movement || config.actions?.length)) {
      const scene = root.querySelector<HTMLElement>("#scene");
      if (!(scene instanceof HTMLElement)) throw new Error("Input requires a #scene element inside #game");
      input.attach(runtime.createInput({ root, scene }));
    }
    let previous = "";
    function syncAudio() {
      const { volume, muted } = runtime.audio;
      const effective = muted || game.paused;
      const key = volume + ":" + effective;
      if (key === previous) return;
      previous = key;
      requireSync("onVolumeChange", options.onVolumeChange?.(game, volume, effective));
    }
    // A platform may synchronously resume inside ready(). Record delivery before calling the engine.
    let deliveredPaused = true;
    function syncPlayback() {
      if (disposed) return;
      syncAudio();
      if (disposed) return;
      if (deliveredPaused === game.paused) return;
      deliveredPaused = game.paused;
      if (deliveredPaused) {
        runtime.stop();
        requireSync("onPause", options.onPause(game));
      } else {
        requireSync("onPlay", options.onPlay(game));
        if (!game.paused) runtime.start();
      }
    }
    function syncLocale() {
      requireSync("onLocaleChange", options.onLocaleChange?.(game, game.locale));
    }
    function observe(type: string, callback: () => void) {
      runtime.addEventListener(type, () => {
        if (disposed) return;
        try {
          callback();
        } catch (error) {
          runtime.fail("play", error);
        }
      });
    }
    observe("audiochange", syncAudio);
    observe("localechange", syncLocale);
    observe("pause", syncPlayback);
    observe("resume", syncPlayback);
    loaded = true;
    if (locale !== game.locale) syncLocale();
    if (disposed) throw aborted();
    syncAudio();
    if (disposed) throw aborted();
    phase = "play";
    runtime.ready();
    if (!game.paused) syncPlayback();
    if (disposed) throw aborted();
    return game;
  } catch (error) {
    runtime.fail(phase, error);
    throw error;
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}
