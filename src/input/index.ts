import { ACTION_IDS, validateInput, type ActionId, type InputConfig, type Vector2 } from "../protocol.js";
import { messagesFor } from "../i18n.js";
import { InputState, type InputFrame } from "./state.js";

export * from "./state.js";
export type { InputConfig } from "../protocol.js";

/** DOM targets and controls for one game instance. */
export interface InputOptions {
  /** Container with the game scene and overlay. It should be positioned. */
  root: HTMLElement;
  /** Scene only; controls are siblings and never become camera targets. */
  scene: HTMLElement;
  /** Movement, action slots and camera gestures to enable. */
  config: InputConfig;
  /** Language for built-in control labels. */
  locale?: string;
  /** Visibility policy for the on-screen controls. Defaults to `auto`. */
  controls?: "auto" | "always" | "never";
}

const CSS = /* CSS */ `
  :host {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 10;
    display: block;
    direction: ltr;
  }
  .controls {
    position: absolute;
    inset: 0;
    pointer-events: none;
    display: none;
  }
  .controls.always,
  .controls.auto.with-camera {
    display: block;
  }
  @media not all and (any-pointer: coarse) {
    .controls.auto .move,
    .controls.auto .actions {
      display: none;
    }
  }
  @media (any-pointer: coarse) {
    .controls.auto {
      display: block;
    }
  }
  .stick,
  .action {
    pointer-events: auto;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    box-sizing: border-box;
    border: 1px solid #ffffff70;
    color: white;
    background: #172434c9;
    outline-offset: 3px;
  }
  .stick {
    position: absolute;
    bottom: calc(16px + env(safe-area-inset-bottom));
    width: clamp(76px, 23vmin, 128px);
    aspect-ratio: 1;
    border-radius: 50%;
    display: grid;
    place-items: center;
  }
  .move {
    left: calc(12px + env(safe-area-inset-left));
  }
  .cam {
    right: calc(12px + env(safe-area-inset-right));
    width: clamp(64px, 17vmin, 96px);
  }
  .knob {
    width: 44%;
    aspect-ratio: 1;
    border-radius: 50%;
    background: #d8e5efaa;
    pointer-events: none;
    display: grid;
    place-items: center;
    color: #182638;
    font: 600 16px system-ui;
  }
  .actions {
    position: absolute;
    right: calc(12px + env(safe-area-inset-right));
    bottom: calc(16px + env(safe-area-inset-bottom));
    display: grid;
    grid-template-columns: repeat(2, minmax(48px, auto));
    gap: 8px;
    align-items: end;
    justify-items: end;
    pointer-events: none;
  }
  .action {
    border-radius: 999px;
    min-width: clamp(48px, 13vmin, 68px);
    min-height: clamp(48px, 13vmin, 68px);
    width: max-content;
    max-width: 28vw;
    font: 600 clamp(10px, 2.8vmin, 13px) system-ui;
    padding: 4px 9px;
    overflow-wrap: anywhere;
    line-height: 1.1;
  }
  .action:first-child {
    grid-column: 2;
    grid-row: 2;
    min-width: clamp(60px, 17vmin, 86px);
    min-height: clamp(60px, 17vmin, 86px);
    background: #1766b6dd;
  }
  .action:nth-child(2) {
    grid-column: 2;
    grid-row: 1;
  }
  .action:nth-child(3) {
    grid-column: 1;
    grid-row: 2;
  }
  .action:nth-child(4) {
    grid-column: 1;
    grid-row: 1;
  }
  .action:active,
  .action[data-held] {
    background: #3187e5;
  }
  .with-camera .cam {
    bottom: calc(16px + env(safe-area-inset-bottom));
  }
  .with-camera .actions {
    bottom: calc(clamp(64px, 17vmin, 96px) + 28px + env(safe-area-inset-bottom));
  }
  .stick[aria-disabled="true"] {
    opacity: 0.45;
  }
`;
const movementKeys: Record<string, Vector2> = {
  KeyW: { x: 0, y: -1 },
  ArrowUp: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};
const actionKeys = ["Space", "ShiftLeft", "KeyJ", "KeyE"];
const isEditable = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  !!target.closest("input,textarea,select,button,[contenteditable]:not([contenteditable=false])");

function capturePointer(element: HTMLElement, id: number): void {
  // Some touch-enabled browsers reject capture for mouse input.
  // Window listeners still handle releases outside the control.
  try {
    element.setPointerCapture(id);
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== "NotFoundError") throw error;
  }
}

interface KeyBinding {
  /** Undefined for a movement key. */
  action?: ActionId;
  /** Present when the press originated on an on-screen action button. */
  button?: HTMLButtonElement;
}

interface Point {
  x: number;
  y: number;
  startX: number;
  startY: number;
  dragged: boolean;
}

/** Attach engine-independent input to a game scene. */
export class GameInput extends EventTarget {
  private readonly state = new InputState();
  private readonly abort = new AbortController();
  private readonly host = document.createElement("div");
  private readonly overlay: HTMLDivElement;
  private readonly config: InputConfig;
  private readonly keys = new Map<string, KeyBinding>();
  private readonly pointers = new Map<number, Point>();
  private readonly ignored = new Set<number>();
  private readonly cleanControls: (() => void)[] = [];
  private cameraStick?: HTMLDivElement;
  private stopSceneReleases?: () => void;
  private resetCameraStick?: () => void;
  private actionsPanel?: HTMLDivElement;
  private suspended = false;
  private multi = false;
  private oldTouchAction: string;
  private oldTabIndex: string | null;
  private locale: string;
  /** Temporarily disable camera input while the game handles a scene gesture. */
  readonly camera = {
    /** Changing ownership clears pending gestures and stick motion. */
    setEnabled: (enabled: boolean) => this.setCameraEnabled(enabled),
    /** Read the current camera input state. */
    getEnabled: () => this.state.cameraEnabled,
  };

  /** Attach scene, keyboard and focus listeners and mount the controls. */
  constructor(private readonly options: InputOptions) {
    super();
    validateInput(options.config);
    if (!options.root.contains(options.scene) || options.root === options.scene)
      throw new Error("scene must be a child of root");
    this.config = structuredClone(options.config);
    this.locale = options.locale ?? "en";
    this.oldTouchAction = options.scene.style.touchAction;
    this.oldTabIndex = options.root.getAttribute("tabindex");
    if (this.oldTabIndex === null) options.root.tabIndex = 0;
    const shadow = this.host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = CSS;
    this.overlay = document.createElement("div");
    this.overlay.className = "controls " + (options.controls ?? "auto");
    shadow.append(style, this.overlay);
    options.root.append(this.host);
    if (this.config.movement) this.makeStick(false);
    if (this.config.camera) {
      this.makeStick(true);
      this.setCameraJoystickVisible(this.config.camera.showJoystick ?? false);
      options.scene.style.touchAction = "none";
      this.bindCamera();
    } else this.state.setCameraEnabled(false);
    if (this.config.actions?.length) this.makeActions();
    this.bindFocusAndKeyboard(options.root, this.abort.signal);
  }

  private bindFocusAndKeyboard(root: HTMLElement, signal: AbortSignal): void {
    root.addEventListener(
      "pointerdown",
      (event) => {
        // Establish game focus before a control registers its pointer source.
        // Shadow DOM retargets controls to the host outside the shadow root.
        const target = event.composedPath()[0];
        const onControl = target instanceof Node && this.host.shadowRoot?.contains(target);
        if (onControl || !isEditable(event.target)) root.focus({ preventScroll: true });
      },
      { signal, capture: true },
    );
    root.addEventListener("keydown", (event) => this.keyDown(event), { signal });
    // Capture before a focused control can stop propagation. A release belongs
    // to the physical key's original binding, not to the current focus target.
    window.addEventListener(
      "keyup",
      (event) => {
        if (this.releaseKey(event.code)) event.preventDefault();
      },
      { signal, capture: true },
    );
    root.addEventListener(
      "focusout",
      (event) => {
        if (!(event.relatedTarget instanceof Node) || !root.contains(event.relatedTarget)) this.cancel();
      },
      { signal },
    );
    window.addEventListener("blur", () => this.cancel(), { signal });
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) this.cancel();
      },
      { signal },
    );
  }

  /**
   * Read once per update. Edges and gesture deltas are consumed, while held controls persist.
   *
   * @returns The current input snapshot.
   */
  readFrame(): InputFrame {
    return this.state.readFrame();
  }

  /** Pause cancels all held input. Resuming requires a fresh press. */
  setSuspended(value: boolean): void {
    if (value !== this.suspended) {
      this.suspended = value;
      this.cancel();
    }
  }

  /**
   * Refresh control labels without rebinding actions.
   *
   * @param locale - Language for built-in controls.
   * @param labels - Optional translated labels in the original slot order.
   */
  setLocale(locale: string, labels?: readonly string[]): void {
    this.locale = locale;
    const m = messagesFor(locale);
    this.overlay.querySelector(".move")?.setAttribute("aria-label", m.movement);
    this.cameraStick?.setAttribute("aria-label", m.camera);
    if (labels && labels.length === this.config.actions?.length) {
      this.actionsPanel?.querySelectorAll("button").forEach((button, i) => {
        button.textContent = labels[i] ?? "";
      });
    }
  }

  /** Show or hide the configured stick. Hiding it stops continuous camera motion. */
  setCameraJoystickVisible(visible: boolean): void {
    if (!this.cameraStick) return;
    if (!visible) this.resetCameraStick?.();
    this.cameraStick.hidden = !visible;
    this.cameraStick.style.display = visible ? "" : "none";
    this.overlay.classList.toggle("with-camera", visible);
  }

  private keyDown(event: KeyboardEvent): void {
    const movement = this.config.movement && Object.hasOwn(movementKeys, event.code);
    const index = actionKeys.indexOf(event.code === "ShiftRight" ? "ShiftLeft" : event.code);
    const action = index >= 0 && index < (this.config.actions?.length ?? 0) ? ACTION_IDS[index] : undefined;
    if (!movement && !action) return;
    if (isEditable(event.target) || event.altKey || event.ctrlKey || event.metaKey) return;
    this.pressKey(event, { action });
  }

  private pressKey(event: KeyboardEvent, binding: KeyBinding): void {
    const code = event.code;
    event.preventDefault();
    // Only a fresh press can establish a binding. This also prevents held-key
    // repeats from restarting input after cancellation, pause or focus changes,
    // without depending on keyup events that may be lost outside the iframe.
    if (this.suspended || event.repeat || this.keys.has(code)) return;
    this.keys.set(code, binding);
    if (binding.action) this.state.setAction(binding.action, "key:" + code, true);
    else this.updateKeyboardMovement();
  }

  /** Release only the source that was bound when this physical key went down. */
  private releaseKey(code: string, cancelled = false): boolean {
    const binding = this.keys.get(code);
    if (!binding) return false;
    this.keys.delete(code);
    if (binding.action) this.state.setAction(binding.action, "key:" + code, false, cancelled);
    else this.updateKeyboardMovement();
    return true;
  }

  private updateKeyboardMovement(): void {
    // Aliases represent the same direction; pressing W and Up must not increase speed.
    const directions = [...this.keys.keys()]
      .map((code) => movementKeys[code])
      .filter((direction): direction is Vector2 => direction !== undefined);
    const v = {
      x: Number(directions.some((d) => d.x > 0)) - Number(directions.some((d) => d.x < 0)),
      y: Number(directions.some((d) => d.y > 0)) - Number(directions.some((d) => d.y < 0)),
    };
    if (this.config.movement === "dpad") {
      // Match the touch D-pad's dominant-axis rule (horizontal wins a tie).
      if (Math.abs(v.x) >= Math.abs(v.y)) v.y = 0;
      else v.x = 0;
    }
    this.state.setMovement("keyboard", v);
  }

  private makeStick(camera: boolean): void {
    const el = document.createElement("div");
    el.className = "stick " + (camera ? "cam" : "move");
    el.setAttribute("role", "group");
    el.setAttribute(
      "aria-label",
      camera ? messagesFor(this.locale).camera : messagesFor(this.locale).movement,
    );
    const knob = document.createElement("div");
    knob.className = "knob";
    if (!camera && this.config.movement === "dpad") knob.textContent = "✥";
    if (camera) knob.textContent = "◎";
    el.append(knob);
    this.overlay.append(el);
    if (camera) this.cameraStick = el;
    let active: number | undefined;
    const reset = () => {
      const previous = active;
      active = undefined;
      if (previous !== undefined && el.hasPointerCapture(previous)) el.releasePointerCapture(previous);
      knob.style.transform = "";
      if (camera) this.state.setCameraRate({ x: 0, y: 0 }, { x: 0, y: 0 });
      else this.state.setMovement("touch", { x: 0, y: 0 });
    };
    this.cleanControls.push(reset);
    if (camera) this.resetCameraStick = reset;
    for (const type of ["pointerup", "pointercancel"] as const) {
      window.addEventListener(
        type,
        (e) => {
          if (e.pointerId === active) reset();
        },
        { signal: this.abort.signal, capture: true },
      );
    }
    const update = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      const radius = Math.max(1, rect.width * 0.32);
      let x = (e.clientX - rect.left - rect.width / 2) / radius;
      let y = (e.clientY - rect.top - rect.height / 2) / radius;
      const length = Math.hypot(x, y);
      // Apply a radial dead zone before snapping the D-pad to its dominant axis.
      if (length < 0.12) {
        x = 0;
        y = 0;
      } else if (length > 1) {
        x /= length;
        y /= length;
      }
      if (!camera && this.config.movement === "dpad") {
        if (Math.abs(x) >= Math.abs(y)) {
          x = Math.sign(x);
          y = 0;
        } else {
          y = Math.sign(y);
          x = 0;
        }
      }
      knob.style.transform = "translate(" + x * radius + "px," + y * radius + "px)";
      if (!camera) this.state.setMovement("touch", { x, y });
      else if (this.config.camera?.type === "pan-zoom") this.state.setCameraRate({ x: 0, y: 0 }, { x, y });
      else this.state.setCameraRate({ x: x * 2.5, y: y * 2.5 }, { x: 0, y: 0 });
    };
    const signal = this.abort.signal;
    el.addEventListener(
      "pointerdown",
      (e) => {
        if (this.suspended || active !== undefined || e.button !== 0 || (camera && !this.state.cameraEnabled))
          return;
        e.preventDefault();
        active = e.pointerId;
        capturePointer(el, e.pointerId);
        update(e);
      },
      { signal },
    );
    el.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerId === active) update(e);
      },
      { signal },
    );
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const)
      el.addEventListener(
        type,
        (e) => {
          if (e.pointerId === active) reset();
        },
        { signal },
      );
  }

  private makeActions(): void {
    const panel = document.createElement("div");
    panel.className = "actions";
    this.actionsPanel = panel;
    this.config.actions?.forEach((label, index) => {
      const id = ACTION_IDS[index]!;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "action";
      button.textContent = label;
      button.dataset.action = id;
      panel.append(button);
      const active = new Set<number>();
      const release = (pointer: number, cancelled: boolean) => {
        if (!active.delete(pointer)) return;
        this.state.setAction(id, "pointer:" + pointer, false, cancelled);
        if (button.hasPointerCapture(pointer)) button.releasePointerCapture(pointer);
        if (!active.size) delete button.dataset.held;
      };
      this.cleanControls.push(() => {
        for (const pointer of [...active]) release(pointer, true);
      });
      const signal = this.abort.signal;
      button.addEventListener(
        "pointerdown",
        (e) => {
          if (this.suspended || e.button !== 0) return;
          e.preventDefault();
          active.add(e.pointerId);
          button.dataset.held = "";
          this.state.setAction(id, "pointer:" + e.pointerId, true);
          capturePointer(button, e.pointerId);
        },
        { signal },
      );
      for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const)
        button.addEventListener(type, (e) => release(e.pointerId, type !== "pointerup"), { signal });
      // Release even if capture was unavailable and the pointer left the button.
      for (const type of ["pointerup", "pointercancel"] as const)
        window.addEventListener(type, (e) => release(e.pointerId, type === "pointercancel"), {
          signal,
          capture: true,
        });
      button.addEventListener(
        "keydown",
        (e) => {
          if (e.code !== "Space" && e.code !== "Enter") return;
          e.stopPropagation();
          this.pressKey(e, { action: id, button });
        },
        { signal },
      );
      button.addEventListener(
        "keyup",
        (e) => {
          if (e.code !== "Space" && e.code !== "Enter") return;
          e.preventDefault();
          e.stopPropagation();
          // Also handle non-composed events dispatched directly on the button.
          // Native releases have already been processed by the capture listener.
          this.releaseKey(e.code);
        },
        { signal },
      );
      button.addEventListener(
        "blur",
        () => {
          // Preserve cancellation when a button loses focus. Other held keys,
          // including a gameplay key started on the root, belong to their owners.
          for (const [code, binding] of this.keys) {
            if (binding.button === button) this.releaseKey(code, true);
          }
        },
        { signal },
      );
    });
    this.overlay.append(panel);
  }

  private bindCamera(): void {
    const scene = this.options.scene,
      signal = this.abort.signal;
    const distance = () => {
      const [a, b] = [...this.pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    scene.addEventListener(
      "pointerdown",
      (e) => {
        // A new press may reuse an ID whose release was lost on blur.
        this.ignored.delete(e.pointerId);
        if (this.suspended || !this.state.cameraEnabled || e.button !== 0 || isEditable(e.target)) return;
        if (!this.pointers.size) watchReleases();
        this.pointers.set(e.pointerId, {
          x: e.clientX,
          y: e.clientY,
          startX: e.clientX,
          startY: e.clientY,
          dragged: false,
        });
        if (this.pointers.size > 1) this.multi = true;
        capturePointer(scene, e.pointerId);
      },
      { signal },
    );
    scene.addEventListener(
      "pointermove",
      (e) => {
        const p = this.pointers.get(e.pointerId);
        if (!p || !this.state.cameraEnabled || this.suspended) return;
        const before = distance(),
          dx = e.clientX - p.x,
          dy = e.clientY - p.y;
        p.x = e.clientX;
        p.y = e.clientY;
        if (this.pointers.size === 2) {
          // Log ratios add across pointer events and reproduce the full pinch scale.
          const after = distance();
          if (before > 0 && after > 0 && this.config.camera?.type !== "free-look")
            this.state.addCamera({ zoom: Math.log(after / before) });
          return;
        }
        // A finger left after a pinch cannot start a new drag without a fresh press.
        if (this.multi) return;
        if (!p.dragged && Math.hypot(p.x - p.startX, p.y - p.startY) < 6) return;
        const delta = p.dragged ? { x: dx, y: dy } : { x: p.x - p.startX, y: p.y - p.startY };
        p.dragged = true;
        if (this.config.camera?.type === "pan-zoom")
          this.state.addCamera({
            pan: {
              x: delta.x / Math.max(1, scene.clientWidth),
              y: delta.y / Math.max(1, scene.clientHeight),
            },
          });
        else this.state.addCamera({ rotate: { x: delta.x * 0.005, y: delta.y * 0.005 } });
      },
      { signal },
    );
    const end = (e: PointerEvent, cancelled: boolean) => {
      this.ignored.delete(e.pointerId);
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const tap =
        !cancelled &&
        !p.dragged &&
        !this.multi &&
        Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < 6 &&
        this.state.cameraEnabled;
      this.pointers.delete(e.pointerId);
      if (!this.pointers.size) {
        this.multi = false;
        stopWatching();
      }
      if (tap) {
        const rect = scene.getBoundingClientRect();
        this.dispatchEvent(
          new CustomEvent("tap", {
            detail: { x: e.clientX - rect.left, y: e.clientY - rect.top, pointerType: e.pointerType },
          }),
        );
      }
    };
    // Input may be created detached or moved between games' shadow trees.
    // Resolve the current boundaries on the first press of each gesture.
    let releases: AbortController | undefined;
    const stopWatching = () => {
      releases?.abort();
      releases = undefined;
    };
    this.stopSceneReleases = stopWatching;
    this.cleanControls.push(stopWatching);
    const watchReleases = () => {
      stopWatching();
      releases = new AbortController();
      const signal = releases.signal;
      // A closed shadow tree hides the scene from outer listeners. Check each
      // boundary from its own tree, where the next host or scene is visible.
      const watchOutside = (scope: Window | ShadowRoot, child: Element) => {
        for (const type of ["pointerup", "pointercancel"] as const) {
          scope.addEventListener(
            type,
            (event: Event) => {
              if (!event.composedPath().includes(child)) end(event as PointerEvent, true);
            },
            { signal, capture: true },
          );
        }
      };
      let child: Element = scene;
      let tree = child.getRootNode();
      while (tree instanceof ShadowRoot) {
        watchOutside(tree, child);
        child = tree.host;
        tree = child.getRootNode();
      }
      watchOutside(window, child);
      // A release directly on a host never enters its shadow tree. By bubble
      // time any legitimate scene release has already consumed its pointer.
      if (child !== scene) {
        for (const type of ["pointerup", "pointercancel"] as const) {
          window.addEventListener(type, (e) => end(e, true), { signal });
        }
      }
    };
    scene.addEventListener("pointerup", (e) => end(e, false), { signal });
    scene.addEventListener("pointercancel", (e) => end(e, true), { signal });
    scene.addEventListener("lostpointercapture", (e) => end(e, true), { signal });
    scene.addEventListener(
      "wheel",
      (e) => {
        if (
          this.suspended ||
          !this.state.cameraEnabled ||
          this.config.camera?.type === "free-look" ||
          isEditable(e.target)
        )
          return;
        e.preventDefault();
        const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? scene.clientHeight : 1;
        this.state.addCamera({ zoom: -e.deltaY * scale * 0.002 });
      },
      { signal, passive: false },
    );
  }

  private setCameraEnabled(enabled: boolean): void {
    if (!this.config.camera || enabled === this.state.cameraEnabled) return;
    this.state.setCameraEnabled(enabled);
    this.cameraStick?.setAttribute("aria-disabled", String(!enabled));
    if (!enabled) {
      for (const id of this.pointers.keys()) this.ignored.add(id);
      this.pointers.clear();
      this.multi = false;
      // Do not transfer ownership of an already captured gesture.
      this.stopSceneReleases?.();
      this.resetCameraStick?.();
    }
  }

  /** Cancel held inputs and suppress taps from pointers already in progress. */
  cancel(): void {
    this.keys.clear();
    this.state.cancel();
    for (const id of this.pointers.keys()) this.ignored.add(id);
    this.pointers.clear();
    this.multi = false;
    this.cleanControls.forEach((clean) => clean());
  }

  /** Detach listeners, remove controls and restore the scene and root attributes. */
  dispose(): void {
    this.cancel();
    this.abort.abort();
    for (const id of this.ignored)
      if (this.options.scene.hasPointerCapture(id)) this.options.scene.releasePointerCapture(id);
    this.ignored.clear();
    this.host.remove();
    this.options.scene.style.touchAction = this.oldTouchAction;
    if (this.oldTabIndex === null) this.options.root.removeAttribute("tabindex");
    else this.options.root.setAttribute("tabindex", this.oldTabIndex);
  }
}

/**
 * Attach standalone input to a scene.
 *
 * @param options - Scene elements and control configuration.
 * @returns An input controller the caller must dispose.
 */
export function createGameInput(options: InputOptions): GameInput {
  return new GameInput(options);
}
