import { direction } from "./input/direction.js";
import {
  keyboardBinding,
  keyboardMovement,
  type ActionId,
  ACTION_BINDINGS,
  ACTION_IDS,
  type InputConfig,
  type PadInput,
} from "./protocol.js";
import type { Messages } from "./i18n.js";

interface PadHost {
  send(input: PadInput): void;
  menu(): void;
  togglePlayback(): void;
  signal: AbortSignal;
}

function button(text: string): HTMLButtonElement {
  const key = document.createElement("button");
  key.type = "button";
  key.textContent = text;
  return key;
}

/** Desktop controls for the current game session and its keyboard legend. */
export class Controller {
  /** Persistent controls for the desktop sidebar. */
  readonly root = document.createElement("section");
  private readonly heading = document.createElement("h3");
  private readonly movement = document.createElement("span");
  private readonly select = button("Select");
  private readonly start = button("Start");
  private readonly controls = document.createElement("div");
  private readonly labels: { face: HTMLButtonElement; label: HTMLElement }[] = [];
  private readonly held = new Map<HTMLElement, () => void>();

  /**
   * Build the pad once so changing language preserves any held controls.
   * @param input - Validated movement mode and contiguous action slots.
   * @param host - Session commands and the lifetime of the owning player.
   */
  constructor(
    private readonly input: InputConfig,
    private readonly host: PadHost,
  ) {
    this.root.className = "controller";
    this.root.hidden = !input.movement && !input.actions?.length;
    const pad = document.createElement("div");
    pad.className = "pad";
    // Physical positions stay fixed when the legend reads right to left.
    pad.dir = "ltr";
    const system = document.createElement("div");
    system.className = "pad-system";
    system.append(this.select, this.start);
    this.select.onclick = host.menu;
    this.start.onclick = host.togglePlayback;
    pad.append(system, this.controls);
    const legend = document.createElement("div");
    legend.className = "legend";
    this.root.append(this.heading, pad, legend);

    if (input.movement) {
      this.addMovement(input.movement);
      const row = document.createElement("div");
      const keys = document.createElement("span");
      keys.className = "directions";
      keys.dir = "ltr";
      // Preserve the physical arrangement of both movement clusters in every locale.
      for (const layout of ["WASD", "↑←↓→"]) {
        const cluster = document.createElement("span");
        for (const symbol of layout) {
          const key = document.createElement("kbd");
          key.textContent = symbol;
          cluster.append(key);
        }
        keys.append(cluster);
      }
      row.append(this.movement, keys);
      legend.append(row);
    }

    const actions = document.createElement("div");
    actions.className = "pad-actions";
    this.controls.append(actions);
    // Empty slots keep the diamond intact without advertising unavailable shortcuts.
    ACTION_IDS.forEach((id, index) => {
      const { symbol, key } = ACTION_BINDINGS[id];
      const face = button(symbol);
      face.dataset.action = id;
      actions.append(face);
      if (!input.actions?.[index]) {
        face.disabled = true;
        return;
      }
      this.bindPress(
        face,
        () => host.send({ action: id, down: true, cancelled: false }),
        (cancelled) => host.send({ action: id, down: false, cancelled }),
      );
      // Keyboard and assistive activation produce a click without a pointer sequence.
      face.onclick = (event) => {
        if (event.detail || this.held.has(face) || this.controls.inert) return;
        host.send({ action: id, down: true, cancelled: false });
        host.send({ action: id, down: false, cancelled: false });
      };
      const row = document.createElement("div");
      const badge = document.createElement("b");
      badge.dataset.action = id;
      badge.textContent = symbol;
      const label = document.createElement("span");
      this.labels.push({ face, label });
      const shortcut = document.createElement("kbd");
      shortcut.textContent = key;
      row.append(badge, label, shortcut);
      legend.append(row);
    });
    window.addEventListener("blur", () => this.reset(), { signal: host.signal });
    host.signal.addEventListener("abort", () => this.reset(), { once: true });
  }

  private addMovement(mode: NonNullable<InputConfig["movement"]>): void {
    const move = document.createElement("div");
    move.className = mode;
    const knob = document.createElement("span");
    if (mode === "joystick") move.append(knob);
    this.controls.append(move);
    const steer = (event: PointerEvent) => {
      const vector = direction(move, event, mode === "dpad");
      knob.style.translate = vector.x * 40 + "% " + vector.y * 40 + "%";
      this.host.send(vector);
    };
    this.bindPress(
      move,
      steer,
      () => {
        knob.style.translate = "";
        this.host.send({ x: 0, y: 0 });
      },
      steer,
    );
  }

  private bindPress(
    element: HTMLElement,
    press: (event: PointerEvent) => void,
    release: (cancelled: boolean) => void,
    drag?: (event: PointerEvent) => void,
  ): void {
    element.onpointerdown = (event) => {
      if (event.button !== 0 || this.held.has(element) || this.controls.inert) return;
      // Keep keyboard focus in the game and receive release even outside the pad.
      event.preventDefault();
      const { pointerId } = event;
      element.setPointerCapture(pointerId);
      element.classList.add("pressed");
      // Each press owns its listeners. Abort them together before releasing capture,
      // which may itself dispatch lostpointercapture.
      const gesture = new AbortController();
      const { signal } = gesture;
      const finish = (cancelled: boolean) => {
        gesture.abort();
        this.held.delete(element);
        if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId);
        element.classList.remove("pressed");
        release(cancelled);
      };
      this.held.set(element, () => finish(true));
      if (drag) {
        element.addEventListener(
          "pointermove",
          (move) => {
            if (move.pointerId === pointerId) drag(move);
          },
          { signal },
        );
      }
      const end = (event: PointerEvent) => {
        if (event.pointerId === pointerId) finish(event.type !== "pointerup");
      };
      element.addEventListener("pointerup", end, { signal });
      element.addEventListener("pointercancel", end, { signal });
      element.addEventListener("lostpointercapture", end, { signal });
      press(event);
    };
  }

  /** Select and Start handle their own menu transitions after document capture. */
  isSystemCommand(path: EventTarget[]): boolean {
    return path.includes(this.select) || path.includes(this.start);
  }

  private readonly keys = new Map<string, ActionId | undefined>();

  /** Route host keys over the existing pad channel without forwarding arbitrary keystrokes. */
  keyDown(event: KeyboardEvent): void {
    const binding = keyboardBinding(this.input, event.code);
    if (!binding || this.controls.inert) return;
    event.preventDefault();
    if (event.repeat || this.keys.has(event.code)) return;
    this.keys.set(event.code, binding.action);
    this.sendKey(binding.action, true, false);
  }

  /** Release a press even if the focused element changed in the meantime. */
  keyUp(code: string, cancelled = false): void {
    const action = this.keys.get(code);
    if (this.keys.delete(code)) this.sendKey(action, false, cancelled);
  }

  private sendKey(action: ActionId | undefined, down: boolean, cancelled: boolean): void {
    if (!action)
      this.host.send({ source: "keyboard", ...keyboardMovement(this.keys.keys(), this.input.movement) });
    else {
      // Either Shift key can keep the same action held.
      const held = [...this.keys.values()].includes(action);
      if (down || !held) this.host.send({ source: "keyboard", action, down, cancelled });
    }
  }

  /** A frame focus change can move keyup into a different document. */
  releaseKeys(): void {
    for (const code of this.keys.keys()) this.keyUp(code, true);
  }

  /** Cancel held input before the player disconnects the current frame. */
  reset(): void {
    this.releaseKeys();
    for (const cancel of this.held.values()) cancel();
  }

  /**
   * Suspend gameplay controls independently of the player commands.
   * @param state - Current frame readiness, playback and preview flags.
   * @param messages - Localized descriptions of the system buttons.
   */
  setState(state: { ready: boolean; paused: boolean; preview: boolean }, messages: Messages): void {
    const { ready, paused, preview } = state;
    this.controls.inert = !ready || paused || preview;
    if (this.controls.inert) this.reset();
    this.start.disabled = this.select.disabled = !ready && !preview;
    this.start.title = preview ? messages.playGame : paused ? messages.resume : messages.pause;
    this.select.title = messages.menu;
  }

  /** Refresh localized names without changing the physical button symbols. */
  update(input: InputConfig, messages: Messages): void {
    this.heading.textContent = messages.controls;
    this.movement.textContent = messages.movement;
    this.labels.forEach(({ face, label }, index) => {
      const name = input.actions?.[index] ?? "";
      label.textContent = name;
      face.setAttribute("aria-label", name);
    });
  }
}
