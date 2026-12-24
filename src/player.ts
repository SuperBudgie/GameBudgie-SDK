import { isGameShare, shareGame, type GameShare, type ShareStatus } from "./share.js";
import {
  isGameFailure,
  isResult,
  isEnvelope,
  isAudioState,
  validateManifest,
  PROTOCOL_VERSION,
  type AudioState,
  type GameManifest,
  type HostState,
} from "./protocol.js";
import { localizedGame, messagesFor, normalizeLocale, textDirection } from "./i18n.js";

/** Mount point, game location and initial player preferences. */
export interface PlayerOptions {
  /** Allow playback immediately after loading. */
  autoplay?: boolean;
  /** Positive loading deadline in milliseconds. Defaults to 20000. */
  loadTimeoutMs?: number;
  /** Container for the player interface and game frame. */
  root: HTMLElement;
  /** Game metadata used to resolve the entry and localized controls. */
  manifest: GameManifest;
  /** Directory URL containing the game entry. Must end in a slash. */
  gameBase: string | URL;
  /** Initial language tag. Defaults to the browser language. */
  locale?: string;
  /** Same-origin games are permitted only for trusted developer builds. */
  trustedLocal?: boolean;
  /** Self-contained game document for trusted local builds only. */
  embeddedHtml?: string;
  /** Initial audio settings. Valid values take precedence over saved preferences. */
  audio?: AudioState;
}

const PREF = "gamebudgie:player:audio";

function loadAudio(): AudioState {
  try {
    const value = JSON.parse(localStorage.getItem(PREF) ?? "null");
    if (isAudioState(value)) return value;
  } catch {
    /* Storage may be unavailable. */
  }
  return { volume: 1, muted: false };
}

const CSS = /* CSS */ `
  :host {
    display: block;
    font:
      14px system-ui,
      sans-serif;
    color: #eef4fb;
    background: #111827;
    box-sizing: border-box;
  }
  dialog {
    max-width: min(85%, 28rem);
    overflow-wrap: anywhere;
    background: #321c15;
    color: white;
    border: 1px solid #925334;
    border-radius: 16px;
  }
  dialog::backdrop { background: #0009; }
  dialog button:first-of-type { background: #ffbf30; color: #241308; margin-inline-end: 1rem; }
  .shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    overflow: hidden;
  }
  .stage {
    position: relative;
    flex: 1;
    min-height: 0;
    background: #111827;
  }
  iframe {
    display: block;
    border: 0;
    width: 100%;
    height: 100%;
    position: absolute;
    inset: 0;
  }
  .status {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: #111827;
    color: white;
    text-align: center;
    padding: 12px;
  }
  .status[hidden] {
    display: none;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 8px;
    background: #202c3c;
  }
  button,
  select {
    font: inherit;
    color: inherit;
    background: #344458;
    border: 1px solid #64748b;
    border-radius: 6px;
    padding: 8px;
    min-height: 40px;
    cursor: pointer;
  }
  input[type="range"] {
    width: clamp(72px, 16vw, 144px);
    accent-color: #8ab4f8;
  }
  .title {
    font-weight: 600;
    margin-inline-end: auto;
  }
  button:focus-visible,
  input:focus-visible,
  select:focus-visible {
    outline: 2px solid #8ab4f8;
    outline-offset: 2px;
  }
`;

/** Reusable host player. All game communication is versioned and origin checked. */
export class GamePlayer extends EventTarget {
  private readonly abort = new AbortController();
  private readonly host = document.createElement("div");
  private readonly shell = document.createElement("div");
  private readonly iframe = document.createElement("iframe");
  private readonly status = document.createElement("div");
  private readonly bar = document.createElement("div");
  private readonly title = document.createElement("span");
  private readonly pauseButton = document.createElement("button");
  private readonly muteButton = document.createElement("button");
  private readonly restartButton = document.createElement("button");
  private readonly shareButton = document.createElement("button");
  private readonly fullscreenButton = document.createElement("button");
  private readonly cameraButton = document.createElement("button");
  private readonly volume = document.createElement("input");
  private readonly entry: URL;
  private cancelShare?: () => void;
  private session = "";
  private embeddedPort?: MessagePort;
  private readonly shareFile?: File;
  private readonly loadTimeoutMs: number;
  private closing: Promise<void> | undefined;
  private connected = false;
  private disposal?: Promise<void>;
  private state: HostState;
  private userPaused = false;
  private hidden = document.hidden;
  private ready = false;
  private active = false;
  /** Last reported effective play state. */
  get playing() {
    return this.active;
  }
  private failed = false;
  private timer?: ReturnType<typeof setTimeout>;

  /**
   * Mount the player and begin the first game session.
   *
   * @throws An error for invalid metadata, an unsupported base URL or a same-origin game without explicit trust.
   */
  constructor(private readonly options: PlayerOptions) {
    super();
    validateManifest(options.manifest);
    const timeout = options.loadTimeoutMs ?? 20000;
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647)
      throw new RangeError("Invalid loadTimeoutMs");
    this.loadTimeoutMs = timeout;
    const base = new URL(options.gameBase, location.href);
    if (options.embeddedHtml !== undefined && (!options.trustedLocal || !options.embeddedHtml))
      throw new Error("Embedded games require a trusted local document");
    if (
      !base.pathname.endsWith("/") ||
      base.search ||
      base.hash ||
      (!["http:", "https:"].includes(base.protocol) && !(options.embeddedHtml && base.protocol === "file:"))
    )
      throw new Error("Invalid game base URL");
    this.entry = new URL(options.manifest.entry, base);
    if (this.entry.origin === location.origin && !options.trustedLocal)
      throw new Error("Same-origin games require explicit trustedLocal opt-in");
    this.state = {
      paused: this.hidden,
      audio: options.audio && isAudioState(options.audio) ? { ...options.audio } : loadAudio(),
      locale: normalizeLocale(options.locale ?? navigator.language),
    };
    if (location.protocol === "file:" && options.embeddedHtml && navigator.canShare) {
      // Capture only the original document before any session UI is mounted.
      const file = new File(["<!doctype html>\n", document.documentElement.outerHTML], "game.html", {
        type: "text/html",
      });
      if (navigator.canShare({ files: [file] })) this.shareFile = file;
    }
    this.mount();
    this.bindSession(this.abort.signal);
    this.bindToolbar(this.abort.signal);
    this.bindLifecycle(this.abort.signal);
    this.restart();
  }

  private mount(): void {
    const { root, manifest } = this.options;
    const shadow = this.host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = CSS;
    this.host.style.height = "100%";
    this.shell.className = "shell";
    this.bar.className = "bar";
    this.title.className = "title";
    const stage = document.createElement("div");
    stage.className = "stage";
    this.status.className = "status";
    this.status.setAttribute("role", "status");
    this.iframe.setAttribute("sandbox", "allow-scripts allow-same-origin");
    this.iframe.setAttribute("allow", "autoplay; fullscreen");
    this.iframe.allowFullscreen = true;
    stage.append(this.iframe, this.status);
    this.volume.type = "range";
    this.volume.min = "0";
    this.volume.max = "100";
    this.volume.step = "1";
    this.bar.append(
      this.title,
      this.pauseButton,
      this.restartButton,
      this.muteButton,
      this.volume,
      this.cameraButton,
      this.fullscreenButton,
      this.shareButton,
    );
    this.cameraButton.hidden = !manifest.input?.camera;
    this.shell.append(stage, this.bar);
    shadow.append(style, this.shell);
    root.append(this.host);
  }

  private setPlaying(active: boolean) {
    if (this.active === active) return;
    this.active = active;
    this.dispatchEvent(new Event(active ? "gameplaystart" : "gameplaystop"));
  }
  private bindSession(signal: AbortSignal): void {
    if (this.options.embeddedHtml) return;
    window.addEventListener(
      "message",
      (e) => {
        // Reloads reuse the iframe window. The session rejects late messages from a previous load.
        if (
          e.source !== this.iframe.contentWindow ||
          e.origin !== this.entry.origin ||
          !isEnvelope(e.data, this.session)
        )
          return;
        this.receive(e);
      },
      { signal },
    );
  }

  private receive(e: MessageEvent) {
    if (!isEnvelope(e.data, this.session)) return;
    if (this.failed || this.abort.signal.aborted) return;
    if (e.data.type === "finish") {
      if (this.ready && e.data.payload === undefined) this.dispatchEvent(new Event("finish"));
      return;
    }
    if (e.data.type === "share") {
      const port = e.ports[0];
      if (!port) return;
      if (!this.ready || this.cancelShare || !isGameShare(e.data.payload)) {
        port.postMessage("unavailable");
        port.close();
      } else this.confirmShare(e.data.payload, port);
      return;
    }
    if (e.data.type === "failure") {
      if (!isGameFailure(e.data.payload)) return;
      clearTimeout(this.timer);
      this.cancelShare?.();
      this.failed = true;
      this.ready = false;
      this.setPlaying(false);
      this.render();
      this.dispatchEvent(new CustomEvent("error", { detail: e.data.payload }));
      return;
    }
    if (e.data.type === "result" ? !isResult(e.data.payload) : e.data.payload !== undefined) return;
    if (this.ready && (e.data.type === "gameplay-start" || e.data.type === "gameplay-stop"))
      this.setPlaying(e.data.type === "gameplay-start");
    if (e.data.type === "hello") {
      this.connected = true;
      this.sendState();
    }
    if (e.data.type === "ready" && !this.ready) {
      this.ready = true;
      this.failed = false;
      clearTimeout(this.timer);
      this.render();
      this.sendState();
      this.dispatchEvent(new Event("ready"));
    }
    if (e.data.type === "result") this.dispatchEvent(new CustomEvent("result", { detail: e.data.payload }));
    if (e.data.type === "pause-request") this.setPaused(!this.userPaused);
  }

  private bindToolbar(signal: AbortSignal): void {
    this.pauseButton.addEventListener("click", () => this.setPaused(!this.userPaused), { signal });
    this.restartButton.addEventListener("click", () => this.restart(), { signal });
    this.muteButton.addEventListener(
      "click",
      () => this.setAudio({ ...this.state.audio, muted: !this.state.audio.muted }),
      { signal },
    );
    this.volume.addEventListener("input", () => this.setVolume(Number(this.volume.value) / 100), { signal });
    this.cameraButton.addEventListener(
      "click",
      () =>
        this.setCameraJoystickVisible(
          !(this.state.cameraJoystick ?? this.options.manifest.input?.camera?.showJoystick ?? false),
        ),
      { signal },
    );
    document.addEventListener("fullscreenchange", () => this.render(), { signal });
    this.fullscreenButton.addEventListener(
      "click",
      async () => {
        try {
          if (document.fullscreenElement === this.host) await document.exitFullscreen();
          else await this.host.requestFullscreen();
        } catch (error) {
          this.dispatchEvent(new CustomEvent("error", { detail: error }));
        }
      },
      { signal },
    );
    this.shareButton.addEventListener("click", () => void this.share({}), { signal });
  }

  private async share(content: GameShare) {
    const title = localizedGame(this.options.manifest, this.state.locale).title;
    const session = this.session;
    const status = await shareGame(title, content, this.shareFile);
    if (session !== this.session || this.abort.signal.aborted) return status;
    if (status === "copied") this.shareButton.textContent = messagesFor(this.state.locale).copied;
    if (status === "failed")
      this.dispatchEvent(new CustomEvent("error", { detail: new Error("Sharing failed") }));
    return status;
  }

  // A postMessage is not permission to write the clipboard. Require a host gesture.
  private confirmShare(content: GameShare, port: MessagePort) {
    const dialog = document.createElement("dialog");
    const labels = messagesFor(this.state.locale);
    const accept = document.createElement("button");
    const cancel = document.createElement("button");
    const caption = document.createElement("p");
    caption.textContent = content.text || localizedGame(this.options.manifest, this.state.locale).title;
    accept.textContent = labels.share;
    cancel.textContent = labels.cancel;
    dialog.setAttribute("aria-label", labels.share);
    // Preview the attachment before confirming a game-supplied share.
    const preview = content.image && !this.shareFile ? URL.createObjectURL(content.image) : undefined;
    if (preview) {
      const image = document.createElement("img");
      image.alt = "";
      image.src = preview;
      image.style.maxWidth = "100%";
      image.style.maxHeight = "30vh";
      dialog.append(image);
    }
    dialog.append(caption, accept, cancel);
    this.shell.append(dialog);
    const timer = setTimeout(() => complete("cancelled"), 55000);
    const complete = (status: ShareStatus) => {
      if (this.cancelShare !== dismiss) return;
      this.cancelShare = undefined;
      clearTimeout(timer);
      if (preview) URL.revokeObjectURL(preview);
      dialog.close();
      dialog.remove();
      port.postMessage(status);
      port.close();
    };
    const dismiss = () => complete("cancelled");
    this.cancelShare = dismiss;
    cancel.onclick = dismiss;
    dialog.oncancel = dismiss;
    accept.onclick = () => {
      accept.disabled = true;
      void this.share(content).then(complete);
    };
    dialog.showModal();
  }

  private bindLifecycle(signal: AbortSignal): void {
    document.addEventListener(
      "visibilitychange",
      () => {
        this.hidden = document.hidden;
        this.syncPause();
      },
      { signal },
    );
    window.addEventListener(
      "keydown",
      (e) => {
        if (this.cancelShare || e.code !== "Escape" || e.repeat || !this.host.matches(":focus-within"))
          return;
        e.preventDefault();
        this.setPaused(!this.userPaused);
      },
      { signal },
    );
  }

  private send(type: string, payload?: unknown): void {
    if (this.options.embeddedHtml) {
      this.embeddedPort?.postMessage({ version: PROTOCOL_VERSION, session: this.session, type, payload });
      return;
    }
    this.iframe.contentWindow?.postMessage(
      { version: PROTOCOL_VERSION, session: this.session, type, payload },
      this.entry.origin,
    );
  }

  private sendState(): void {
    this.send("state", this.state);
  }

  private syncPause(): void {
    this.state = { ...this.state, paused: this.userPaused || this.hidden };
    this.render();
    this.sendState();
  }

  /** Permit playback. */
  play() {
    this.setPaused(false);
  }
  /** Suspend playback. */
  pause() {
    this.setPaused(true);
  }
  /** Set gain without changing mute. */
  setVolume(volume: number) {
    this.setAudio({ ...this.state.audio, volume });
  }
  /** Change mute without changing gain. */
  setMuted(muted: boolean) {
    this.setAudio({ ...this.state.audio, muted });
  }
  /** Set the user's pause preference. Hidden documents remain paused until visible. */
  setPaused(paused: boolean): void {
    this.userPaused = paused;
    this.syncPause();
  }

  /**
   * Update the game and save preferences when local storage is available.
   *
   * @param audio - Volume and mute settings.
   * @throws An error for invalid audio settings.
   */
  setAudio(audio: AudioState): void {
    if (!isAudioState(audio)) throw new Error("Invalid audio state");
    this.state = { ...this.state, audio: { ...audio } };
    try {
      localStorage.setItem(PREF, JSON.stringify(audio));
    } catch {
      /* Optional persistence. */
    }
    this.render();
    this.sendState();
  }

  /** Refresh player labels and send the normalized locale to the game. */
  setLocale(locale: string): void {
    this.state = { ...this.state, locale: normalizeLocale(locale) };
    this.render();
    this.sendState();
  }

  /** Override the game's default camera stick visibility for this player. */
  setCameraJoystickVisible(visible: boolean): void {
    this.state = { ...this.state, cameraJoystick: visible };
    this.render();
    this.sendState();
  }

  /** Load a new session and clear user pause. Messages from earlier sessions are ignored. */
  restart(): void {
    if (this.abort.signal.aborted) return;
    this.cancelShare?.();
    const closing = this.closeFrame();
    this.connected = false;
    this.setPlaying(false);
    clearTimeout(this.timer);
    this.session = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    this.ready = false;
    this.failed = false;
    this.userPaused = this.options.autoplay === false;
    this.state = { ...this.state, paused: this.hidden || this.userPaused };
    const url = new URL(this.entry);
    url.searchParams.set("gbParent", location.origin);
    url.searchParams.set("gbSession", this.session);
    this.render();
    const session = this.session;
    const launch = () => {
      if (this.abort.signal.aborted || session !== this.session) return;
      if (this.options.embeddedHtml) {
        const { port1, port2 } = new MessageChannel();
        this.embeddedPort = port1;
        port1.onmessage = (event) => {
          if (this.embeddedPort === port1) this.receive(event);
        };
        // Hand the private endpoint directly to the trusted srcdoc frame.
        Object.assign(this.iframe, { gameBudgieBridge: { port: port2, session } });
        this.iframe.srcdoc = this.options.embeddedHtml;
      } else this.iframe.src = url.href;
      if (!this.iframe.isConnected) this.status.before(this.iframe);
      this.timer = setTimeout(() => {
        if (!this.ready) {
          this.cancelShare?.();
          this.failed = true;
          this.render();
          this.embeddedPort?.close();
          this.iframe.remove();
          this.dispatchEvent(
            new CustomEvent("error", {
              detail: {
                phase: "load",
                code: "LOAD_TIMEOUT",
                message: "Game loading timed out",
              },
            }),
          );
        }
      }, this.loadTimeoutMs);
    };
    if (closing) void closing.then(launch);
    else launch();
  }

  private render(): void {
    const m = messagesFor(this.state.locale);
    this.shell.lang = this.state.locale;
    this.shell.dir = textDirection(this.state.locale);
    this.title.textContent = localizedGame(this.options.manifest, this.state.locale).title;
    this.iframe.title = this.title.textContent;
    this.pauseButton.textContent = this.userPaused ? m.resume : m.pause;
    this.restartButton.textContent = m.restart;
    this.muteButton.textContent = this.state.audio.muted ? m.unmute : m.mute;
    this.muteButton.setAttribute("aria-pressed", String(this.state.audio.muted));
    this.volume.value = String(Math.round(this.state.audio.volume * 100));
    this.volume.setAttribute("aria-label", m.volume);
    const fullscreen = document.fullscreenElement === this.host;
    this.fullscreenButton.textContent = fullscreen ? m.exitFullscreen : m.fullscreen;
    this.fullscreenButton.setAttribute("aria-pressed", String(fullscreen));
    this.fullscreenButton.disabled = !document.fullscreenEnabled;
    this.shareButton.hidden = location.protocol === "file:" && !this.shareFile;
    this.shareButton.textContent = m.share;
    this.cameraButton.textContent = m.cameraJoystick;
    this.cameraButton.setAttribute(
      "aria-pressed",
      String(this.state.cameraJoystick ?? this.options.manifest.input?.camera?.showJoystick ?? false),
    );
    this.status.hidden = this.ready && !this.userPaused;
    this.status.textContent = this.failed ? m.error : this.userPaused ? m.pause : m.loading;
    this.pauseButton.disabled = !this.ready;
  }

  private closeFrame(): Promise<void> | undefined {
    if (this.closing) return this.closing;
    const target = this.iframe.contentWindow;
    if (!this.session || !target) return;
    const port = this.embeddedPort;
    this.embeddedPort = undefined;
    if (!this.connected) {
      port?.close();
      this.iframe.remove();
      return;
    }
    const session = this.session;
    this.closing = new Promise<void>((resolve) => {
      const { port1, port2 } = new MessageChannel();
      const finish = () => {
        clearTimeout(timer);
        port1.close();
        port?.close();
        this.iframe.remove();
        resolve();
      };
      const timer = setTimeout(finish, 500);
      port1.onmessage = (event) => {
        if (event.data === "disposed") finish();
      };
      const message = { version: PROTOCOL_VERSION, session, type: "dispose" };
      if (port) port.postMessage(message, [port2]);
      else target.postMessage(message, this.entry.origin, [port2]);
    }).finally(() => {
      this.closing = undefined;
    });
    return this.closing;
  }

  /** Stop reporting immediately and wait up to 500 ms for the ready frame to clean up. */
  dispose(): Promise<void> {
    if (this.disposal) return this.disposal;
    clearTimeout(this.timer);
    this.cancelShare?.();
    this.abort.abort();
    this.host.hidden = true;
    this.disposal = Promise.resolve(this.closeFrame()).then(() => this.host.remove());
    this.setPlaying(false);
    return this.disposal;
  }
}

/**
 * Mount a player and start loading its game.
 *
 * @param options - Host container, manifest and game location.
 * @returns A player that owns the embedded frame and toolbar.
 */
export function createPlayer(options: PlayerOptions): GamePlayer {
  return new GamePlayer(options);
}
