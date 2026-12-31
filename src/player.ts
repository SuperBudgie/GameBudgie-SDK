import { Controller } from "./controller.js";
import { GamePreview } from "./preview.js";
import stylesheet, { fontFaces } from "./assets/styles/player.css.js";
import { isGameShare, prepareShare, executeShare, type SharePlan, type GameShare } from "./share.js";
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
import { ShareRequests } from "./share-dialog.js";
import {
  type Messages,
  localeChain,
  localizedGame,
  messagesFor,
  normalizeLocale,
  textDirection,
} from "./i18n.js";

/** Build the same left-to-right wordmark for the toolbar and missing-media fallback. */
function createWordmark(): HTMLSpanElement {
  const brand = document.createElement("span");
  brand.className = "brand";
  brand.dir = "ltr";
  const suffix = document.createElement("b");
  suffix.textContent = "Budgie";
  brand.append("Game", suffix);
  return brand;
}

/** Mount point, game location and initial player preferences. */
export interface PlayerOptions {
  /** True skips the optional media preview. False preloads paused. */
  autoplay?: boolean;
  /** Handle windowed Close in a hosted player. Standalone HTML has no windowed Close. */
  onClose?: () => void;
  /** Set false to disable game prompts while retaining toolbar sharing. */
  allowGameSharing?: boolean;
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
  /** Inline preview assets from the trusted standalone exporter. */
  embeddedPreview?: { cover?: string; video?: string };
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

/** Reusable host player. All game communication is versioned and origin checked. */
export class GamePlayer extends EventTarget {
  private readonly abort = new AbortController();
  private readonly host = document.createElement("div");
  private readonly stage = document.createElement("div");
  private readonly shell = document.createElement("div");
  private readonly iframe = document.createElement("iframe");
  private readonly toast = document.createElement("div");
  private toastTimer?: ReturnType<typeof setTimeout>;
  private preview?: GamePreview;
  private readonly status = document.createElement("div");
  private readonly bar = document.createElement("div");
  private readonly closeButton = document.createElement("button");
  private readonly title = document.createElement("h2");
  private readonly description = document.createElement("p");
  private readonly language = document.createElement("select");
  private companion?: HTMLButtonElement;
  private readonly controller: Controller;
  private readonly menu = document.createElement("button");
  private readonly tools = document.createElement("div");
  private previewMenu = false;
  private menuPaused = false;
  private static keyboardOwner?: GamePlayer;
  private readonly pauseTitle = document.createElement("span");
  private readonly pauseHeading = document.createElement("strong");
  private readonly pauseButton = document.createElement("button");
  private readonly muteButton = document.createElement("button");
  private readonly restartButton = document.createElement("button");
  private readonly shareButton = document.createElement("button");
  private readonly fullscreenButton = document.createElement("button");
  private readonly volume = document.createElement("input");
  private readonly entry: URL;
  private readonly shares = new ShareRequests();
  private session = "";
  private embeddedPort?: MessagePort;
  private readonly loadTimeoutMs: number;
  private closing: Promise<void> | undefined;
  private connected = false;
  private disposal?: Promise<void>;
  private state: HostState;
  private userPaused = false;
  private hidden = document.hidden;
  private ready = false;
  private active = false;
  private failed = false;
  private timer?: ReturnType<typeof setTimeout>;

  /** Last reported effective play state. */
  get playing() {
    return this.active;
  }

  /**
   * Mount the player and begin the first game session.
   *
   * @param options - Host element, manifest, game location and initial preferences.
   * @throws An error for invalid metadata, an unsupported base URL or a same-origin game without explicit trust.
   */
  constructor(private readonly options: PlayerOptions) {
    super();
    validateManifest(options.manifest);
    const timeout = options.loadTimeoutMs ?? 20000;
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647)
      throw new RangeError("Invalid loadTimeoutMs");
    this.loadTimeoutMs = timeout;
    const base = gameDirectory(options.gameBase, options.embeddedHtml !== undefined);
    if (options.embeddedHtml !== undefined && (!options.trustedLocal || !options.embeddedHtml))
      throw new Error("Embedded games require a trusted local document");
    this.entry = new URL(options.manifest.entry, base);
    if (this.entry.origin === location.origin && !options.trustedLocal)
      throw new Error("Same-origin games require explicit trustedLocal opt-in");
    this.state = {
      paused: this.hidden,
      audio: options.audio && isAudioState(options.audio) ? { ...options.audio } : loadAudio(),
      locale: normalizeLocale(options.locale ?? navigator.language),
    };
    this.controller = new Controller(options.manifest.input ?? {}, {
      signal: this.abort.signal,
      send: (input) => this.send("pad", input),
      menu: () => this.toggleMenu(),
      togglePlayback: () => (this.preview ? this.play() : this.togglePauseMenu()),
    });
    this.preview = this.createPreview();
    this.mount();
    this.bindSession(this.abort.signal);
    this.bindToolbar(this.abort.signal);
    this.bindLifecycle(this.abort.signal);
    this.restart();
  }

  private get hasPreview(): boolean {
    const { autoplay, manifest } = this.options;
    return autoplay !== true && !!(manifest.cover || manifest.video);
  }

  private createPreview(): GamePreview | undefined {
    if (!this.hasPreview) return undefined;
    const { embeddedHtml, embeddedPreview, manifest, gameBase } = this.options;
    const base = new URL(gameBase, location.href);
    const media = (key: "cover" | "video") => {
      if (embeddedHtml) return embeddedPreview?.[key];
      const path = manifest[key];
      return path ? new URL(path, base).href : undefined;
    };
    return new GamePreview({
      fallback: createWordmark(),
      cover: media("cover"),
      clip: media("video"),
      onPlay: (event) => {
        // Request while the tap still has transient activation. Playback must
        // proceed immediately even if the browser delays or denies fullscreen.
        if (
          event.isTrusted &&
          matchMedia("(pointer: coarse)").matches &&
          document.fullscreenEnabled &&
          !document.fullscreenElement
        ) {
          void this.enterMobileFullscreen();
        }
        this.play();
      },
      onFullscreen: () => this.fullscreenButton.click(),
      audio: this.state.audio,
      setAudio: (value) => this.setAudio(value),
    });
  }

  /** Automatic entry is optional in embedded browsers and permission-restricted frames. */
  private async enterMobileFullscreen(): Promise<void> {
    try {
      await this.host.requestFullscreen();
    } catch {
      // Keep the windowed shell and its manual fullscreen control available.
    }
  }

  /** Exit fullscreen in place or let the host close the shell. */
  private close(): void {
    if (document.fullscreenElement === this.host) {
      void document
        .exitFullscreen()
        .catch((error) => this.dispatchEvent(new CustomEvent("error", { detail: error })));
      return;
    }
    this.options.onClose?.();
  }

  private mount(): void {
    const { root, manifest } = this.options;
    // Font faces need document scope to resolve inside the player's shadow root.
    if (!document.head.querySelector("style[data-gamebudgie-wordmark]")) {
      const font = document.createElement("style");
      font.dataset.gamebudgieWordmark = "";
      font.textContent = fontFaces;
      document.head.append(font);
    }
    const shadow = this.host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = stylesheet;
    this.host.style.height = "100%";
    this.shell.className = "shell";
    this.bar.className = "bar";
    this.title.className = "title";
    const { stage } = this;
    stage.className = "stage";
    this.status.className = "status";
    this.status.setAttribute("role", "status");
    this.iframe.setAttribute("sandbox", "allow-scripts allow-same-origin");
    this.iframe.setAttribute("allow", "autoplay; fullscreen");
    this.iframe.allowFullscreen = true;
    stage.append(this.iframe, this.status);
    if (this.preview) stage.append(this.preview.root);
    this.volume.type = "range";
    this.volume.min = "0";
    this.volume.max = "100";
    this.volume.step = "1";
    const brand = createWordmark();
    const tools = this.tools;
    tools.className = "tools";
    this.closeButton.className = "close";
    this.closeButton.addEventListener("click", () => this.close(), { signal: this.abort.signal });
    this.shareButton.className = "share";
    this.restartButton.className = "restart";
    const audio = document.createElement("div");
    audio.className = "audio";
    audio.append(this.muteButton, this.volume);
    tools.id = "game-menu";
    tools.append(this.pauseHeading, this.pauseTitle, this.pauseButton, audio, this.restartButton);
    this.menu.className = "menu";
    this.menu.setAttribute("aria-controls", tools.id);
    this.bar.append(brand, this.menu, this.fullscreenButton, this.closeButton);
    stage.append(tools);
    const details = document.createElement("section");
    details.className = "details";
    const row = document.createElement("div");
    row.className = "metadata";
    for (const tag of new Set([
      "en",
      "es",
      "zh-Hans",
      ...Object.keys(manifest.translations ?? {}).map(normalizeLocale),
    ])) {
      const label = new Intl.DisplayNames([tag], { type: "language" }).of(tag) ?? tag;
      this.language.add(new Option(label, tag));
    }
    this.language.onchange = () => {
      this.setLocale(this.language.value);
      if (this.ready && !this.userPaused) this.iframe.focus({ preventScroll: true });
    };
    row.append(this.title, this.shareButton, this.language);
    details.append(row, this.description);
    this.toast.className = "toast";
    this.toast.setAttribute("role", "status");
    this.toast.setAttribute("aria-atomic", "true");
    const sidebar = document.createElement("aside");
    sidebar.className = "sidebar";
    if (this.controller.root.hidden) {
      const companion = document.createElement("slot");
      companion.name = "companion";
      const fallback = this.createCompanion();
      this.companion = fallback;
      companion.append(fallback);
      sidebar.append(companion);
    } else sidebar.append(this.controller.root);
    this.shell.append(this.bar, stage, sidebar, details, this.toast);
    shadow.append(style, this.shell);
    root.append(this.host);
  }

  /** Keep model downloads and GPU resources scoped to a visible desktop panel. */
  private createCompanion(): HTMLButtonElement {
    const panel = document.createElement("button");
    panel.type = "button";
    panel.className = "companion";
    panel.disabled = true;
    // A controller-only export has no scene module, even when repointed to a pointer game.
    if (this.options.root.dataset.companion === "static") return panel;
    const { signal } = this.abort;
    let visible = false;
    let scene: AbortController | undefined;
    const stop = () => {
      scene?.abort();
      scene = undefined;
    };
    const sync = () => {
      if (signal.aborted || !visible || !panel.clientWidth || document.hidden) {
        stop();
        return;
      }
      if (scene) return;
      scene = new AbortController();
      const lifetime = scene.signal;
      // Custom slot content, fullscreen and compact layouts hide the fallback.
      // A missing chunk or unsupported GPU leaves the static poster in place.
      void import("./companion/index.js")
        .then(({ mountCompanion }) => (lifetime.aborted ? undefined : mountCompanion(panel, lifetime)))
        .catch(() => {
          if (scene?.signal === lifetime) stop();
        });
    };
    const observer = new IntersectionObserver((entries) => {
      visible = entries.at(-1)?.isIntersecting === true;
      sync();
    });
    // A display:none ancestor can leave an edge-intersecting zero-size box.
    const size = new ResizeObserver(sync);
    size.observe(panel);
    observer.observe(panel);
    document.addEventListener("visibilitychange", sync, { signal });
    panel.addEventListener("webglcontextlost", stop, { capture: true, signal });
    signal.addEventListener(
      "abort",
      () => {
        size.disconnect();
        observer.disconnect();
        stop();
      },
      { once: true },
    );
    return panel;
  }

  private setPlaying(active: boolean) {
    if (this.active === active) return;
    this.active = active;
    if (active && !this.state.paused) {
      const previous = GamePlayer.keyboardOwner;
      if (previous && previous !== this) previous.pause();
      GamePlayer.keyboardOwner = this;
    } else this.releaseKeyboard();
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

  private handleShareRequest(port: MessagePort | undefined, payload: unknown): void {
    if (!port) return;
    if (!this.ready || this.preview || this.options.allowGameSharing === false || !isGameShare(payload)) {
      port.postMessage("unavailable");
      port.close();
      return;
    }

    // The host may fall back to a link. Preview only what the selected method can send.
    const plan = this.prepare(payload);
    const imageOmitted = !!payload.image && !plan?.data.files?.[0]?.type.startsWith("image/");
    this.shares.request(port, this.shell, messagesFor(this.state.locale), plan, imageOmitted, (selected) =>
      this.share(selected),
    );
  }

  private receive(e: MessageEvent) {
    if (!isEnvelope(e.data, this.session)) return;
    if (this.failed || this.abort.signal.aborted) return;
    if (e.data.type === "finish") {
      if (this.ready && !this.preview && e.data.payload === undefined)
        this.dispatchEvent(new Event("finish"));
      return;
    }
    if (e.data.type === "share") {
      this.handleShareRequest(e.ports[0], e.data.payload);
      return;
    }
    if (e.data.type === "failure") {
      if (!isGameFailure(e.data.payload)) return;
      clearTimeout(this.timer);
      this.shares.cancel();
      this.failed = true;
      this.ready = false;
      this.setPlaying(false);
      this.render();
      this.dispatchEvent(new CustomEvent("error", { detail: e.data.payload }));
      return;
    }
    // Keep the preload handshake alive without exposing gameplay to the host.
    if (this.preview && e.data.type !== "hello" && e.data.type !== "ready") return;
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
    if (e.data.type === "pause-request") this.togglePauseMenu();
  }

  /** Only a pause initiated by the menu may be dismissed with an outside click. */
  private togglePauseMenu(): void {
    this.setPaused(!this.userPaused);
    this.menuPaused = this.userPaused;
    if (this.menuPaused) this.pauseButton.focus({ preventScroll: true });
  }

  private toggleMenu(): void {
    if (this.preview) {
      this.previewMenu = !this.previewMenu;
      this.render();
    } else this.togglePauseMenu();
  }

  private bindToolbar(signal: AbortSignal): void {
    this.menu.onclick = () => this.toggleMenu();
    this.pauseButton.onclick = () => this.play();
    // Wait for click so the gesture that dismisses the overlay cannot hit the game.
    document.addEventListener(
      "click",
      (event) => {
        if (this.tools.hidden || this.failed) return;
        const path = event.composedPath();
        if (
          this.externalInput(path) ||
          path.includes(this.tools) ||
          this.controller.isSystemCommand(path) ||
          path.includes(this.menu) ||
          path.includes(this.closeButton) ||
          path.includes(this.fullscreenButton) ||
          path.some((node) => node instanceof HTMLDialogElement)
        )
          return;
        if (this.preview) {
          this.previewMenu = false;
          this.render();
        } else if (this.menuPaused) this.play();
      },
      { capture: true, signal },
    );
    this.restartButton.addEventListener("click", () => this.restart(), { signal });
    this.muteButton.addEventListener(
      "click",
      () => this.setAudio({ ...this.state.audio, muted: !this.state.audio.muted }),
      { signal },
    );
    this.volume.addEventListener("input", () => this.setVolume(Number(this.volume.value) / 100), { signal });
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
    this.shareButton.addEventListener(
      "click",
      async () => {
        if (!/^https?:$/.test(location.protocol) || this.shareButton.disabled) return;
        const session = this.session;
        const plan = this.prepare({});
        if (plan?.method === "native") {
          this.shareButton.disabled = true;
          try {
            const status = await executeShare(plan);
            // A deliberate dismissal must never open a second prompt.
            if (status !== "failed" && status !== "unavailable") return;
          } finally {
            this.shareButton.disabled = false;
          }
        }
        if (!signal.aborted && session === this.session) this.showSocialLinks();
      },
      { signal },
    );
  }

  /** Open a composer only after the player chooses a destination. */
  private showSocialLinks(): void {
    const labels = messagesFor(this.state.locale);
    const dialog = document.createElement("dialog");
    const heading = document.createElement("h2");
    heading.id = "social-title";
    heading.textContent = labels.shareHeading;
    dialog.setAttribute("aria-labelledby", heading.id);
    dialog.append(heading);
    const url = encodeURIComponent(location.href);
    for (const [name, href] of [
      ["X", "https://twitter.com/intent/tweet?url=" + url],
      ["Telegram", "https://t.me/share/url?url=" + url],
      ["WhatsApp", "https://wa.me/?text=" + url],
    ] as const) {
      const button = document.createElement("button");
      button.textContent = name;
      button.onclick = () => {
        window.open(href, "_blank", "noopener,noreferrer");
        dialog.close();
      };
      dialog.append(button);
    }
    const cancel = document.createElement("button");
    cancel.textContent = labels.cancel;
    cancel.autofocus = true;
    cancel.onclick = () => dialog.close();
    dialog.append(cancel);
    dialog.onclose = () => dialog.remove();
    this.shell.append(dialog);
    dialog.showModal();
  }

  private prepare(content: GameShare) {
    const title = localizedGame(this.options.manifest, this.state.locale).title;
    return prepareShare(title, content);
  }

  private async share(plan: SharePlan | undefined) {
    const session = this.session;
    const status = await executeShare(plan);
    if (session !== this.session || this.abort.signal.aborted) return status;
    if (status === "copied") {
      clearTimeout(this.toastTimer);
      this.toast.textContent = messagesFor(this.state.locale).copied;
      this.toastTimer = setTimeout(() => this.clearToast(), 2500);
    }
    if (status === "failed")
      this.dispatchEvent(new CustomEvent("error", { detail: new Error("Sharing failed") }));
    return status;
  }

  private clearToast(): void {
    clearTimeout(this.toastTimer);
    this.toast.textContent = "";
  }

  private releaseKeyboard(): void {
    if (GamePlayer.keyboardOwner === this) GamePlayer.keyboardOwner = undefined;
    this.controller.releaseKeys();
  }

  /** Ignore the player's own controls and inspect the original target across open shadow roots. */
  private externalInput(path: EventTarget[]): boolean {
    return (
      !path.includes(this.host) &&
      path.some(
        (node) =>
          node instanceof Element &&
          (node.matches("input,textarea,select,[role=textbox],[role=radio],[role=combobox]") ||
            (node instanceof HTMLElement && node.isContentEditable)),
      )
    );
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
    const pauseForInput = (event: Event) => {
      if (GamePlayer.keyboardOwner === this && this.externalInput(event.composedPath())) this.pause();
    };
    document.addEventListener("focusin", pauseForInput, { capture: true, signal });
    document.addEventListener("pointerdown", pauseForInput, { capture: true, signal });
    window.addEventListener("blur", () => this.controller.releaseKeys(), { signal });
    window.addEventListener("keyup", (event) => this.controller.keyUp(event.code), { capture: true, signal });
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
        const path = e.composedPath();
        if (this.externalInput(path) || path.some((node) => node instanceof HTMLDialogElement)) return;
        const ownsKeys = GamePlayer.keyboardOwner === this;
        if (e.code !== "Escape") {
          // Preserve native button activation, browser navigation and host shortcuts.
          if (
            ownsKeys &&
            !path.some(
              (node) =>
                node instanceof Element &&
                node.matches(
                  "button,a[href],input,textarea,select,[contenteditable],[role=button],[role=link],summary",
                ),
            )
          )
            this.controller.keyDown(e);
          return;
        }
        if (e.repeat) return;
        if (this.previewMenu && this.host.matches(":focus-within")) {
          this.previewMenu = false;
          this.render();
          this.menu.focus();
          return;
        }
        if (this.preview || !this.ready || (!ownsKeys && !this.host.matches(":focus-within"))) return;
        e.preventDefault();
        this.togglePauseMenu();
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
    if (this.state.paused) this.releaseKeyboard();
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
    if (!paused && this.preview) {
      this.dismissPreview();
    }
    const restoreFocus = !paused && this.userPaused;
    this.menuPaused = false;
    this.userPaused = paused;
    this.syncPause();
    if (restoreFocus) this.iframe.focus({ preventScroll: true });
  }

  /**
   * Update the game and save preferences when local storage is available.
   *
   * @param audio - Volume and mute settings.
   * @throws An error for invalid audio settings.
   */
  setAudio(audio: AudioState): void {
    if (!isAudioState(audio)) throw new Error("Invalid audio state");
    this.preview?.setAudio(audio);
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

  /** Load a new session and clear user pause. Messages from earlier sessions are ignored. */
  restart(): void {
    if (this.abort.signal.aborted) return;
    this.clearToast();
    this.shares.cancel();
    this.controller.reset();
    const closing = this.closeFrame();
    this.connected = false;
    this.setPlaying(false);
    clearTimeout(this.timer);
    this.session = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    this.ready = false;
    this.failed = false;
    this.menuPaused = false;
    this.userPaused = !!this.preview || this.options.autoplay === false;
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
          this.shares.cancel();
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

  private dismissPreview(): void {
    this.previewMenu = false;
    this.preview?.dispose();
    this.preview = undefined;
    this.iframe.inert = false;
  }

  private render(): void {
    if (this.failed && this.preview) this.dismissPreview();
    const messages = messagesFor(this.state.locale);
    this.shell.lang = this.state.locale;
    this.shell.dir = textDirection(this.state.locale);
    const metadata = localizedGame(this.options.manifest, this.state.locale);
    this.title.textContent = metadata.title;
    this.description.textContent = metadata.description;
    this.language.setAttribute("aria-label", messages.language);
    this.language.value =
      localeChain(this.state.locale).find((tag) =>
        Array.from(this.language.options).some((option) => option.value === tag),
      ) ?? "en";
    if (this.companion) this.companion.setAttribute("aria-label", messages.flight);
    this.controller.update(metadata.input, messages);
    this.controller.setState(
      { ready: this.ready, paused: this.state.paused, preview: !!this.preview },
      messages,
    );

    // The preloaded frame must not capture input behind the preview or pause menu.
    this.iframe.title = metadata.title;
    this.iframe.inert = !!this.preview || this.userPaused;
    this.preview?.update(messages);
    this.renderToolbar(messages);
    this.renderStatus(messages);
  }

  private renderToolbar(messages: Messages): void {
    const fullscreen = document.fullscreenElement === this.host;
    // Standalone files have no parent catalog. Fullscreen still needs an exit.
    this.closeButton.hidden =
      !fullscreen && (this.options.embeddedHtml !== undefined || !this.options.onClose);
    this.closeButton.textContent = fullscreen ? messages.exitFullscreen : messages.close;
    this.fullscreenButton.hidden = fullscreen;
    this.menu.textContent = messages.menu;
    this.menu.disabled = !this.preview && !this.ready;
    this.tools.hidden = this.preview ? !this.previewMenu : !this.userPaused && !this.failed;
    this.menu.setAttribute("aria-expanded", String(!this.tools.hidden));
    this.pauseButton.hidden = !!this.preview || this.failed;
    this.restartButton.hidden = !!this.preview;
    this.pauseButton.className = "resume";
    this.muteButton.className = this.state.audio.muted ? "muted" : "sound";
    this.fullscreenButton.className = "expand";
    this.pauseButton.textContent = messages.resume;
    this.restartButton.textContent = messages.restart;
    this.muteButton.textContent = this.state.audio.muted ? messages.unmute : messages.mute;
    this.muteButton.setAttribute("aria-pressed", String(this.state.audio.muted));
    this.volume.disabled = this.state.audio.muted;
    this.volume.value = String(Math.round(this.state.audio.volume * 100));
    this.volume.setAttribute("aria-label", messages.volume);
    this.fullscreenButton.textContent = messages.fullscreen;
    this.fullscreenButton.setAttribute("aria-pressed", String(fullscreen));
    this.fullscreenButton.disabled = !document.fullscreenEnabled;
    this.shareButton.hidden = !/^https?:$/.test(location.protocol);
    this.shareButton.textContent = messages.share;
    this.pauseButton.disabled = !this.ready;
    for (const button of this.shell.querySelectorAll<HTMLButtonElement>(".bar button, .tools button"))
      button.title = button.textContent ?? "";
  }

  private renderStatus(messages: Messages): void {
    this.status.hidden = !!this.preview || (this.ready && !this.userPaused);
    const paused = !this.preview && this.ready && this.userPaused && !this.failed;
    this.status.classList.toggle("paused", paused);
    this.shell.classList.toggle("paused", paused);
    this.pauseTitle.hidden = !paused;
    this.pauseTitle.textContent = paused ? this.title.textContent : "";
    this.pauseHeading.hidden = !paused;
    this.pauseHeading.textContent = paused ? messages.paused : "";
    this.status.textContent = paused ? "" : this.failed ? messages.error : messages.loading;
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
    // Let the frame run onDispose before removal. An unresponsive game must not block restart.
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
    this.shares.cancel();
    this.clearToast();
    this.dismissPreview();
    this.abort.abort();
    this.host.hidden = true;
    this.disposal = Promise.resolve(this.closeFrame()).then(() => this.host.remove());
    this.setPlaying(false);
    return this.disposal;
  }
}

type ManifestLoaderOptions = Omit<PlayerOptions, "manifest"> & { manifest?: undefined };

/**
 * Mount a player and start loading its game.
 *
 * @param options - Host container, manifest and game location.
 * @returns A player that owns the embedded frame and toolbar.
 */
export function createPlayer(options: PlayerOptions): GamePlayer;
/**
 * Load the manifest and localize the hosting document before returning the player.
 *
 * @param options - Container, game directory and optional playback preferences.
 * @returns A promise that resolves after mounting, before the game's ready event.
 * @throws The promise rejects if loading, validation or mounting fails.
 */
export function createPlayer(options: ManifestLoaderOptions): Promise<GamePlayer>;
/** Mount immediately with a manifest, or resolve it from the game directory first. */
export function createPlayer(
  options: PlayerOptions | ManifestLoaderOptions,
): GamePlayer | Promise<GamePlayer> {
  return options.manifest !== undefined
    ? new GamePlayer(options)
    : loadPlayer(options).catch((cause) => {
        throw new Error(messagesFor(options.locale ?? navigator.language).error, { cause });
      });
}

function gameDirectory(url: string | URL, embedded = false): URL {
  const base = new URL(url, location.href);
  if (
    !base.pathname.endsWith("/") ||
    base.search ||
    base.hash ||
    (!["http:", "https:"].includes(base.protocol) && !(embedded && base.protocol === "file:"))
  )
    throw new Error("Invalid game base URL");
  return base;
}

async function loadPlayer(options: ManifestLoaderOptions): Promise<GamePlayer> {
  const base = gameDirectory(options.gameBase);
  if (base.origin === location.origin && !options.trustedLocal)
    throw new Error("Same-origin games require explicit trustedLocal opt-in");
  const response = await fetch(new URL("game.json", base), { redirect: "error" });
  if (!response.ok) throw new Error("Manifest load failed");
  const manifest: GameManifest = await response.json();
  const player = new GamePlayer({ ...options, manifest });
  const page = localizedGame(manifest, options.locale ?? navigator.language);
  document.title = page.title;
  document.querySelector('meta[name="description"]')?.setAttribute("content", page.description);
  return player;
}
